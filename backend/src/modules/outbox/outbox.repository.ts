import { sql, type Kysely, type Transaction } from 'kysely';
import type { AdminGameCommand } from '../../contract/game-commands.js';
import type { Database } from '../../db/schema.js';

/** Stores a game command in the caller's transaction, next to the state change it belongs to. */
export async function enqueueCommand(
  trx: Kysely<Database> | Transaction<Database>,
  command: AdminGameCommand,
): Promise<void> {
  await trx
    .insertInto('admin_outbox')
    .values({ message_id: command.id, type: command.type, body: JSON.stringify(command) })
    .execute();
}

export interface OutboxRow {
  id: number;
  messageId: string;
  command: AdminGameCommand;
}

export async function claimDueRows(
  trx: Transaction<Database>,
  limit: number,
): Promise<OutboxRow[]> {
  // SKIP LOCKED: a second relay (another process or a retry overlapping the first) takes other rows
  // instead of waiting for, or re-publishing, the rows this transaction holds.
  const rows = await trx
    .selectFrom('admin_outbox')
    .select(['id', 'message_id', 'body'])
    .where('published_at', 'is', null)
    .where('next_attempt_at', '<=', sql<Date>`NOW(6)`)
    .orderBy('id')
    .limit(limit)
    .forUpdate()
    .skipLocked()
    .execute();
  return rows.map((r) => ({
    id: r.id,
    messageId: r.message_id,
    // MariaDB stores JSON as LONGTEXT, so the driver returns a string; MySQL returns an object.
    command: (typeof r.body === 'string' ? JSON.parse(r.body) : r.body) as AdminGameCommand,
  }));
}

export async function markPublished(trx: Transaction<Database>, id: number): Promise<void> {
  await trx
    .updateTable('admin_outbox')
    .set({ published_at: sql<Date>`NOW(6)`, last_error: null })
    .where('id', '=', id)
    .execute();
}

export async function markFailed(
  trx: Transaction<Database>,
  id: number,
  error: string,
  backoffMs: number,
): Promise<void> {
  await trx
    .updateTable('admin_outbox')
    .set({
      attempts: sql<number>`attempts + 1`,
      last_error: error.slice(0, 255),
      next_attempt_at: sql<Date>`DATE_ADD(NOW(6), INTERVAL ${sql.lit(Math.max(0, Math.trunc(backoffMs * 1000)))} MICROSECOND)`,
    })
    .where('id', '=', id)
    .execute();
}
