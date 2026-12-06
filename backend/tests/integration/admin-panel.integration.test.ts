import 'dotenv/config';
import amqp from 'amqplib';
import bcrypt from 'bcryptjs';
import { Migrator, type Kysely } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { adminGameCommandSchema, QUEUES } from '../../src/contract/game-commands.js';
import { parseConfig } from '../../src/core/config.js';
import { RabbitGamePublisher } from '../../src/core/rabbitmq.js';
import { createDb, migrationProvider } from '../../src/db/database.js';
import type { Database } from '../../src/db/schema.js';
import { AuditRepository } from '../../src/modules/audit/audit.repository.js';
import { EconomyRepository } from '../../src/modules/economy/economy.repository.js';
import { ModerationRepository } from '../../src/modules/moderation/moderation.repository.js';
import { DbSecurityLog } from '../../src/modules/audit/security-log.js';
import { OutboxRelay } from '../../src/modules/outbox/outbox.relay.js';
import { ModerationService } from '../../src/modules/moderation/moderation.service.js';
import { PlayersRepository } from '../../src/modules/players/players.repository.js';

const config = parseConfig(process.env);
const amqpUrl = process.env.AMQP_URL ?? 'amqp://ragemp:ragemp@127.0.0.1:5672';

let db: Kysely<Database>;
let publisher: RabbitGamePublisher;

