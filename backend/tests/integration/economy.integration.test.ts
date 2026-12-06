import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { Migrator, sql, type Kysely } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { parseConfig } from '../../src/core/config.js';
import { createDb, migrationProvider } from '../../src/db/database.js';
import type { Database } from '../../src/db/schema.js';
import { EconomyRepository } from '../../src/modules/economy/economy.repository.js';

const config = parseConfig(process.env);
let db: Kysely<Database>;

interface Seeded {
  id: number;
  name: string;
  cash: number;
  bank: number;
  ledgerCash: number;
  ledgerBank: number;
}

// Small deterministic generator so a failure is reproducible.
function lcg(seed: number): () => number {
  let x = seed;
  return () => {
    x = (x * 1664525 + 1013904223) % 4294967296;
    return x / 4294967296;
  };
}

async function seedCharacter(
  n: number,
  txs: Array<{ kind: 'cash' | 'bank'; amount: number }>,
  tamper: { cash?: number; bank?: number } = {},
): Promise<Seeded> {
  const hash = await bcrypt.hash('x', 4);
  const acc = await db
    .insertInto('accounts')
    .values({ login: `eco${n}`, password_hash: hash, admin_level: 0 })
    .executeTakeFirstOrThrow();
  const ledgerCash = txs.filter((t) => t.kind === 'cash').reduce((a, t) => a + t.amount, 0);
  const ledgerBank = txs.filter((t) => t.kind === 'bank').reduce((a, t) => a + t.amount, 0);
  const cash = tamper.cash ?? ledgerCash;
  const bank = tamper.bank ?? ledgerBank;
  const ch = await db
    .insertInto('characters')
    .values({
      account_id: Number(acc.insertId),
      first_name: `Eco${n}`,
      last_name: 'Test',
      gender: 'male',
      father: 1,
      mother: 1,
      similarity: 1,
      skin_tone: 1,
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
  const id = Number(ch.insertId);
  if (txs.length) {
    await db
      .insertInto('money_transactions')
      .values(
        txs.map((t) => ({
          character_id: id,
          kind: t.kind,
          amount: t.amount,
          balance_after: 0,
          reason: 'job_courier',
          counterparty_character_id: null,
        })),
      )
      .execute();
  }
  return { id, name: `Eco${n} Test`, cash, bank, ledgerCash, ledgerBank };
}

describe('economy reconciliation on MariaDB', () => {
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
  });

  beforeEach(async () => {
    for (const table of [
      'admin_outbox',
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
  });

  afterAll(async () => {
    await db?.destroy();
  });

  it('has the covering indexes the reconciliation and window reports rely on', async () => {
    const { rows } = await sql<{ index_name: string; column_name: string; seq: number }>`
      SELECT index_name, column_name, seq_in_index AS seq
      FROM information_schema.statistics
      WHERE table_schema = DATABASE() AND table_name = 'money_transactions'
        AND index_name IN ('money_tx_ledger_idx', 'money_tx_window_idx')
      ORDER BY index_name, seq_in_index
    `.execute(db);
    const byIndex = (name: string) =>
      rows.filter((r) => r.index_name === name).map((r) => r.column_name);
    expect(byIndex('money_tx_ledger_idx')).toEqual(['character_id', 'kind', 'amount']);
    expect(byIndex('money_tx_window_idx')).toEqual(['created_at', 'reason', 'amount']);
  });

  it('reports exactly the characters whose balance differs from the ledger', async () => {
    const rand = lcg(42);
    const seeded: Seeded[] = [];
    for (let n = 0; n < 30; n++) {
      const txs = Array.from({ length: Math.floor(rand() * 7) }, () => ({
        kind: (rand() < 0.5 ? 'cash' : 'bank') as 'cash' | 'bank',
        amount: Math.floor(rand() * 5000) + 1,
      }));
      // Every third character is tampered on one or both balances; characters without ledger rows have 0.
      const tamper =
        n % 3 === 0
          ? {
              cash: Math.floor(rand() * 9000),
              ...(n % 2 === 0 ? { bank: Math.floor(rand() * 9000) } : {}),
            }
          : {};
      seeded.push(await seedCharacter(n, txs, tamper));
    }

    const expected = seeded.flatMap((c) => [
      ...(c.cash !== c.ledgerCash
        ? [
            {
              characterId: c.id,
              fullName: c.name,
              kind: 'cash',
              balance: c.cash,
              ledger: c.ledgerCash,
            },
          ]
        : []),
      ...(c.bank !== c.ledgerBank
        ? [
            {
              characterId: c.id,
              fullName: c.name,
              kind: 'bank',
              balance: c.bank,
              ledger: c.ledgerBank,
            },
          ]
        : []),
    ]);
    expect(expected.length).toBeGreaterThan(0);

    const overview = await new EconomyRepository(db).getOverview(24, 1_000_000);
    expect(overview.anomalies.ledgerMismatches).toEqual(expected);
  });

  it('serves the cached reconciliation until the ttl passes, then sees the new state', async () => {
    const c = await seedCharacter(1, [{ kind: 'cash', amount: 100 }]);
    let clock = 1_000_000;
    const repo = new EconomyRepository(db, 60_000, () => clock);

    expect((await repo.getOverview(24, 1_000_000)).anomalies.ledgerMismatches).toEqual([]);
    await db.updateTable('characters').set({ cash: 999 }).where('id', '=', c.id).execute();

    clock += 59_000;
    expect((await repo.getOverview(24, 1_000_000)).anomalies.ledgerMismatches).toEqual([]);
    clock += 2_000;
    expect((await repo.getOverview(24, 1_000_000)).anomalies.ledgerMismatches).toEqual([
      { characterId: c.id, fullName: c.name, kind: 'cash', balance: 999, ledger: 100 },
    ]);
  });
});
