English · [Русский](README.ru.md)

# RAGE MP Admin Panel

**A web administration panel for a RAGE MP RP server: NestJS, Kysely (MariaDB), RabbitMQ, Vue 3.**

[![CI](https://github.com/ChevvyOkK/ragemp-admin-panel/actions/workflows/ci.yml/badge.svg)](https://github.com/ChevvyOkK/ragemp-admin-panel/actions/workflows/ci.yml)

A web panel on top of the database of the game server [ragemp-rp-server](https://github.com/ChevvyOkK/ragemp-rp-server). It lets admins search for players, view a dossier (character, inventory, money journal, bans, jail, anticheat alerts), issue punishments with the command delivered to the game through RabbitMQ, and monitor the economy through `money_transactions`.

Stack: NestJS 11, Vue 3, TypeScript 5.9, MariaDB (Kysely), RabbitMQ (amqplib), OpenAPI 3.0. License: MIT.

The documents under `docs/` (audit, ADR, interview notes) are written in Russian.

## Contents

- [Screenshots](#screenshots)
- [Features](#features)
- [Architecture](#architecture)
- [Link to ragemp-rp-server](#link-to-ragemp-rp-server)
- [Roles and permissions (RBAC)](#roles-and-permissions-rbac)
- [API](#api)
- [Setup and running](#setup-and-running)
- [Tests](#tests)
- [Engineering Decisions](#engineering-decisions)
- [Known Limitations](#known-limitations)
- [Documentation](#documentation)

## Screenshots

The screenshots were taken by a Playwright scenario (`npm run e2e:screenshots -w frontend`) on API mocks, so the data is for demonstration.

|                      Login                       |                   Economy                    |
| :----------------------------------------------: | :------------------------------------------: |
|     ![Login](docs/screenshots/01-login.png)      | ![Economy](docs/screenshots/02-economy.png)  |
|                **Player search**                 |               **Player card**                |
| ![Search](docs/screenshots/03-player-search.png) | ![Card](docs/screenshots/04-player-card.png) |

The player card after a ban is issued (a message about sending to RabbitMQ, the active punishment, the history):

![Ban issued](docs/screenshots/05-ban-issued.png)

## Features

- **Authentication and RBAC:** login by login and password from `accounts` (`bcrypt`), a JWT in an `httpOnly` cookie, and the current `admin_level` is read from the database on every request, so a demoted administrator loses access at once without waiting for the token to expire.
- **Player card:** search by login, character name, Discord or ID; balances, 20 inventory slots, the last 50 `money_transactions` entries, ban and jail history, anticheat alerts.
- **Sanctions and giving money:** `kick`, `ban`, `jail`, `unjail`, `givemoney`. The data change and the write to `admin_audit` are in one MariaDB transaction; `givemoney` locks the character row through `SELECT ... FOR UPDATE`, writes to `money_transactions` and does not allow `INT UNSIGNED` to overflow.
- **Commands to the game through RabbitMQ and a transactional outbox:** `admin.kick`, `admin.ban`, `admin.jail`, `admin.unjail` are written to `admin_outbox` in the same transaction as the sanction and the audit; the relay (`FOR UPDATE SKIP LOCKED`, publisher confirms, retries with a delay) publishes them to the `game.inbox` queue with `persistent` and a shared `dead-letters` exchange. The message contract did not change. `givemoney` does not send a command to the game: the contract has no message type for it, and the balance is changed in the database.
- **Economy dashboard:** money supply (`cash + bank`), flows by reason for 24h / 7d / 30d, top earners, a live reconciliation of character balances against the sum of the journal, and a search for income spikes.
- **Audit:** a journal of all administrator actions with filters, and a feed of anticheat alerts. Refusals (insufficient level, a target of equal or higher level, self-punishment) and failed logins are written separately to `admin_security_events` (login, address, route pattern, reason; never the password) and are available to level 3 at `GET /api/audit/security`.
- **Logout revokes the token:** the JWT has a `jti`; `logout` puts it into the `revoked_tokens` table until it expires, and the guard rejects tokens from the list and tokens without a `jti`.
- **Security headers:** `helmet` on the API (CSP `default-src 'none'`, and on `/docs` only what Swagger UI needs), a strict CSP in the `index.html` of the production Vue build (no inline code and no `eval`).

## Architecture

```mermaid
flowchart LR
  UI["Vue 3 + Vite<br/>web panel"] -->|"/api/* (JWT httpOnly cookie)"| API["NestJS API<br/>Swagger at /docs"]
  API -->|"Kysely (no ORM)"| DB[("MariaDB 11.4<br/>database shared with the game")]
  API -->|"admin_outbox (same transaction)"| DB
  API -->|"relay: game.inbox<br/>admin.kick / ban / jail / unjail"| MQ{{"RabbitMQ"}}
  MQ --> Game["ragemp-rp-server"]
  Game -->|"writes accounts, characters,<br/>money_transactions, anticheat_alerts"| DB
```

Inside the backend the modules are split into a controller (HTTP and `zod` validation), a service (rules and RBAC) and a repository (Kysely); the services depend on storage interfaces, so the unit tests work without a database.

## Link to ragemp-rp-server

The panel has no schema of its own: it uses the tables of the game server (`accounts`, `characters`, `inventory_items`, `bans`, `jail_sentences`, `money_transactions`, `anticheat_alerts`, `admin_audit`) and the same MariaDB. The migration in `backend/src/db/database.ts` repeats the game schema so that the integration tests and local development do not need a running game server.

Commands to the game go through the `game.inbox` queue. The contract (`backend/src/contract/game-commands.ts`, `zod`) mirrors the hand-written `parseToGame` validators in `ragemp-rp-server` (`src/server/modules/bridge/bridge.messages.ts`): an envelope `{ id: uuid, type, at: ISO, payload }`, `reason` up to 200 characters, `adminLogin` up to 64, `minutes` 1..1440, `expiresAt` in ISO format or `null`. The queue topology (`game.inbox` with `deadLetterExchange: dead-letters`) is declared with the same arguments, otherwise the broker answers `PRECONDITION_FAILED`.

## Roles and permissions (RBAC)

The levels match the game's `COMMAND_LEVELS`. The "level × endpoint" matrix (10 endpoints × 4 levels) is checked by integration tests on a real database.

| Action                                      | Endpoint                                   | 0 (player) |  1  |  2  |  3  |
| ------------------------------------------- | ------------------------------------------ | :--------: | :-: | :-: | :-: |
| View: players, card, economy, audit, alerts | `GET /api/players`, `/api/economy`, ...    |    403     | yes | yes | yes |
| Kick, Jail, Unjail                          | `POST /api/players/:id/{kick,jail,unjail}` |    403     | yes | yes | yes |
| Ban                                         | `POST /api/players/:id/ban`                |    403     | 403 | yes | yes |
| Givemoney                                   | `POST /api/players/:id/givemoney`          |    403     | 403 | 403 | yes |

Additional rules: `kick`/`ban`/`jail` cannot be applied to an administrator of equal or higher level or to oneself; a level 0 account cannot log in to the panel at all.

## API

Interactive documentation (Swagger UI) is available at `/docs` of a running backend (by default `http://localhost:4000/docs`), and the raw document at `/docs/openapi.json`. A static export is in [docs/openapi.json](docs/openapi.json); CI rebuilds it with `npm run openapi:export` and fails if the file in the repository is out of date. The request bodies in the document are generated from the same `zod` schemas that validate them.

## Setup and running

You need Node.js 22.12+, MariaDB 11.4 and RabbitMQ (convenient through `docker compose`).

```bash
cp .env.example .env
docker compose up -d            # MariaDB and RabbitMQ
npm ci
npm run migrate
SEED_ADMIN_PASSWORD='your-password-of-10-characters' npm run seed:admin   # without a password a random one is generated
npm run dev:backend             # http://localhost:4000, documentation at /docs
npm run dev:frontend            # http://localhost:5173
```

Key environment variables (the full list is in `.env.example`):

| Variable                          | Purpose                                                                                                                                                                                      |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `JWT_SECRET`                      | Signing secret (at least 32 characters). With `NODE_ENV=production` the default value is not accepted                                                                                        |
| `NODE_ENV`                        | `production` turns on the `Secure` flag of the cookie                                                                                                                                        |
| `TRUST_PROXY`                     | The number of trusted reverse proxies; needed so that the login limiter sees the real client IP                                                                                              |
| `AMQP_URL`                        | If not set, commands are not written to the outbox or published, and the API answers `queuedToGame: false`; if set, `queuedToGame: true` means "the command is reliably saved in the outbox" |
| `ECONOMY_RECONCILE_CACHE_SECONDS` | For how many seconds the dashboard reuses the result of reconciling balances with the journal (60 by default, `0` turns the cache off)                                                       |

## Tests

Real numbers from the last run:

| Command                        | What it checks                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Tests |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----: |
| `npm test` (backend)           | Unit: services, `AdminAuthGuard`, the limiter, config, the message contract, balance overflow, token revocation, the refusal journal, security headers, the TTL cache, the OpenAPI document, HTTP routing through `supertest` on repository stubs                                                                                                                                                                                                                     |    60 |
| `npm test` (frontend)          | Vue components, formatters (`vitest`, `jsdom`) and the build of the production bundle with a CSP check                                                                                                                                                                                                                                                                                                                                                                |     4 |
| `npm run test:integration`     | MariaDB 11.4 and RabbitMQ in CI service containers: login and cookie, the RBAC matrix, an audit entry for every action, the command contract in `game.inbox`, economy dashboard queries on seeded `money_transactions`, concurrent `givemoney`, the outbox (broker unavailable, transaction rollback, parallel relays without duplicates), token revocation on logout, the journal of refusals and failed logins, correctness and cache of the economy reconciliation |    69 |
| `npm run e2e -w frontend`      | Playwright (Chromium): login, player search, the card, issuing a ban; a 403 error from the API (the API is mocked through `page.route`)                                                                                                                                                                                                                                                                                                                               |     2 |
| `npm run e2e:real -w frontend` | Playwright without mocks: the real API, MariaDB, RabbitMQ and the production Vue build with the CSP: a wrong and a correct login, search, a ban, a row in the audit, no CSP violations                                                                                                                                                                                                                                                                                |     1 |

Other: `npm run lint`, `npm run format:check`, `npm run typecheck` (`tsc` and `vue-tsc`), `npm run build`. The integration tests run only in CI (Docker is not used locally): four GitHub Actions jobs `check`, `integration`, `e2e`, `e2e-real`.

## Engineering Decisions

- **Kysely instead of an ORM.** I need exact control over `SELECT ... FOR UPDATE`, aggregates over the money journal, and no implicit migrations on top of a schema that the game owns.
- **`admin_level` is read from the database on every request.** The JWT holds only `sub`; permissions come from the table, so a demotion takes effect at once. The cost: one light primary-key query per call.
- **The change, the audit and the command to the game in one transaction.** It is impossible to get a ban or a money grant without an entry in `admin_audit`, and a command to the game is not lost when the broker or the process fails: it sits in `admin_outbox` until the relay gets a confirm. Delivery is at-least-once (a repeat is possible if the process fails between the confirm and the commit), the envelope `id` is stable, and the consumer can deduplicate. The relay works in `READ COMMITTED` so that inserts from request handlers do not wait on its locks.
- **Economy reconciliation:** covering indexes and a cached result instead of a full `JOIN` on every request, the rationale is in [ADR 0001](docs/adr/0001-economy-reconciliation.md) (in Russian).
- **One source of validation.** `zod` schemas validate input and produce the JSON Schema for OpenAPI; the same approach is applied to the game message contract.
- **A login limiter with two buckets:** `IP+login` against password brute force and a separate ceiling per IP against password spraying; keys are evicted by a window so that random logins do not inflate memory.
- **Safe defaults.** In production you cannot start with the default JWT secret, `seed:admin` knows no fixed password, the cookie gets `Secure`, and the JWT algorithm is fixed as `HS256`.
- **Tests in layers.** Unit tests are fast and need no database; integration tests go through real HTTP on live MariaDB and RabbitMQ; the mocked E2E checks the interface, and one scenario on the real backend checks the whole chain. The results of the code audit and the fixes are described in [docs/audit.md](docs/audit.md) (in Russian).

## Known Limitations

- Outbox: delivery is at-least-once (a repeat is possible if the process fails between the broker confirm and the commit), and order is guaranteed only with one relay; published `admin_outbox` rows are not deleted automatically, and retries go with a delay of up to 60 s with no limit on the number of attempts. A stale command (a kick after hours of broker downtime) will be delivered.
- Several active bans can be issued to one account; the readers take the latest.
- The list of revoked tokens is in MariaDB: every request makes one more lookup by the `jti` primary key. There is no JWT key rotation and no revoking all sessions of an account in one action.
- The CSP of the production Vue build is set by a `<meta>` tag; `frame-ancestors` does not work in `<meta>`, and the server that serves the static files must send it. The panel is meant to be deployed behind a trusted reverse proxy.
- The economy reconciliation cache lives in process memory and goes stale for up to `ECONOMY_RECONCILE_CACHE_SECONDS`; the panel creates the indexes on `money_transactions` with its own migration, but the table is owned by the game. Measurements at large volumes were not made (see [ADR 0001](docs/adr/0001-economy-reconciliation.md)).
- There is one end-to-end E2E on the real backend (login, search, ban, an audit entry); delivery of a command from the outbox to `game.inbox` is checked by integration tests, not by the browser scenario. The screenshots in the README were taken on mocks.

## Documentation

- [docs/audit.md](docs/audit.md) (in Russian): the audit: the errors found, the risks and what was fixed.
- [docs/openapi.json](docs/openapi.json): the OpenAPI description of the API.
- [docs/adr/0001-economy-reconciliation.md](docs/adr/0001-economy-reconciliation.md) (in Russian): ADR: indexes and cache of the economy reconciliation.
- [docs/interview-notes.md](docs/interview-notes.md) (in Russian): a walk through the architectural decisions for an interview.
