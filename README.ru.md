[English](README.md) · Русский

<div align="center">

# RAGE MP Admin Panel

**Веб-панель администрирования для RAGE MP RP-сервера: NestJS, Kysely (MariaDB), RabbitMQ, Vue 3.**

[![CI](https://github.com/ChevvyOkK/ragemp-admin-panel/actions/workflows/ci.yml/badge.svg)](https://github.com/ChevvyOkK/ragemp-admin-panel/actions/workflows/ci.yml)
![NestJS](https://img.shields.io/badge/NestJS-11-E0234E?logo=nestjs&logoColor=white)
![Vue](https://img.shields.io/badge/Vue-3-42b883?logo=vuedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6?logo=typescript&logoColor=white)
![MariaDB](https://img.shields.io/badge/MariaDB-Kysely-003545?logo=mariadb&logoColor=white)
![RabbitMQ](https://img.shields.io/badge/RabbitMQ-amqplib-ff6600?logo=rabbitmq&logoColor=white)
![OpenAPI](https://img.shields.io/badge/OpenAPI-3.0-6BA539?logo=openapiinitiative&logoColor=white)
![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)

</div>

Веб-панель поверх базы данных игрового сервера [ragemp-rp-server](https://github.com/ChevvyOkK/ragemp-rp-server). Позволяет искать игроков, просматривать досье (персонаж, инвентарь, журнал денег, баны, тюрьма, алерты античита), выдавать наказания с доставкой команды в игру через RabbitMQ и контролировать экономику по `money_transactions`.

## Содержание

- [Скриншоты](#скриншоты)
- [Возможности](#возможности)
- [Архитектура](#архитектура)
- [Связь с ragemp-rp-server](#связь-с-ragemp-rp-server)
- [Роли и права (RBAC)](#роли-и-права-rbac)
- [API](#api)
- [Установка и запуск](#установка-и-запуск)
- [Тесты](#тесты)
- [Engineering Decisions](#engineering-decisions)
- [Known Limitations](#known-limitations)
- [Документация](#документация)

## Скриншоты

Снимки сделаны Playwright-сценарием (`npm run e2e:screenshots -w frontend`) на моках API, поэтому данные демонстрационные.

|                      Вход                       |                    Экономика                     |
| :---------------------------------------------: | :----------------------------------------------: |
|     ![Вход](docs/screenshots/01-login.png)      |  ![Экономика](docs/screenshots/02-economy.png)   |
|                **Поиск игрока**                 |               **Карточка игрока**                |
| ![Поиск](docs/screenshots/03-player-search.png) | ![Карточка](docs/screenshots/04-player-card.png) |

Карточка игрока после выдачи бана (сообщение об отправке в RabbitMQ, активное наказание, история):

![Бан выдан](docs/screenshots/05-ban-issued.png)

## Возможности

- **Авторизация и RBAC:** вход по логину и паролю из `accounts` (`bcrypt`), JWT в `httpOnly`-cookie, актуальный `admin_level` читается из БД на каждом запросе, поэтому разжалованный администратор теряет доступ сразу, не дожидаясь истечения токена.
- **Карточка игрока:** поиск по логину, имени персонажа, Discord или ID; балансы, 20 слотов инвентаря, последние 50 записей `money_transactions`, история банов и тюрьмы, алерты античита.
- **Санкции и выдача денег:** `kick`, `ban`, `jail`, `unjail`, `givemoney`. Изменение данных и запись в `admin_audit` идут в одной транзакции MariaDB; `givemoney` блокирует строку персонажа через `SELECT ... FOR UPDATE`, пишет в `money_transactions` и не даёт переполнить `INT UNSIGNED`.
- **Команды в игру через RabbitMQ и transactional outbox:** `admin.kick`, `admin.ban`, `admin.jail`, `admin.unjail` пишутся в `admin_outbox` в той же транзакции, что санкция и аудит; relay (`FOR UPDATE SKIP LOCKED`, publisher confirms, повторы с задержкой) публикует их в очередь `game.inbox` с `persistent` и общим `dead-letters` exchange. Контракт сообщений не менялся. `givemoney` не отправляет команду в игру: в контракте для неё нет типа сообщения, баланс меняется в БД.
- **Дашборд экономики:** денежная масса (`cash + bank`), потоки по причинам за 24ч / 7д / 30д, топ доходов, живая сверка балансов персонажей с суммой журнала и поиск всплесков дохода.
- **Аудит:** журнал всех действий администраторов с фильтрами и лента алертов античита. Отказы (недостаточный уровень, цель равного или высшего уровня, самонаказание) и неудачные входы пишутся отдельно в `admin_security_events` (логин, адрес, шаблон маршрута, причина; пароль никогда) и доступны уровню 3 на `GET /api/audit/security`.
- **Выход отзывает токен:** у JWT есть `jti`; `logout` кладёт его в таблицу `revoked_tokens` до истечения срока, guard отклоняет токены из списка и токены без `jti`.
- **Заголовки безопасности:** `helmet` на API (CSP `default-src 'none'`, на `/docs` только то, что нужно Swagger UI), строгий CSP в `index.html` продакшен-сборки Vue (без inline-кода и `eval`).

## Архитектура

```mermaid
flowchart LR
  UI["Vue 3 + Vite<br/>веб-панель"] -->|"/api/* (JWT httpOnly cookie)"| API["NestJS API<br/>Swagger на /docs"]
  API -->|"Kysely (без ORM)"| DB[("MariaDB 11.4<br/>общая БД с игрой")]
  API -->|"admin_outbox (та же транзакция)"| DB
  API -->|"relay: game.inbox<br/>admin.kick / ban / jail / unjail"| MQ{{"RabbitMQ"}}
  MQ --> Game["ragemp-rp-server"]
  Game -->|"пишет accounts, characters,<br/>money_transactions, anticheat_alerts"| DB
```

Внутри backend модули разделены на контроллер (HTTP и валидация `zod`), сервис (правила и RBAC) и репозиторий (Kysely); сервисы зависят от интерфейсов хранилищ, поэтому юнит-тесты работают без БД.

## Связь с ragemp-rp-server

Панель не имеет собственной схемы: она использует таблицы игрового сервера (`accounts`, `characters`, `inventory_items`, `bans`, `jail_sentences`, `money_transactions`, `anticheat_alerts`, `admin_audit`) и ту же MariaDB. Миграция в `backend/src/db/database.ts` повторяет схему игры, чтобы интеграционные тесты и локальная разработка не требовали запущенного игрового сервера.

Команды в игру идут через очередь `game.inbox`. Контракт (`backend/src/contract/game-commands.ts`, `zod`) зеркалит ручные валидаторы `parseToGame` в `ragemp-rp-server` (`src/server/modules/bridge/bridge.messages.ts`): конверт `{ id: uuid, type, at: ISO, payload }`, `reason` до 200 символов, `adminLogin` до 64, `minutes` 1..1440, `expiresAt` в формате ISO или `null`. Топология очереди (`game.inbox` с `deadLetterExchange: dead-letters`) объявляется с теми же аргументами, иначе брокер ответит `PRECONDITION_FAILED`.

## Роли и права (RBAC)

Уровни совпадают с игровыми `COMMAND_LEVELS`. Матрица «уровень × эндпоинт» (10 эндпоинтов × 4 уровня) проверяется интеграционными тестами на реальной БД.

| Действие                                             | Эндпоинт                                   | 0 (игрок) |  1  |  2  |  3  |
| ---------------------------------------------------- | ------------------------------------------ | :-------: | :-: | :-: | :-: |
| Просмотр: игроки, карточка, экономика, аудит, алерты | `GET /api/players`, `/api/economy`, ...    |    403    | да  | да  | да  |
| Kick, Jail, Unjail                                   | `POST /api/players/:id/{kick,jail,unjail}` |    403    | да  | да  | да  |
| Ban                                                  | `POST /api/players/:id/ban`                |    403    | 403 | да  | да  |
| Givemoney                                            | `POST /api/players/:id/givemoney`          |    403    | 403 | 403 | да  |

Дополнительные правила: нельзя применять `kick`/`ban`/`jail` к администратору равного или более высокого уровня и к самому себе; аккаунт уровня 0 не может войти в панель вовсе.

## API

Интерактивная документация (Swagger UI) доступна на `/docs` запущенного backend (по умолчанию `http://localhost:4000/docs`), сырой документ на `/docs/openapi.json`. Статический экспорт лежит в [docs/openapi.json](docs/openapi.json); CI пересобирает его командой `npm run openapi:export` и падает, если файл в репозитории устарел. Тела запросов в документе генерируются из тех же `zod`-схем, которые их валидируют.

## Установка и запуск

Требуется Node.js 22.12+, MariaDB 11.4 и RabbitMQ (удобно через `docker compose`).

```bash
cp .env.example .env
docker compose up -d            # MariaDB и RabbitMQ
npm ci
npm run migrate
SEED_ADMIN_PASSWORD='ваш-пароль-от-10-символов' npm run seed:admin   # без пароля будет сгенерирован случайный
npm run dev:backend             # http://localhost:4000, документация на /docs
npm run dev:frontend            # http://localhost:5173
```

Ключевые переменные окружения (полный список в `.env.example`):

| Переменная                        | Назначение                                                                                                                                                                    |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `JWT_SECRET`                      | Секрет подписи (минимум 32 символа). При `NODE_ENV=production` значение по умолчанию не принимается                                                                           |
| `NODE_ENV`                        | `production` включает флаг `Secure` у cookie                                                                                                                                  |
| `TRUST_PROXY`                     | Число доверенных reverse-proxy; нужно, чтобы лимитер входа видел реальный IP клиента                                                                                          |
| `AMQP_URL`                        | Если не задан, команды не пишутся в outbox и не публикуются, API отвечает `queuedToGame: false`; если задан, `queuedToGame: true` значит «команда надёжно сохранена в outbox» |
| `ECONOMY_RECONCILE_CACHE_SECONDS` | Сколько секунд дашборд переиспользует результат сверки баланса с журналом (60 по умолчанию, `0` отключает кэш)                                                                |

## Тесты

Реальные числа последнего прогона:

| Команда                        | Что проверяет                                                                                                                                                                                                                                                                                                                                                                                                  | Тестов |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -----: |
| `npm test` (backend)           | Юнит: сервисы, `AdminAuthGuard`, лимитер, конфиг, контракт сообщений, переполнение баланса, отзыв токена, журнал отказов, security-заголовки, TTL-кэш, OpenAPI-документ, HTTP-маршрутизация через `supertest` на заглушках репозиториев                                                                                                                                                                        |     60 |
| `npm test` (frontend)          | Vue-компоненты, форматтеры (`vitest`, `jsdom`) и сборка продакшен-бандла с проверкой CSP                                                                                                                                                                                                                                                                                                                       |      4 |
| `npm run test:integration`     | MariaDB 11.4 и RabbitMQ в service-контейнерах CI: логин и cookie, матрица RBAC, аудит на каждое действие, контракт команд в `game.inbox`, запросы дашборда экономики на посеянных `money_transactions`, конкурентный `givemoney`, outbox (брокер недоступен, откат транзакции, параллельные relay без дублей), отзыв токена при выходе, журнал отказов и неудачных входов, корректность и кэш сверки экономики |     69 |
| `npm run e2e -w frontend`      | Playwright (Chromium): вход, поиск игрока, карточка, выдача бана; ошибка 403 от API (API замокан через `page.route`)                                                                                                                                                                                                                                                                                           |      2 |
| `npm run e2e:real -w frontend` | Playwright без моков: реальный API, MariaDB, RabbitMQ и продакшен-сборка Vue с CSP: неверный и верный вход, поиск, бан, строка в аудите, отсутствие CSP-нарушений                                                                                                                                                                                                                                              |      1 |

Прочее: `npm run lint`, `npm run format:check`, `npm run typecheck` (`tsc` и `vue-tsc`), `npm run build`. Интеграционные тесты запускаются только в CI (локально Docker не используется): четыре задачи GitHub Actions `check`, `integration`, `e2e`, `e2e-real`.

## Engineering Decisions

- **Kysely вместо ORM.** Нужен точный контроль над `SELECT ... FOR UPDATE`, агрегатами по журналу денег и отсутствие неявных миграций поверх схемы, которой владеет игра.
- **`admin_level` читается из БД на каждый запрос.** JWT хранит только `sub`; права берутся из таблицы, поэтому понижение вступает в силу мгновенно. Цена: один лёгкий запрос по первичному ключу на вызов.
- **Изменение, аудит и команда в игру в одной транзакции.** Невозможно получить бан или выдачу денег без записи в `admin_audit`, а команда в игру не теряется при падении брокера или процесса: она лежит в `admin_outbox`, пока relay не получит confirm. Доставка at-least-once (повтор возможен при падении между confirm и коммитом), `id` конверта стабилен, потребитель может дедуплицировать. Relay работает в `READ COMMITTED`, чтобы вставки обработчиков запросов не ждали его блокировок.
- **Сверка экономики:** покрывающие индексы и кэш результата вместо полного `JOIN` на каждый запрос, обоснование в [ADR 0001](docs/adr/0001-economy-reconciliation.md).
- **Один источник валидации.** `zod`-схемы проверяют вход и порождают JSON Schema для OpenAPI; тот же подход применён к контракту сообщений игры.
- **Лимитер входа с двумя корзинами:** `IP+логин` против перебора пароля и отдельный потолок на IP против password spraying; ключи вытесняются по окну, чтобы случайные логины не раздували память.
- **Безопасные значения по умолчанию.** В продакшене нельзя стартовать с дефолтным секретом JWT, `seed:admin` не знает фиксированного пароля, cookie получает `Secure`, алгоритм JWT зафиксирован как `HS256`.
- **Тесты слоями.** Юнит-тесты быстрые и без БД; интеграционные ходят через настоящий HTTP на живых MariaDB и RabbitMQ; E2E на моках проверяет интерфейс, один сценарий на реальном backend проверяет связку целиком. Результаты аудита кода и исправления описаны в [docs/audit.md](docs/audit.md).

## Known Limitations

- Outbox: доставка at-least-once (повтор возможен при падении процесса между confirm брокера и коммитом), порядок гарантирован только при одном relay; опубликованные строки `admin_outbox` не удаляются автоматически, повторы идут с задержкой до 60 с без лимита числа попыток. Устаревшая команда (кик спустя часы простоя брокера) будет доставлена.
- Можно выдать несколько активных банов одному аккаунту; читатели берут самый свежий.
- Список отозванных токенов лежит в MariaDB: каждый запрос делает ещё одну выборку по первичному ключу `jti`. Нет ротации ключей JWT и отзыва всех сессий аккаунта одним действием.
- CSP продакшен-сборки Vue задан `<meta>`-тегом; `frame-ancestors` в `<meta>` не работает, его должен отправлять сервер, раздающий статику. Панель рассчитана на развёртывание за доверенным reverse-proxy.
- Кэш сверки экономики живёт в памяти процесса и устаревает до `ECONOMY_RECONCILE_CACHE_SECONDS`; индексы по `money_transactions` панель создаёт своей миграцией, но таблицей владеет игра. Замеры на больших объёмах не проводились (см. [ADR 0001](docs/adr/0001-economy-reconciliation.md)).
- Сквозной E2E на реальном backend один (вход, поиск, бан, запись в аудите); доставку команды из outbox в `game.inbox` проверяют интеграционные тесты, а не браузерный сценарий. Скриншоты в README сняты на моках.

## Документация

- [docs/audit.md](docs/audit.md) — аудит: найденные ошибки, риски и что исправлено.
- [docs/openapi.json](docs/openapi.json) — OpenAPI-описание API.
- [docs/adr/0001-economy-reconciliation.md](docs/adr/0001-economy-reconciliation.md) — ADR: индексы и кэш сверки экономики.
- [docs/interview-notes.md](docs/interview-notes.md) — разбор архитектурных решений к собеседованию.
