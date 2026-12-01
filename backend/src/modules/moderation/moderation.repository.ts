import { sql, type Kysely, type Transaction } from 'kysely';
import type { Database } from '../../db/schema.js';
import type {
  AuditInput,
  ModerationStore,
  ModerationTarget,
  MoneyKind,
} from './moderation.types.js';

export class ModerationRepository implements ModerationStore {
  constructor(private readonly db: Kysely<Database>) {}

  async findTarget(accountId: number): Promise<ModerationTarget | undefined> {
    const row = await this.db
      .selectFrom('accounts as a')
      .leftJoin('characters as c', 'c.account_id', 'a.id')
      .select([
        'a.id as accountId',
        'a.login',
        'a.admin_level as adminLevel',
        'c.id as characterId',
        'c.first_name as firstName',
        'c.last_name as lastName',
        'c.cash',
        'c.bank',
      ])
      .where('a.id', '=', accountId)
      .executeTakeFirst();

    if (!row) return undefined;
    return {
      accountId: row.accountId,
      login: row.login,
      adminLevel: row.adminLevel,
      character:
        row.characterId !== null
          ? {
              id: row.characterId,
              fullName: `${row.firstName} ${row.lastName}`,
              cash: row.cash!,
              bank: row.bank!,
            }
          : null,
    };
  }

  async recordAudit(entry: AuditInput): Promise<void> {
    await insertAudit(this.db, entry);
  }

  async ban(
    entry: AuditInput,
    accountId: number,
    reason: string,
    expiresAt: Date | null,
  ): Promise<number> {
    return this.db.transaction().execute(async (trx) => {
      const result = await trx
        .insertInto('bans')
        .values({
          account_id: accountId,
          admin_account_id: entry.adminAccountId,
          reason,
          expires_at: expiresAt,
        })
        .executeTakeFirstOrThrow();
      await insertAudit(trx, entry);
      return Number(result.insertId);
    });
  }

  async jail(
    entry: AuditInput,
    characterId: number,
    minutes: number,
    reason: string,
  ): Promise<{ id: number; remainingSeconds: number }> {
    return this.db.transaction().execute(async (trx) => {
      await lockCharacter(trx, characterId);
      await releaseActiveSentence(trx, characterId);

      const remainingSeconds = minutes * 60;
      const result = await trx
        .insertInto('jail_sentences')
        .values({
          character_id: characterId,
          admin_account_id: entry.adminAccountId,
          reason,
          minutes,
          remaining_seconds: remainingSeconds,
        })
        .executeTakeFirstOrThrow();
      await insertAudit(trx, entry);
      return { id: Number(result.insertId), remainingSeconds };
    });
  }

  async unjail(entry: AuditInput, characterId: number): Promise<boolean> {
    return this.db.transaction().execute(async (trx) => {
      await lockCharacter(trx, characterId);
      const released = await releaseActiveSentence(trx, characterId);
      if (released) await insertAudit(trx, entry);
      return released;
    });
  }

  // Matches ragemp-rp-server money ledger invariant: row lock + balance update + ledger + audit in one tx.
  async giveMoney(
    entry: AuditInput,
    characterId: number,
    kind: MoneyKind,
    amount: number,
  ): Promise<{ cash: number; bank: number }> {
    return this.db.transaction().execute(async (trx) => {
      const locked = await trx
        .selectFrom('characters')
        .select(['id', 'cash', 'bank'])
        .where('id', '=', characterId)
        .forUpdate()
        .executeTakeFirstOrThrow();

      const nextCash = kind === 'cash' ? locked.cash + amount : locked.cash;
      const nextBank = kind === 'bank' ? locked.bank + amount : locked.bank;
      const balanceAfter = kind === 'cash' ? nextCash : nextBank;

      await trx
        .updateTable('characters')
        .set(kind === 'cash' ? { cash: nextCash } : { bank: nextBank })
        .where('id', '=', characterId)
        .execute();

      await trx
        .insertInto('money_transactions')
        .values({
          character_id: characterId,
          kind,
          amount,
          balance_after: balanceAfter,
          reason: 'admin_give',
          counterparty_character_id: null,
        })
        .execute();

      await insertAudit(trx, entry);
      return { cash: nextCash, bank: nextBank };
    });
  }
}

async function lockCharacter(trx: Transaction<Database>, characterId: number): Promise<void> {
  await sql`SELECT id FROM characters WHERE id = ${characterId} FOR UPDATE`.execute(trx);
}

async function releaseActiveSentence(
  trx: Transaction<Database>,
  characterId: number,
): Promise<boolean> {
  const result = await trx
    .updateTable('jail_sentences')
    .set({ remaining_seconds: 0, released_at: new Date() })
    .where('character_id', '=', characterId)
    .where('released_at', 'is', null)
    .executeTakeFirstOrThrow();
  return result.numUpdatedRows > 0n;
}

async function insertAudit(db: Kysely<Database> | Transaction<Database>, entry: AuditInput) {
  await db
    .insertInto('admin_audit')
    .values({
      admin_account_id: entry.adminAccountId,
      action: entry.action,
      target_account_id: entry.targetAccountId,
      details: JSON.stringify(entry.details),
    })
    .execute();
}
