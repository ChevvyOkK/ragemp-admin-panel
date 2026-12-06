import 'dotenv/config';
import amqp from 'amqplib';
import bcrypt from 'bcryptjs';
import { Migrator, type Kysely } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  adminGameCommandSchema,
  buildGameCommand,
  QUEUES,
} from '../../src/contract/game-commands.js';
import { parseConfig } from '../../src/core/config.js';
import { RabbitGamePublisher } from '../../src/core/rabbitmq.js';
import { createDb, migrationProvider } from '../../src/db/database.js';
import type { Database } from '../../src/db/schema.js';
import { ModerationRepository } from '../../src/modules/moderation/moderation.repository.js';
import { ModerationService } from '../../src/modules/moderation/moderation.service.js';
import { DbSecurityLog } from '../../src/modules/audit/security-log.js';
import { OutboxRelay } from '../../src/modules/outbox/outbox.relay.js';

const config = parseConfig(process.env);
const amqpUrl = process.env.AMQP_URL ?? 'amqp://ragemp:ragemp@127.0.0.1:5672';
// Nothing listens on port 1, so connecting fails immediately: a broker that is down.
const DEAD_BROKER_URL = 'amqp://ragemp:ragemp@127.0.0.1:1';

let db: Kysely<Database>;
const publishers: RabbitGamePublisher[] = [];

function newPublisher(url = amqpUrl): RabbitGamePublisher {
  const p = new RabbitGamePublisher(url);
  publishers.push(p);
  return p;
}

async function readQueue(): Promise<string[]> {
  const conn = await amqp.connect(amqpUrl);
  const ch = await conn.createChannel();
  const ids: string[] = [];
  for (;;) {
    const msg = await ch.get(QUEUES.toGame, { noAck: true });
    if (!msg) break;
    ids.push(adminGameCommandSchema.parse(JSON.parse(msg.content.toString('utf8'))).id);
  }
  await ch.close();
  await conn.close();
  return ids;
}

describe('transactional outbox on MariaDB + RabbitMQ', () => {
  let adminId: number;
  let targetId: number;
  let service: ModerationService;
  const principal = () => ({ accountId: adminId, login: 'chief', adminLevel: 3 });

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
    // Declares game.inbox (and the dead-letter topology) before the first relay run.
    await newPublisher().connect();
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

    const hash = await bcrypt.hash('pass12345', 4);
    const a = await db
      .insertInto('accounts')
      .values({ login: 'chief', password_hash: hash, admin_level: 3 })
      .executeTakeFirstOrThrow();
    const t = await db
      .insertInto('accounts')
      .values({ login: 'victim', password_hash: hash, admin_level: 0 })
      .executeTakeFirstOrThrow();
    adminId = Number(a.insertId);
    targetId = Number(t.insertId);
    service = new ModerationService(new ModerationRepository(db), true, new DbSecurityLog(db));
  });

  afterAll(async () => {
    await Promise.all(publishers.map((p) => p.close()));
    await db?.destroy();
  });

  it('stores the command with the sanction and audit row, before any broker is involved', async () => {
    const res = await service.ban(principal(), targetId, 0, 'cheats');
    expect(res.queuedToGame).toBe(true);

    const rows = await db.selectFrom('admin_outbox').selectAll().execute();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ type: 'admin.ban', attempts: 0, published_at: null });
    expect(await readQueue()).toEqual([]);
  });

  it('rolls the ban and the audit row back when the outbox insert fails', async () => {
    const duplicate = buildGameCommand('admin.kick', {
      accountId: targetId,
      adminLogin: 'chief',
      reason: 'first',
    });
    const repo = new ModerationRepository(db);
    const entry = {
      adminAccountId: adminId,
      action: 'kick',
      targetAccountId: targetId,
      details: {},
    } as const;
    await repo.kick(entry, duplicate);

    await expect(
      repo.ban(
        { ...entry, action: 'ban' },
        targetId,
        'x',
        null,
        buildGameCommand(
          'admin.ban',
          {
            accountId: targetId,
            adminLogin: 'chief',
            reason: 'x',
            expiresAt: null,
          },
          duplicate.id,
        ),
      ),
    ).rejects.toThrow();

    expect(await db.selectFrom('bans').select('id').execute()).toEqual([]);
    expect(await db.selectFrom('admin_audit').select('id').execute()).toHaveLength(1);
  });

  it('delivers commands issued while the broker was down once it is back, in order, without loss', async () => {
    await service.kick(principal(), targetId, 'one');
    await service.ban(principal(), targetId, 1, 'two');
    await service.kick(principal(), targetId, 'three');

    const down = new OutboxRelay(db, newPublisher(DEAD_BROKER_URL), { backoffMs: () => 0 });
    expect(await down.runOnce()).toEqual({ published: 0, failed: 1 });
    const stuck = await db
      .selectFrom('admin_outbox')
      .select(['attempts', 'last_error', 'published_at'])
      .orderBy('id')
      .execute();
    expect(stuck.map((r) => r.published_at)).toEqual([null, null, null]);
    expect(stuck[0]!.attempts).toBe(1);
    expect(stuck[0]!.last_error).toBeTruthy();
    expect(await readQueue()).toEqual([]);

    const up = new OutboxRelay(db, newPublisher());
    expect(await up.drain()).toBe(3);

    const delivered = await readQueue();
    const stored = await db.selectFrom('admin_outbox').select('message_id').orderBy('id').execute();
    expect(delivered).toEqual(stored.map((r) => r.message_id));
    const left = await db.selectFrom('admin_outbox').select('published_at').execute();
    expect(left.every((r) => r.published_at !== null)).toBe(true);
    // A published row is never picked up again.
    expect(await up.drain()).toBe(0);
    expect(await readQueue()).toEqual([]);
  });

  it('backs off after a failure instead of retrying the row on every pass', async () => {
    await service.kick(principal(), targetId, 'later');
    const down = new OutboxRelay(db, newPublisher(DEAD_BROKER_URL), { backoffMs: () => 60_000 });
    expect(await down.runOnce()).toEqual({ published: 0, failed: 1 });
    // The row is not due for a minute, so a relay with a healthy broker leaves it alone for now.
    expect(await new OutboxRelay(db, newPublisher()).runOnce()).toEqual({
      published: 0,
      failed: 0,
    });
    expect(await readQueue()).toEqual([]);
  });

  it('publishes every command exactly once when several relays run concurrently', async () => {
    const total = 40;
    for (let i = 0; i < total; i++) await service.kick(principal(), targetId, `k${i}`);

    const relays = Array.from(
      { length: 4 },
      () => new OutboxRelay(db, newPublisher(), { batchSize: 5 }),
    );
    const counts = await Promise.all(relays.map((r) => r.drain()));
    // A relay that finds every remaining row locked stops early; a final pass takes the rest.
    const rest = await relays[0]!.drain();
    expect(counts.reduce((a, b) => a + b, 0) + rest).toBe(total);

    const ids = await readQueue();
    expect(ids).toHaveLength(total);
    expect(new Set(ids).size).toBe(total);
    const unpublished = await db
      .selectFrom('admin_outbox')
      .select('id')
      .where('published_at', 'is', null)
      .execute();
    expect(unpublished).toEqual([]);
  });
});
