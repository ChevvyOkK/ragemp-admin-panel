import type { Kysely } from 'kysely';
import type { GameCommandPublisher } from '../../core/rabbitmq.js';
import type { Database } from '../../db/schema.js';
import { claimDueRows, markFailed, markPublished } from './outbox.repository.js';

export interface OutboxRelayOptions {
  batchSize?: number;
  pollMs?: number;
  /** Delay before the next attempt for a row that has already failed `attempts` times. */
  backoffMs?: (attempts: number) => number;
  onError?: (err: unknown) => void;
}

export const exponentialBackoff = (attempts: number): number =>
  Math.min(60_000, 500 * 2 ** Math.min(attempts, 10));

/**
 * Moves rows from admin_outbox to game.inbox. Delivery is at-least-once: a crash between the broker
 * confirm and the commit re-sends the row, with the same envelope id, which the consumer can dedupe.
 */
export class OutboxRelay {
  private timer?: NodeJS.Timeout;
  private inFlight?: Promise<unknown>;
  private readonly batchSize: number;
  private readonly pollMs: number;
  private readonly backoffMs: (attempts: number) => number;
  private readonly onError: (err: unknown) => void;

  constructor(
    private readonly db: Kysely<Database>,
    private readonly publisher: GameCommandPublisher,
    options: OutboxRelayOptions = {},
  ) {
    this.batchSize = options.batchSize ?? 50;
    this.pollMs = options.pollMs ?? 1000;
    this.backoffMs = options.backoffMs ?? exponentialBackoff;
    this.onError = options.onError ?? (() => undefined);
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      if (this.inFlight) return;
      this.inFlight = this.runOnce()
        .catch(this.onError)
        .finally(() => {
          this.inFlight = undefined;
        });
    }, this.pollMs);
    this.timer.unref();
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    await this.inFlight;
  }

  /** One pass: lock a batch of due rows, publish them in id order, stop at the first failure. */
  async runOnce(): Promise<{ published: number; failed: number }> {
    // READ COMMITTED: no gap locks, so request handlers inserting new outbox rows never wait on a pass.
    return this.db
      .transaction()
      .setIsolationLevel('read committed')
      .execute(async (trx) => {
        const rows = await claimDueRows(trx, this.batchSize);
        let published = 0;
        for (const row of rows) {
          try {
            await this.publisher.send(row.command);
          } catch (err) {
            const attempts = await currentAttempts(trx, row.id);
            await markFailed(
              trx,
              row.id,
              err instanceof Error ? err.message : String(err),
              this.backoffMs(attempts),
            );
            // The broker is most likely down for everything behind this row too; keep the order.
            return { published, failed: 1 };
          }
          await markPublished(trx, row.id);
          published++;
        }
        return { published, failed: 0 };
      });
  }

  /** Runs passes until nothing is due; for tests and graceful shutdown. */
  async drain(maxPasses = 100): Promise<number> {
    let total = 0;
    for (let i = 0; i < maxPasses; i++) {
      const { published, failed } = await this.runOnce();
      total += published;
      if (published === 0 || failed > 0) break;
    }
    return total;
  }
}

async function currentAttempts(
  trx: Parameters<typeof markPublished>[0],
  id: number,
): Promise<number> {
  const row = await trx
    .selectFrom('admin_outbox')
    .select('attempts')
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
  return row.attempts;
}