describe('ragemp-admin-panel integration (MariaDB + RabbitMQ)', () => {
  beforeAll(async () => {
    db = createDb({
      host: config.DB_HOST,
      port: config.DB_PORT,
      database: config.TEST_DB_NAME,
      user: config.DB_USER,
      password: config.DB_PASSWORD,
    });

    const migrator = new Migrator({ db, provider: migrationProvider });
    const { error } = await migrator.migrateToLatest();
    if (error) throw error;

    publisher = new RabbitGamePublisher(amqpUrl);
    await publisher.connect();
  });

  beforeEach(async () => {
    await db.deleteFrom('admin_outbox').execute();
    await db.deleteFrom('revoked_tokens').execute();
    await db.deleteFrom('admin_security_events').execute();
    await db.deleteFrom('jail_sentences').execute();
    await db.deleteFrom('anticheat_alerts').execute();
    await db.deleteFrom('money_transactions').execute();
    await db.deleteFrom('admin_audit').execute();
    await db.deleteFrom('bans').execute();
    await db.deleteFrom('inventory_items').execute();
    await db.deleteFrom('characters').execute();
    await db.deleteFrom('accounts').execute();

    const conn = await amqp.connect(amqpUrl);
    const ch = await conn.createChannel();
    await ch.purgeQueue(QUEUES.toGame);
    await ch.close();
    await conn.close();
  });

  afterAll(async () => {
    await publisher?.close();
    await db?.destroy();
  });

  async function seedPlayers() {
    const hash = await bcrypt.hash('pass1234', 4);
    const adm = await db
      .insertInto('accounts')
      .values({ login: 'chief', password_hash: hash, admin_level: 3 })
      .executeTakeFirstOrThrow();
    const plr = await db
      .insertInto('accounts')
      .values({ login: 'vagos_kid', password_hash: hash, admin_level: 0, discord_tag: 'kid#0001' })
      .executeTakeFirstOrThrow();

    const adminId = Number(adm.insertId);
    const playerAccId = Number(plr.insertId);

    const ch = await db
      .insertInto('characters')
      .values({
        account_id: playerAccId,
        first_name: 'Carlos',
        last_name: 'Reyes',
        gender: 'male',
        father: 1,
        mother: 2,
        similarity: 50,
        skin_tone: 50,
        hair: 3,
        hair_color: 1,
        eye_color: 2,
        pos_x: 10,
        pos_y: 20,
        pos_z: 30,
        heading: 90,
        health: 100,
        cash: 1000,
        bank: 5000,
      })
      .executeTakeFirstOrThrow();
    const charId = Number(ch.insertId);

    await db
      .insertInto('money_transactions')
      .values([
        {
          character_id: charId,
          kind: 'cash',
          amount: 1000,
          balance_after: 1000,
          reason: 'character_start',
          counterparty_character_id: null,
        },
        {
          character_id: charId,
          kind: 'bank',
          amount: 5000,
          balance_after: 5000,
          reason: 'character_start',
          counterparty_character_id: null,
        },
      ])
      .execute();

    await db
      .insertInto('inventory_items')
      .values({ character_id: charId, slot: 0, item_key: 'water', quantity: 3 })
      .execute();

    return { adminId, playerAccId, charId };
  }

  it('searches players and builds full dossier without exposing password_hash', async () => {
    const { playerAccId } = await seedPlayers();
    const repo = new PlayersRepository(db);

    const search = await repo.search('Carlos', 10, 0);
    expect(search.total).toBe(1);
    expect(search.items[0]?.login).toBe('vagos_kid');

    const dossier = await repo.findDossier(playerAccId);
    expect(dossier?.character?.firstName).toBe('Carlos');
    expect(dossier?.inventory).toEqual([{ slot: 0, itemKey: 'water', quantity: 3 }]);
    expect(dossier?.transactions).toHaveLength(2);
    expect('password_hash' in (dossier ?? {})).toBe(false);
  });

  it('keeps balances, ledger, and audit consistent under 10 concurrent giveMoney calls', async () => {
    const { adminId, playerAccId, charId } = await seedPlayers();
    const modRepo = new ModerationRepository(db);
    const modService = new ModerationService(modRepo, true, new DbSecurityLog(db));
    const economyRepo = new EconomyRepository(db);

    await Promise.all(
      Array.from({ length: 10 }, () =>
        modService.giveMoney(
          { accountId: adminId, login: 'chief', adminLevel: 3 },
          playerAccId,
          'bank',
          500,
        ),
      ),
    );

    const char = await db
      .selectFrom('characters')
      .select(['cash', 'bank'])
      .where('id', '=', charId)
      .executeTakeFirstOrThrow();
    expect(char.bank).toBe(10000);

    const overview = await economyRepo.getOverview(24, 50_000);
    expect(overview.anomalies.ledgerMismatches).toEqual([]);
    expect(overview.supply.totalBank).toBe(10000);

    const auditRepo = new AuditRepository(db);
    const audit = await auditRepo.listAudit({ action: 'givemoney', limit: 20, offset: 0 });
    expect(audit.total).toBe(10);
  });

  it('detects ledger mismatch when character balance is tampered without ledger row', async () => {
    const { charId } = await seedPlayers();
    await db.updateTable('characters').set({ cash: 99999 }).where('id', '=', charId).execute();

    const economyRepo = new EconomyRepository(db);
    const overview = await economyRepo.getOverview(24, 1000);
    expect(overview.anomalies.ledgerMismatches).toEqual([
      {
        characterId: charId,
        fullName: 'Carlos Reyes',
        kind: 'cash',
        balance: 99999,
        ledger: 1000,
      },
    ]);
  });

  it('writes ban/jail/unjail + audit and delivers valid RabbitMQ commands to game.inbox', async () => {
    const { adminId, playerAccId } = await seedPlayers();
    const modService = new ModerationService(
      new ModerationRepository(db),
      true,
      new DbSecurityLog(db),
    );
    const principal = { accountId: adminId, login: 'chief', adminLevel: 3 };

    const jailRes = await modService.jail(principal, playerAccId, 20, 'VDM');
    expect(jailRes.queuedToGame).toBe(true);

    const banRes = await modService.ban(principal, playerAccId, 48, 'Exploiting');
    expect(banRes.queuedToGame).toBe(true);

    const unjailRes = await modService.unjail(principal, playerAccId);
    expect(unjailRes.queuedToGame).toBe(true);

    expect(await new OutboxRelay(db, publisher).drain()).toBe(3);

    const conn = await amqp.connect(amqpUrl);
    const ch = await conn.createChannel();
    const received: string[] = [];
    for (let i = 0; i < 3; i++) {
      const msg = await ch.get(QUEUES.toGame, { noAck: true });
      if (!msg) throw new Error(`Missing message ${i}`);
      const parsed = adminGameCommandSchema.parse(JSON.parse(msg.content.toString('utf8')));
      received.push(parsed.type);
    }
    await ch.close();
    await conn.close();

    expect(received).toEqual(['admin.jail', 'admin.ban', 'admin.unjail']);
  });
});
