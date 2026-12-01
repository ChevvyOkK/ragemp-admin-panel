<div align="center">

# RAGE MP Admin Panel

**Веб-панель администрирования для RAGE MP RP-сервера: NestJS, Kysely (MariaDB), RabbitMQ, Vue 3.**

[![CI](https://github.com/ChevvyOkK/ragemp-admin-panel/actions/workflows/ci.yml/badge.svg)](https://github.com/ChevvyOkK/ragemp-admin-panel/actions/workflows/ci.yml)
![NestJS](https://img.shields.io/badge/NestJS-11-E0234E?logo=nestjs&logoColor=white)
![Vue](https://img.shields.io/badge/Vue-3-42b883?logo=vuedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6?logo=typescript&logoColor=white)
![MariaDB](https://img.shields.io/badge/MariaDB-Kysely-003545?logo=mariadb&logoColor=white)
![RabbitMQ](https://img.shields.io/badge/RabbitMQ-amqplib-ff6600?logo=rabbitmq&logoColor=white)
![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)

</div>

Веб-панель поверх базы данных игрового сервера [ragemp-rp-server](https://github.com/ChevvyOkK/ragemp-rp-server). Позволяет искать игроков, просматривать досье (персонаж, инвентарь, журнал денег, баны, тюрьма), выдавать наказания с доставкой команды в игру через RabbitMQ и контролировать экономику по `money_transactions`.

## Возможности

- **Авторизация и RBAC:** вход по логину/паролю из `accounts` (`bcrypt`), JWT в `httpOnly`-cookie, проверка актуального `admin_level` в БД на каждом запросе. Уровни прав совпадают с игровыми (`1` — kick/jail/unjail и просмотр, `2` — ban, `3` — givemoney).
- **Карточка игрока:** поиск по логину, имени персонажа, Discord или ID; просмотр балансов, 20 слотов инвентаря, последних 50 записей `money_transactions`, истории наказаний и алертов античита.
- **Санкции и выдача денег:** `kick`, `ban`, `jail`, `unjail`, `givemoney`. Изменение данных и запись в `admin_audit` идут в одной транзакции MariaDB; `givemoney` блокирует строку персонажа через `SELECT ... FOR UPDATE` и пишет в `money_transactions`.
- **Команды в игру через RabbitMQ:** `admin.kick`, `admin.ban`, `admin.jail`, `admin.unjail` публикуются в очередь `game.inbox` с confirm-каналом и общим `dead-letters` exchange.
- **Дашборд экономики:** общая денежная масса (`cash + bank`), потоки по причинам за 24ч / 7д / 30д, топ доходов, живая сверка балансов персонажей с суммой `money_transactions` и поиск всплесков дохода.

## Архитектура

```mermaid
flowchart LR
  UI["Vue 3 + Vite<br/>веб-панель"] -->|"/api/* (JWT cookie)"| API["NestJS API"]
  API -->|"Kysely (без ORM)"| DB[("MariaDB 11.4<br/>общая БД с игрой")]
  API -->|"game.inbox<br/>admin.kick / ban / jail / unjail"| MQ{{"RabbitMQ"}}
  MQ --> Game["ragemp-rp-server"]
```

## Запуск

```bash
cp .env.example .env
docker compose up -d
npm ci
npm run migrate
npm run seed:admin
npm run dev:backend
npm run dev:frontend
```

## Тесты и проверки

| Команда                    | Что проверяет                                                                                                      |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `npm test`                 | Юнит-тесты контрактов, RBAC/сервисов, HTTP-маршрутизации (`supertest`) и Vue-компонентов                           |
| `npm run test:integration` | Интеграционные тесты на живых MariaDB 11.4 и RabbitMQ: конкурентный `givemoney`, сверка журнала, публикация команд |
| `npm run lint`             | ESLint                                                                                                             |
| `npm run typecheck`        | `tsc` + `vue-tsc`                                                                                                  |
| `npm run build`            | Сборка backend (`tsc`) и frontend (`vite build`)                                                                   |

## Документация

- [docs/interview-notes.md](docs/interview-notes.md) — разбор архитектурных решений к собеседованию.
