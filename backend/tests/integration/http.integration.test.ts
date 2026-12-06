import 'dotenv/config';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import amqp from 'amqplib';
import bcrypt from 'bcryptjs';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { Migrator, type Kysely } from 'kysely';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../../src/app.module.js';
import { adminGameCommandSchema, QUEUES } from '../../src/contract/game-commands.js';
import { parseConfig } from '../../src/core/config.js';
import { TOKENS } from '../../src/core/tokens.js';
import type { OutboxRelay } from '../../src/modules/outbox/outbox.relay.js';
import { RabbitGamePublisher } from '../../src/core/rabbitmq.js';
import { createDb, migrationProvider } from '../../src/db/database.js';
import type { Database } from '../../src/db/schema.js';
import { applyHttpSettings, applySecurityHeaders } from '../../src/http-setup.js';
import { ADMIN_COOKIE_NAME } from '../../src/modules/auth/auth.guard.js';

const amqpUrl = process.env.AMQP_URL ?? 'amqp://ragemp:ragemp@127.0.0.1:5672';
const config = parseConfig({
  ...process.env,
  AMQP_URL: amqpUrl,
  JWT_SECRET: 'http-integration-secret-at-least-32-chars',
  // Tests seed and tamper with balances between calls, so the dashboard must not serve a cached result.
  ECONOMY_RECONCILE_CACHE_SECONDS: '0',
});

const DAY = 24 * 3600 * 1000;

let db: Kysely<Database>;
let publisher: RabbitGamePublisher;
let app: INestApplication;
let http: ReturnType<INestApplication['getHttpServer']>;

type Level = 0 | 1 | 2 | 3;
const LEVELS: Level[] = [0, 1, 2, 3];

interface Seed {
  levels: Record<Level, number>;
  playerAccId: number;
  playerCharId: number;
}

function cookieFor(accountId: number): string {
  const token = jwt.sign({ sub: String(accountId) }, config.JWT_SECRET, {
    algorithm: 'HS256',
    jwtid: randomUUID(),
  });
  return `${ADMIN_COOKIE_NAME}=${token}`;
}

async function drainQueue(count: number) {
  // Commands sit in admin_outbox until the relay runs; the app under test does not start its timer.
  await app.get<OutboxRelay>(TOKENS.OUTBOX_RELAY).drain();
  const conn = await amqp.connect(amqpUrl);
  const ch = await conn.createChannel();
  const messages: Array<{
    parsed: ReturnType<typeof adminGameCommandSchema.parse>;
    props: object;
  }> = [];
  for (let i = 0; i < count; i++) {
    const msg = await ch.get(QUEUES.toGame, { noAck: true });
    if (!msg) throw new Error(`Missing message ${i + 1} of ${count}`);
    messages.push({
      parsed: adminGameCommandSchema.parse(JSON.parse(msg.content.toString('utf8'))),
      props: msg.properties,
    });
  }
  const extra = await ch.get(QUEUES.toGame, { noAck: true });
  await ch.close();
  await conn.close();
  return { messages, extra: extra !== false };
}

async function createCharacter(
  accountId: number,
  first: string,
  last: string,
  cash: number,
  bank: number,
) {
  const res = await db
    .insertInto('characters')
    .values({
      account_id: accountId,
      first_name: first,
      last_name: last,
      gender: 'male',
      father: 1,
      mother: 2,
      similarity: 50,
      skin_tone: 50,
      hair: 1,
      hair_color: 1,
      eye_color: 1,
      pos_x: 0,
      pos_y: 0,
      pos_z: 0,
      heading: 0,
      health: 100,
      cash,
      bank,
    })
    .executeTakeFirstOrThrow();
  return Number(res.insertId);
}

async function seed(): Promise<Seed> {
  const hash = await bcrypt.hash('pass12345', 4);
  const levels = {} as Seed['levels'];
  for (const lvl of LEVELS) {
    const r = await db
      .insertInto('accounts')
      .values({ login: `lvl${lvl}`, password_hash: hash, admin_level: lvl })
      .executeTakeFirstOrThrow();
    levels[lvl] = Number(r.insertId);
  }
  const p = await db
    .insertInto('accounts')
    .values({ login: 'victim', password_hash: hash, admin_level: 0, discord_tag: 'v#1' })
    .executeTakeFirstOrThrow();
  const playerAccId = Number(p.insertId);
  const playerCharId = await createCharacter(playerAccId, 'Victor', 'Vale', 100, 200);
  await db
    .insertInto('money_transactions')
    .values([
      {
        character_id: playerCharId,
        kind: 'cash',
        amount: 100,
        balance_after: 100,
        reason: 'character_start',
        counterparty_character_id: null,
      },
      {
        character_id: playerCharId,
        kind: 'bank',
        amount: 200,
        balance_after: 200,
        reason: 'character_start',
        counterparty_character_id: null,
      },
    ])
    .execute();
  return { levels, playerAccId, playerCharId };
}

