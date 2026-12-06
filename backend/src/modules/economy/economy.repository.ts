import { sql, type Kysely } from 'kysely';
import { TtlCache } from '../../core/ttl-cache.js';
import type { Database } from '../../db/schema.js';
import type { EconomyOverview, EconomyStore } from './economy.types.js';

type LedgerMismatch = EconomyOverview['anomalies']['ledgerMismatches'][number];

const EXTERNAL_INCOME_REASONS = ['job_courier', 'admin_give', 'transfer_in'];

export class EconomyRepository implements EconomyStore {
  private readonly reconciliation: TtlCache<LedgerMismatch[]>;

  /** reconcileCacheMs = 0 recomputes the reconciliation on every call. */
  constructor(
    private readonly db: Kysely<Database>,
    reconcileCacheMs = 0,
    now: () => number = Date.now,
  ) {
    this.reconciliation = new TtlCache(reconcileCacheMs, now);
  }

  async getOverview(windowHours: number, spikeThreshold: number): Promise<EconomyOverview> {
    const since = new Date(Date.now() - windowHours * 3600 * 1000);

    const supplyRow = await this.db
      .selectFrom('characters')
      .select([
        (eb) => eb.fn.sum<string>('cash').as('totalCash'),
        (eb) => eb.fn.sum<string>('bank').as('totalBank'),
        (eb) => eb.fn.count<string>('id').as('characterCount'),
      ])
      .executeTakeFirstOrThrow();

    const totalCash = Number(supplyRow.totalCash ?? 0);
    const totalBank = Number(supplyRow.totalBank ?? 0);

    const { rows: flowRows } = await sql<{
      reason: string;
      total_inflow: string;
      total_outflow: string;
      tx_count: string;
    }>`
      SELECT reason,
             COALESCE(SUM(CASE WHEN amount > 0 THEN amount ELSE 0 END), 0) AS total_inflow,
             COALESCE(SUM(CASE WHEN amount < 0 THEN ABS(amount) ELSE 0 END), 0) AS total_outflow,
             COUNT(*) AS tx_count
      FROM money_transactions
      WHERE created_at >= ${since}
      GROUP BY reason
      ORDER BY total_inflow DESC, tx_count DESC
    `.execute(this.db);

    const topRows = await this.db
      .selectFrom('money_transactions as mt')
      .innerJoin('characters as c', 'c.id', 'mt.character_id')
      .select([
        'c.id as characterId',
        'c.account_id as accountId',
        'c.first_name as firstName',
        'c.last_name as lastName',
        (eb) => eb.fn.sum<string>('mt.amount').as('income'),
        (eb) => eb.fn.count<string>('mt.id').as('txCount'),
      ])
      .where('mt.created_at', '>=', since)
      .where('mt.amount', '>', 0)
      .where('mt.reason', 'in', EXTERNAL_INCOME_REASONS)
      .groupBy(['c.id', 'c.account_id', 'c.first_name', 'c.last_name'])
      .orderBy((eb) => eb.fn.sum('mt.amount'), 'desc')
      .limit(10)
      .execute();

    const ledgerMismatches = await this.reconciliation.get(() => this.findLedgerMismatches());

    const spikeRows = await this.db
      .selectFrom('money_transactions as mt')
      .innerJoin('characters as c', 'c.id', 'mt.character_id')
      .select([
        'c.id as characterId',
        'c.account_id as accountId',
        'c.first_name as firstName',
        'c.last_name as lastName',
        (eb) => eb.fn.sum<string>('mt.amount').as('income'),
      ])
      .where('mt.created_at', '>=', since)
      .where('mt.amount', '>', 0)
      .where('mt.reason', 'in', EXTERNAL_INCOME_REASONS)
      .groupBy(['c.id', 'c.account_id', 'c.first_name', 'c.last_name'])
      .having((eb) => eb.fn.sum('mt.amount'), '>=', spikeThreshold)
      .orderBy((eb) => eb.fn.sum('mt.amount'), 'desc')
      .limit(20)
      .execute();

    return {
      windowHours,
      supply: {
        totalCash,
        totalBank,
        totalSupply: totalCash + totalBank,
        characterCount: Number(supplyRow.characterCount ?? 0),
      },
      flowsByReason: flowRows.map((r) => ({
        reason: r.reason,
        totalInflow: Number(r.total_inflow),
        totalOutflow: Number(r.total_outflow),
        txCount: Number(r.tx_count),
      })),
      topEarners: topRows.map((r) => ({
        characterId: r.characterId,
        accountId: r.accountId,
        fullName: `${r.firstName} ${r.lastName}`,
        income: Number(r.income),
        txCount: Number(r.txCount),
      })),
      anomalies: {
        ledgerMismatches,
        incomeSpikes: spikeRows.map((r) => ({
          characterId: r.characterId,
          accountId: r.accountId,
          fullName: `${r.firstName} ${r.lastName}`,
          income: Number(r.income),
          threshold: spikeThreshold,
        })),
      },
    };
  }

  // Compares stored balances with the append-only ledger. It has to read every ledger row once, which is
  // why the result is cached (see docs/adr/0001-economy-reconciliation.md).
  private async findLedgerMismatches(): Promise<LedgerMismatch[]> {
    const { rows } = await sql<{
      id: number;
      first_name: string;
      last_name: string;
      cash: number;
      bank: number;
      ledger_cash: string;
      ledger_bank: string;
    }>`
      SELECT c.id, c.first_name, c.last_name, c.cash, c.bank,
             COALESCE(l.ledger_cash, 0) AS ledger_cash,
             COALESCE(l.ledger_bank, 0) AS ledger_bank
      FROM characters c
      LEFT JOIN (
        SELECT character_id,
               SUM(CASE WHEN kind = 'cash' THEN amount ELSE 0 END) AS ledger_cash,
               SUM(CASE WHEN kind = 'bank' THEN amount ELSE 0 END) AS ledger_bank
        FROM money_transactions
        GROUP BY character_id
      ) l ON l.character_id = c.id
      WHERE COALESCE(l.ledger_cash, 0) <> c.cash OR COALESCE(l.ledger_bank, 0) <> c.bank
      ORDER BY c.id
      LIMIT 50
    `.execute(this.db);

    const mismatches: LedgerMismatch[] = [];
    for (const row of rows) {
      const fullName = `${row.first_name} ${row.last_name}`;
      if (Number(row.ledger_cash) !== row.cash) {
        mismatches.push({
          characterId: row.id,
          fullName,
          kind: 'cash',
          balance: row.cash,
          ledger: Number(row.ledger_cash),
        });
      }
      if (Number(row.ledger_bank) !== row.bank) {
        mismatches.push({
          characterId: row.id,
          fullName,
          kind: 'bank',
          balance: row.bank,
          ledger: Number(row.ledger_bank),
        });
      }
    }
    return mismatches;
  }
}
