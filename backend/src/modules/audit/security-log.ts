import type { Kysely } from 'kysely';
import type { Database } from '../../db/schema.js';

export type SecurityEventKind = 'login_failed' | 'login_denied' | 'action_denied';

export interface SecurityEvent {
  kind: SecurityEventKind;
  adminAccountId?: number;
  /** The login name that was typed; never the password. */
  login?: string;
  ip?: string;
  action?: string;
  targetAccountId?: number;
  details?: Record<string, unknown>;
}

export interface SecurityLog {
  /** Never throws: failing to write the log must not change the response to the client. */
  record(event: SecurityEvent): Promise<void>;
}

export const noopSecurityLog: SecurityLog = { record: async () => undefined };

export class DbSecurityLog implements SecurityLog {
  constructor(
    private readonly db: Kysely<Database>,
    private readonly onError: (err: unknown) => void = () => undefined,
  ) {}

  async record(event: SecurityEvent): Promise<void> {
    try {
      await this.db
        .insertInto('admin_security_events')
        .values({
          kind: event.kind,
          admin_account_id: event.adminAccountId ?? null,
          // The login field is user input: cap it so one request cannot store an arbitrary blob.
          login: event.login?.slice(0, 64) ?? null,
          ip: event.ip?.slice(0, 45) ?? null,
          action: event.action?.slice(0, 64) ?? null,
          target_account_id: event.targetAccountId ?? null,
          details: JSON.stringify(event.details ?? {}),
        })
        .execute();
    } catch (err) {
      this.onError(err);
    }
  }
}