describe('HTTP API on MariaDB + RabbitMQ', () => {
  beforeAll(async () => {
    db = createDb({
      host: config.DB_HOST,
      port: config.DB_PORT,
      database: config.TEST_DB_NAME,
      user: config.DB_USER,
      password: config.DB_PASSWORD,
    });
    const { error } = await new Migrator({ db, provider: migrationProvider }).migrateToLatest();
    if (error) throw error;

    publisher = new RabbitGamePublisher(amqpUrl);
    await publisher.connect();

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.register({ config, db, publisher, manageLifecycle: false })],
    }).compile();
    app = moduleRef.createNestApplication();
    applyHttpSettings(app, config);
    applySecurityHeaders(app);
    app.use(cookieParser());
    await app.init();
    http = app.getHttpServer();
  });

  beforeEach(async () => {
    for (const table of [
      'admin_outbox',
      'revoked_tokens',
      'admin_security_events',
      'jail_sentences',
      'anticheat_alerts',
      'money_transactions',
      'admin_audit',
      'bans',
      'inventory_items',
      'characters',
      'accounts',
    ] as const) {
      await db.deleteFrom(table).execute();
    }
    const conn = await amqp.connect(amqpUrl);
    const ch = await conn.createChannel();
    await ch.purgeQueue(QUEUES.toGame);
    await ch.close();
    await conn.close();
  });

  afterAll(async () => {
    await app?.close();
    await publisher?.close();
    await db?.destroy();
  });

  describe('login and session', () => {
    it('issues an httpOnly cookie that opens /me, and logout clears it', async () => {
      const s = await seed();
      const agent = request.agent(http);
      const login = await agent
        .post('/api/auth/login')
        .send({ login: 'lvl2', password: 'pass12345' })
        .expect(200);
      expect(login.body.admin).toEqual({ accountId: s.levels[2], login: 'lvl2', adminLevel: 2 });
      expect(login.body.token).toBeUndefined();
      const setCookie = String(login.headers['set-cookie']);
      expect(setCookie).toContain(`${ADMIN_COOKIE_NAME}=`);
      expect(setCookie).toMatch(/HttpOnly/i);
      expect(setCookie).toMatch(/SameSite=Lax/i);

      const me = await agent.get('/api/auth/me').expect(200);
      expect(me.body.admin.login).toBe('lvl2');

      const logout = await agent.post('/api/auth/logout').expect(200);
      expect(String(logout.headers['set-cookie'])).toContain(`${ADMIN_COOKIE_NAME}=;`);
      await agent.get('/api/auth/me').expect(401);
    });

    it('rejects a replayed token after logout, while a newer session keeps working', async () => {
      await seed();
      const login = () =>
        request(http).post('/api/auth/login').send({ login: 'lvl2', password: 'pass12345' });
      const stolen = String((await login().expect(200)).headers['set-cookie']);
      const other = String((await login().expect(200)).headers['set-cookie']);

      await request(http).get('/api/auth/me').set('Cookie', stolen).expect(200);
      await request(http).post('/api/auth/logout').set('Cookie', stolen).expect(200);
      await request(http).get('/api/auth/me').set('Cookie', stolen).expect(401);
      await request(http).get('/api/players').set('Cookie', stolen).expect(401);
      await request(http).get('/api/auth/me').set('Cookie', other).expect(200);

      const rows = await db.selectFrom('revoked_tokens').selectAll().execute();
      expect(rows).toHaveLength(1);
      expect(rows[0]!.expires_at.getTime()).toBeGreaterThan(Date.now());
    });

    it('purges denylist rows of expired tokens on the next logout', async () => {
      const s = await seed();
      await db
        .insertInto('revoked_tokens')
        .values({
          jti: randomUUID(),
          account_id: s.levels[2],
          expires_at: new Date(Date.now() - 1000),
        })
        .execute();
      const token = jwt.sign({ sub: String(s.levels[2]) }, config.JWT_SECRET, {
        algorithm: 'HS256',
        jwtid: randomUUID(),
        expiresIn: 3600,
      });
      await request(http)
        .post('/api/auth/logout')
        .set('Cookie', `${ADMIN_COOKIE_NAME}=${token}`)
        .expect(200);
      const rows = await db.selectFrom('revoked_tokens').select('jti').execute();
      expect(rows).toHaveLength(1);
    });

    it('rejects wrong passwords, unknown logins and non-admin accounts', async () => {
      await seed();
      const post = (body: object) => request(http).post('/api/auth/login').send(body);
      await post({ login: 'lvl2', password: 'nope-nope' }).expect(401);
      await post({ login: 'ghost', password: 'pass12345' }).expect(401);
      await post({ login: 'lvl0', password: 'pass12345' }).expect(403);
      await post({ login: '' }).expect(400);
    });

    it('revokes access immediately when an admin is demoted in the database', async () => {
      const s = await seed();
      const cookie = cookieFor(s.levels[2]);
      await request(http).get('/api/players').set('Cookie', cookie).expect(200);
      await db
        .updateTable('accounts')
        .set({ admin_level: 0 })
        .where('id', '=', s.levels[2])
        .execute();
      await request(http).get('/api/players').set('Cookie', cookie).expect(403);
    });

    it('rejects a missing, malformed or expired token', async () => {
      const s = await seed();
      await request(http).get('/api/players').expect(401);
      await request(http)
        .get('/api/players')
        .set('Cookie', `${ADMIN_COOKIE_NAME}=garbage`)
        .expect(401);
      const expired = jwt.sign({ sub: String(s.levels[3]) }, config.JWT_SECRET, {
        expiresIn: -10,
      });
      await request(http)
        .get('/api/players')
        .set('Cookie', `${ADMIN_COOKIE_NAME}=${expired}`)
        .expect(401);
    });
  });

  describe('RBAC matrix by admin_level', () => {
    interface Call {
      name: string;
      min: number;
      run: (cookie: string, s: Seed) => request.Test;
    }
    const post = (path: (s: Seed) => string, body?: object) => (cookie: string, s: Seed) => {
      const req = request(http).post(path(s)).set('Cookie', cookie);
      return body ? req.send(body) : req;
    };
    const get = (path: (s: Seed) => string) => (cookie: string, s: Seed) =>
      request(http).get(path(s)).set('Cookie', cookie);

    const calls: Call[] = [
      { name: 'GET /api/players', min: 1, run: get(() => '/api/players') },
      { name: 'GET /api/players/:id', min: 1, run: get((s) => `/api/players/${s.playerAccId}`) },
      { name: 'GET /api/economy/overview', min: 1, run: get(() => '/api/economy/overview') },
      { name: 'GET /api/audit', min: 1, run: get(() => '/api/audit') },
      { name: 'GET /api/alerts', min: 1, run: get(() => '/api/alerts') },
      {
        name: 'POST kick',
        min: 1,
        run: post((s) => `/api/players/${s.playerAccId}/kick`, { reason: 'afk' }),
      },
      {
        name: 'POST jail',
        min: 1,
        run: post((s) => `/api/players/${s.playerAccId}/jail`, { minutes: 5, reason: 'vdm' }),
      },
      { name: 'POST unjail', min: 1, run: post((s) => `/api/players/${s.playerAccId}/unjail`) },
      {
        name: 'POST ban',
        min: 2,
        run: post((s) => `/api/players/${s.playerAccId}/ban`, { hours: 1, reason: 'cheats' }),
      },
      {
        name: 'POST givemoney',
        min: 3,
        run: post((s) => `/api/players/${s.playerAccId}/givemoney`, { kind: 'cash', amount: 10 }),
      },
    ];

    const matrix = calls.flatMap((call) => LEVELS.map((lvl) => ({ call, lvl })));

    it.each(matrix)('$call.name as level $lvl', async ({ call, lvl }) => {
      const s = await seed();
      const res = await call.run(cookieFor(s.levels[lvl]), s);
      if (lvl >= call.min) {
        expect([401, 403]).not.toContain(res.status);
        expect(res.status).toBeLessThan(500);
      } else {
        expect(res.status).toBe(403);
      }
    });
  });

  describe('moderation: audit log and game commands', () => {
    it('writes one admin_audit row per admin action with the acting admin and target', async () => {
      const s = await seed();
      const chief = cookieFor(s.levels[3]);
      const base = `/api/players/${s.playerAccId}`;
      const act = (path: string, body?: object) => {
        const req = request(http).post(`${base}/${path}`).set('Cookie', chief);
        return (body ? req.send(body) : req).expect(201);
      };

      await act('kick', { reason: 'afk' });
      await act('jail', { minutes: 10, reason: 'vdm' });
      await act('unjail');
      await act('ban', { hours: 24, reason: 'cheats' });
      await act('givemoney', { kind: 'bank', amount: 777 });

      const rows = await db.selectFrom('admin_audit').selectAll().orderBy('id').execute();
      expect(rows.map((r) => r.action)).toEqual(['kick', 'jail', 'unjail', 'ban', 'givemoney']);
      for (const row of rows) {
        expect(row.admin_account_id).toBe(s.levels[3]);
        expect(row.target_account_id).toBe(s.playerAccId);
        const details = typeof row.details === 'string' ? JSON.parse(row.details) : row.details;
        expect(details).toMatchObject({ source: 'web_panel', name: 'Victor Vale' });
      }

      const api = await request(http)
        .get('/api/audit')
        .query({ action: 'ban' })
        .set('Cookie', chief)
        .expect(200);
      expect(api.body.total).toBe(1);
      expect(api.body.items[0]).toMatchObject({
        adminLogin: 'lvl3',
        targetLogin: 'victim',
        action: 'ban',
      });
    });

    it('does not write an audit row or a ban when the request is rejected', async () => {
      const s = await seed();
      await request(http)
        .post(`/api/players/${s.playerAccId}/ban`)
        .set('Cookie', cookieFor(s.levels[1]))
        .send({ hours: 1, reason: 'x' })
        .expect(403);
      await request(http)
        .post(`/api/players/${s.playerAccId}/ban`)
        .set('Cookie', cookieFor(s.levels[3]))
        .send({ hours: -5, reason: 'x' })
        .expect(400);
      expect(await db.selectFrom('admin_audit').select('id').execute()).toEqual([]);
      expect(await db.selectFrom('bans').select('id').execute()).toEqual([]);
    });

    it('publishes kick, ban, jail and unjail to game.inbox with the exact contract', async () => {
      const s = await seed();
      const chief = cookieFor(s.levels[3]);
      const base = `/api/players/${s.playerAccId}`;
      const act = (path: string, body?: object) => {
        const req = request(http).post(`${base}/${path}`).set('Cookie', chief);
        return (body ? req.send(body) : req).expect(201);
      };

      const kick = await act('kick', { reason: 'afk' });
      const perma = await act('ban', { hours: 0, reason: 'perma' });
      await act('ban', { hours: 48, reason: 'temp' });
      await act('jail', { minutes: 15, reason: 'vdm' });
      await act('unjail');
      expect(kick.body.queuedToGame).toBe(true);
      expect(perma.body.queuedToGame).toBe(true);

      const { messages, extra } = await drainQueue(5);
      expect(extra).toBe(false);
      expect(messages.map((m) => m.parsed.type)).toEqual([
        'admin.kick',
        'admin.ban',
        'admin.ban',
        'admin.jail',
        'admin.unjail',
      ]);

      const payloads = messages.map((m) => m.parsed.payload);
      expect(payloads[0]).toEqual({ accountId: s.playerAccId, adminLogin: 'lvl3', reason: 'afk' });
      expect(payloads[1]).toEqual({
        accountId: s.playerAccId,
        adminLogin: 'lvl3',
        reason: 'perma',
        expiresAt: null,
      });
      const timed = payloads[2] as { expiresAt: string };
      const delta = new Date(timed.expiresAt).getTime() - Date.now();
      expect(Math.abs(delta - 48 * 3600 * 1000)).toBeLessThan(60_000);
      expect(payloads[3]).toEqual({
        accountId: s.playerAccId,
        characterId: s.playerCharId,
        adminLogin: 'lvl3',
        minutes: 15,
        reason: 'vdm',
      });
      expect(payloads[4]).toEqual({
        accountId: s.playerAccId,
        characterId: s.playerCharId,
        adminLogin: 'lvl3',
      });

      for (const m of messages) {
        expect(m.props).toMatchObject({
          deliveryMode: 2,
          contentType: 'application/json',
          messageId: m.parsed.id,
        });
      }
      expect(new Set(messages.map((m) => m.parsed.id)).size).toBe(5);
    });

    it('publishes nothing when validation or target lookup fails', async () => {
      const s = await seed();
      const chief = cookieFor(s.levels[3]);
      await request(http)
        .post(`/api/players/${s.playerAccId}/jail`)
        .set('Cookie', chief)
        .send({ minutes: 99999, reason: 'x' })
        .expect(400);
      await request(http)
        .post('/api/players/999999/kick')
        .set('Cookie', chief)
        .send({ reason: 'x' })
        .expect(404);
      const { extra } = await drainQueue(0);
      expect(extra).toBe(false);
    });

    it('refuses to overflow a balance and leaves ledger and audit untouched', async () => {
      const s = await seed();
      await db
        .updateTable('characters')
        .set({ cash: 4_294_967_000 })
        .where('id', '=', s.playerCharId)
        .execute();
      await request(http)
        .post(`/api/players/${s.playerAccId}/givemoney`)
        .set('Cookie', cookieFor(s.levels[3]))
        .send({ kind: 'cash', amount: 1000 })
        .expect(400);
      expect(await db.selectFrom('money_transactions').select('id').execute()).toHaveLength(2);
      expect(await db.selectFrom('admin_audit').select('id').execute()).toEqual([]);
    });
  });

  describe('security events: denied actions and failed logins', () => {
    it('records failed and denied logins with the login and address, never the password', async () => {
      const s = await seed();
      const attempt = (login: string, password: string) =>
        request(http).post('/api/auth/login').send({ login, password });
      await attempt('lvl2', 'wrong-password-123').expect(401);
      await attempt('ghost', 'another-guess-456').expect(401);
      await attempt('lvl0', 'pass12345').expect(403);
      await attempt('lvl2', 'pass12345').expect(200);

      const rows = await db.selectFrom('admin_security_events').selectAll().orderBy('id').execute();
      expect(rows.map((r) => [r.kind, r.login, r.admin_account_id])).toEqual([
        ['login_failed', 'lvl2', s.levels[2]],
        ['login_failed', 'ghost', null],
        ['login_denied', 'lvl0', s.levels[0]],
      ]);
      expect(rows.every((r) => r.ip)).toBe(true);
      const dump = JSON.stringify(rows);
      for (const secret of ['wrong-password-123', 'another-guess-456', 'pass12345']) {
        expect(dump).not.toContain(secret);
      }
    });

    it('records a level-denied action and a hierarchy denial, and still writes no admin_audit row', async () => {
      const s = await seed();
      await request(http)
        .post(`/api/players/${s.playerAccId}/ban`)
        .set('Cookie', cookieFor(s.levels[1]))
        .send({ hours: 1, reason: 'x' })
        .expect(403);
      await request(http)
        .post(`/api/players/${s.levels[2]}/kick`)
        .set('Cookie', cookieFor(s.levels[2]))
        .send({ reason: 'x' })
        .expect(403);

      const rows = await db.selectFrom('admin_security_events').selectAll().orderBy('id').execute();
      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({
        kind: 'action_denied',
        admin_account_id: s.levels[1],
        action: 'POST /api/players/:accountId/ban',
        target_account_id: s.playerAccId,
      });
      expect(rows[1]).toMatchObject({
        kind: 'action_denied',
        admin_account_id: s.levels[2],
        action: 'kick',
        target_account_id: s.levels[2],
      });
      expect(await db.selectFrom('admin_audit').select('id').execute()).toEqual([]);
    });

    it('exposes the events to level 3 only', async () => {
      const s = await seed();
      await request(http).post('/api/auth/login').send({ login: 'lvl2', password: 'nope-nope' });
      await request(http)
        .get('/api/audit/security')
        .set('Cookie', cookieFor(s.levels[2]))
        .expect(403);
      const res = await request(http)
        .get('/api/audit/security?kind=login_failed')
        .set('Cookie', cookieFor(s.levels[3]))
        .expect(200);
      expect(res.body.total).toBe(1);
      expect(res.body.items[0]).toMatchObject({ kind: 'login_failed', login: 'lvl2' });
    });
  });

  describe('economy dashboard on seeded money_transactions', () => {
    async function seedEconomy() {
      const s = await seed();
      await db.deleteFrom('money_transactions').execute();
      await db
        .updateTable('characters')
        .set({ cash: 2500, bank: 155000 })
        .where('id', '=', s.playerCharId)
        .execute();
      const bAcc = await db
        .insertInto('accounts')
        .values({ login: 'bob', password_hash: 'x'.repeat(60), admin_level: 0 })
        .executeTakeFirstOrThrow();
      const bChar = await createCharacter(Number(bAcc.insertId), 'Bob', 'Stone', 300, 0);

      const now = new Date();
      const old = new Date(Date.now() - 10 * DAY);
      const row = (
        character_id: number,
        kind: 'cash' | 'bank',
        amount: number,
        balance_after: number,
        reason: string,
        created_at: Date,
      ) => ({
        character_id,
        kind,
        amount,
        balance_after,
        reason,
        counterparty_character_id: null,
        created_at,
      });
      await db
        .insertInto('money_transactions')
        .values([
          row(s.playerCharId, 'cash', 1000, 1000, 'character_start', old),
          row(s.playerCharId, 'bank', 5000, 5000, 'character_start', old),
          row(s.playerCharId, 'cash', 2000, 3000, 'job_courier', now),
          row(s.playerCharId, 'cash', -500, 2500, 'shop_purchase', now),
          row(s.playerCharId, 'bank', 150000, 155000, 'admin_give', now),
          row(bChar, 'cash', 300, 300, 'job_courier', now),
        ])
        .execute();
      return { s, bChar };
    }

    it('aggregates supply, flows, top earners and income spikes for the 24h window', async () => {
      const { s, bChar } = await seedEconomy();
      const res = await request(http)
        .get('/api/economy/overview')
        .set('Cookie', cookieFor(s.levels[1]))
        .expect(200);
      const o = res.body;

      expect(o.windowHours).toBe(24);
      expect(o.supply).toEqual({
        totalCash: 2800,
        totalBank: 155000,
        totalSupply: 157800,
        characterCount: 2,
      });
      expect(o.flowsByReason).toEqual([
        { reason: 'admin_give', totalInflow: 150000, totalOutflow: 0, txCount: 1 },
        { reason: 'job_courier', totalInflow: 2300, totalOutflow: 0, txCount: 2 },
        { reason: 'shop_purchase', totalInflow: 0, totalOutflow: 500, txCount: 1 },
      ]);
      const earners = o.topEarners.map((e: { characterId: number; income: number }) => [
        e.characterId,
        e.income,
      ]);
      expect(earners).toEqual([
        [s.playerCharId, 152000],
        [bChar, 300],
      ]);
      expect(o.anomalies.ledgerMismatches).toEqual([]);
      expect(o.anomalies.incomeSpikes).toEqual([
        expect.objectContaining({ characterId: s.playerCharId, income: 152000, threshold: 100000 }),
      ]);
    });

    it('widens the window with ?hours and ignores unsupported values', async () => {
      const { s } = await seedEconomy();
      const cookie = cookieFor(s.levels[1]);
      const overview = (hours: number) =>
        request(http).get(`/api/economy/overview?hours=${hours}`).set('Cookie', cookie).expect(200);

      const week = await overview(168);
      const weekReasons = week.body.flowsByReason.map((f: { reason: string }) => f.reason);
      expect(weekReasons).not.toContain('character_start');

      const month = await overview(720);
      expect(month.body.windowHours).toBe(720);
      expect(month.body.flowsByReason).toContainEqual({
        reason: 'character_start',
        totalInflow: 6000,
        totalOutflow: 0,
        txCount: 2,
      });

      expect((await overview(13)).body.windowHours).toBe(24);
    });

    it('flags a character whose balance diverges from the ledger', async () => {
      const { s } = await seedEconomy();
      await db
        .updateTable('characters')
        .set({ bank: 1 })
        .where('id', '=', s.playerCharId)
        .execute();
      const res = await request(http)
        .get('/api/economy/overview')
        .set('Cookie', cookieFor(s.levels[1]))
        .expect(200);
      expect(res.body.anomalies.ledgerMismatches).toEqual([
        {
          characterId: s.playerCharId,
          fullName: 'Victor Vale',
          kind: 'bank',
          balance: 1,
          ledger: 155000,
        },
      ]);
    });
  });
});
