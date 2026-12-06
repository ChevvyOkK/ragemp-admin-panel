import type { Kysely } from 'kysely';
import type { Database } from '../../db/schema.js';
import type {
  AnticheatAlertRecord,
  AuditRecord,
  AuditStore,
  SecurityEventRecord,
} from './audit.types.js';

export class AuditRepository implements AuditStore {
  constructor(private readonly db: Kysely<Database>) {}

  async listAudit(filter: {
    action?: string;
    adminAccountId?: number;
    targetAccountId?: number;
    limit: number;
    offset: number;
  }): Promise<{ items: AuditRecord[]; total: number }> {
    let base = this.db
      .selectFrom('admin_audit as aa')
      .innerJoin('accounts as adm', 'adm.id', 'aa.admin_account_id')
      .leftJoin('accounts as tgt', 'tgt.id', 'aa.target_account_id');

    if (filter.action) base = base.where('aa.action', '=', filter.action);
    if (filter.adminAccountId) base = base.where('aa.admin_account_id', '=', filter.adminAccountId);
    if (filter.targetAccountId) {
      base = base.where('aa.target_account_id', '=', filter.targetAccountId);
    }

    const countRow = await base
      .select((eb) => eb.fn.count<string>('aa.id').as('total'))
      .executeTakeFirstOrThrow();

    const rows = await base
      .select([
        'aa.id',
        'aa.admin_account_id as adminAccountId',
        'adm.login as adminLogin',
        'aa.action',
        'aa.target_account_id as targetAccountId',
        'tgt.login as targetLogin',
        'aa.details',
        'aa.created_at as createdAt',
      ])
      .orderBy('aa.id', 'desc')
      .limit(filter.limit)
      .offset(filter.offset)
      .execute();

    return { items: rows, total: Number(countRow.total) };
  }

  async listSecurityEvents(filter: {
    kind?: string;
    limit: number;
    offset: number;
  }): Promise<{ items: SecurityEventRecord[]; total: number }> {
    let base = this.db.selectFrom('admin_security_events');
    if (filter.kind) base = base.where('kind', '=', filter.kind);

    const countRow = await base
      .select((eb) => eb.fn.count<string>('id').as('total'))
      .executeTakeFirstOrThrow();
    const rows = await base
      .select([
        'id',
        'kind',
        'admin_account_id as adminAccountId',
        'login',
        'ip',
        'action',
        'target_account_id as targetAccountId',
        'details',
        'created_at as createdAt',
      ])
      .orderBy('id', 'desc')
      .limit(filter.limit)
      .offset(filter.offset)
      .execute();
    return { items: rows, total: Number(countRow.total) };
  }

  async listAlerts(filter: {
    type?: string;
    limit: number;
    offset: number;
  }): Promise<{ items: AnticheatAlertRecord[]; total: number }> {
    let base = this.db.selectFrom('anticheat_alerts');
    if (filter.type) base = base.where('type', '=', filter.type);

    const countRow = await base
      .select((eb) => eb.fn.count<string>('id').as('total'))
      .executeTakeFirstOrThrow();

    const rows = await base
      .select([
        'id',
        'character_id as characterId',
        'player_name as playerName',
        'type',
        'details',
        'created_at as createdAt',
      ])
      .orderBy('id', 'desc')
      .limit(filter.limit)
      .offset(filter.offset)
      .execute();

    return { items: rows, total: Number(countRow.total) };
  }
}
