import { sql, type Kysely } from 'kysely';
import type { Database } from '../../db/schema.js';
import type { PlayerDossier, PlayersStore, PlayerSummary } from './players.types.js';

export class PlayersRepository implements PlayersStore {
  constructor(private readonly db: Kysely<Database>) {}

  async search(
    query: string,
    limit: number,
    offset: number,
  ): Promise<{ items: PlayerSummary[]; total: number }> {
    const q = query.trim();
    const numericId = /^\d+$/.test(q) ? Number(q) : null;

    let base = this.db
      .selectFrom('accounts as a')
      .leftJoin('characters as c', 'c.account_id', 'a.id');

    if (q.length > 0) {
      const pattern = `%${escapeLike(q)}%`;
      base = base.where((eb) => {
        const ors = [
          eb('a.login', 'like', pattern),
          eb('a.discord_tag', 'like', pattern),
          eb('c.first_name', 'like', pattern),
          eb('c.last_name', 'like', pattern),
          eb(sql<string>`CONCAT(c.first_name, ' ', c.last_name)`, 'like', pattern),
        ];
        if (numericId !== null) {
          ors.push(eb('a.id', '=', numericId), eb('c.id', '=', numericId));
        }
        return eb.or(ors);
      });
    }

    const countRow = await base
      .select((eb) => eb.fn.count<string>('a.id').as('total'))
      .executeTakeFirstOrThrow();

    const rows = await base
      .select([
        'a.id as accountId',
        'a.login',
        'a.admin_level as adminLevel',
        'a.discord_tag as discordTag',
        'a.created_at as createdAt',
        'a.last_login_at as lastLoginAt',
        'c.id as characterId',
        'c.first_name as firstName',
        'c.last_name as lastName',
        'c.cash',
        'c.bank',
        'c.health',
      ])
      .orderBy('a.id', 'desc')
      .limit(limit)
      .offset(offset)
      .execute();

    const accountIds = rows.map((r) => r.accountId);
    const characterIds = rows.map((r) => r.characterId).filter((id): id is number => id !== null);

    const activeBans =
      accountIds.length > 0
        ? await this.db
            .selectFrom('bans')
            .select(['id', 'account_id', 'reason', 'expires_at'])
            .where('account_id', 'in', accountIds)
            .where((eb) => eb.or([eb('expires_at', 'is', null), eb('expires_at', '>', new Date())]))
            .orderBy('id', 'desc')
            .execute()
        : [];

    const activeJails =
      characterIds.length > 0
        ? await this.db
            .selectFrom('jail_sentences')
            .select(['id', 'character_id', 'reason', 'remaining_seconds'])
            .where('character_id', 'in', characterIds)
            .where('released_at', 'is', null)
            .orderBy('id', 'desc')
            .execute()
        : [];

    const banByAcc = new Map<number, { id: number; reason: string; expiresAt: Date | null }>();
    for (const b of activeBans) {
      if (!banByAcc.has(b.account_id)) {
        banByAcc.set(b.account_id, { id: b.id, reason: b.reason, expiresAt: b.expires_at });
      }
    }

    const jailByChar = new Map<number, { id: number; reason: string; remainingSeconds: number }>();
    for (const j of activeJails) {
      if (!jailByChar.has(j.character_id)) {
        jailByChar.set(j.character_id, {
          id: j.id,
          reason: j.reason,
          remainingSeconds: j.remaining_seconds,
        });
      }
    }

    const items: PlayerSummary[] = rows.map((r) => ({
      accountId: r.accountId,
      login: r.login,
      adminLevel: r.adminLevel,
      discordTag: r.discordTag,
      createdAt: r.createdAt,
      lastLoginAt: r.lastLoginAt,
      character:
        r.characterId !== null
          ? {
              id: r.characterId,
              firstName: r.firstName!,
              lastName: r.lastName!,
              cash: r.cash!,
              bank: r.bank!,
              health: r.health!,
            }
          : null,
      activeBan: banByAcc.get(r.accountId) ?? null,
      activeJail: r.characterId !== null ? (jailByChar.get(r.characterId) ?? null) : null,
    }));

    return { items, total: Number(countRow.total) };
  }

  async findDossier(accountId: number): Promise<PlayerDossier | undefined> {
    const account = await this.db
      .selectFrom('accounts')
      .select(['id', 'login', 'admin_level', 'discord_tag', 'created_at', 'last_login_at'])
      .where('id', '=', accountId)
      .executeTakeFirst();
    if (!account) return undefined;

    const char = await this.db
      .selectFrom('characters')
      .select([
        'id',
        'first_name',
        'last_name',
        'gender',
        'cash',
        'bank',
        'health',
        'pos_x',
        'pos_y',
        'pos_z',
        'created_at',
      ])
      .where('account_id', '=', accountId)
      .executeTakeFirst();

    const bans = await this.db
      .selectFrom('bans as b')
      .leftJoin('accounts as adm', 'adm.id', 'b.admin_account_id')
      .select(['b.id', 'b.reason', 'adm.login as adminLogin', 'b.created_at', 'b.expires_at'])
      .where('b.account_id', '=', accountId)
      .orderBy('b.id', 'desc')
      .limit(20)
      .execute();

    const inventory = char
      ? await this.db
          .selectFrom('inventory_items')
          .select(['slot', 'item_key', 'quantity'])
          .where('character_id', '=', char.id)
          .orderBy('slot', 'asc')
          .execute()
      : [];

    const transactions = char
      ? await this.db
          .selectFrom('money_transactions')
          .select([
            'id',
            'kind',
            'amount',
            'balance_after',
            'reason',
            'counterparty_character_id',
            'created_at',
          ])
          .where('character_id', '=', char.id)
          .orderBy('id', 'desc')
          .limit(50)
          .execute()
      : [];

    const jails = char
      ? await this.db
          .selectFrom('jail_sentences as j')
          .leftJoin('accounts as adm', 'adm.id', 'j.admin_account_id')
          .select([
            'j.id',
            'j.reason',
            'j.minutes',
            'j.remaining_seconds',
            'adm.login as adminLogin',
            'j.created_at',
            'j.released_at',
          ])
          .where('j.character_id', '=', char.id)
          .orderBy('j.id', 'desc')
          .limit(20)
          .execute()
      : [];

    const alerts = char
      ? await this.db
          .selectFrom('anticheat_alerts')
          .select(['id', 'type', 'details', 'created_at'])
          .where('character_id', '=', char.id)
          .orderBy('id', 'desc')
          .limit(20)
          .execute()
      : [];

    const now = Date.now();
    const activeBanRow = bans.find((b) => b.expires_at === null || b.expires_at.getTime() > now);
    const activeJailRow = jails.find((j) => j.released_at === null);

    return {
      accountId: account.id,
      login: account.login,
      adminLevel: account.admin_level,
      discordTag: account.discord_tag,
      createdAt: account.created_at,
      lastLoginAt: account.last_login_at,
      character: char
        ? {
            id: char.id,
            firstName: char.first_name,
            lastName: char.last_name,
            gender: char.gender,
            cash: char.cash,
            bank: char.bank,
            health: char.health,
            posX: char.pos_x,
            posY: char.pos_y,
            posZ: char.pos_z,
            createdAt: char.created_at,
          }
        : null,
      activeBan: activeBanRow
        ? { id: activeBanRow.id, reason: activeBanRow.reason, expiresAt: activeBanRow.expires_at }
        : null,
      activeJail: activeJailRow
        ? {
            id: activeJailRow.id,
            reason: activeJailRow.reason,
            remainingSeconds: activeJailRow.remaining_seconds,
          }
        : null,
      inventory: inventory.map((i) => ({
        slot: i.slot,
        itemKey: i.item_key,
        quantity: i.quantity,
      })),
      transactions: transactions.map((t) => ({
        id: t.id,
        kind: t.kind,
        amount: t.amount,
        balanceAfter: t.balance_after,
        reason: t.reason,
        counterpartyCharacterId: t.counterparty_character_id,
        createdAt: t.created_at,
      })),
      bans: bans.map((b) => ({
        id: b.id,
        reason: b.reason,
        adminLogin: b.adminLogin,
        createdAt: b.created_at,
        expiresAt: b.expires_at,
      })),
      jails: jails.map((j) => ({
        id: j.id,
        reason: j.reason,
        minutes: j.minutes,
        remainingSeconds: j.remaining_seconds,
        adminLogin: j.adminLogin,
        createdAt: j.created_at,
        releasedAt: j.released_at,
      })),
      alerts: alerts.map((a) => ({
        id: a.id,
        type: a.type,
        details: a.details,
        createdAt: a.created_at,
      })),
    };
  }
}

function escapeLike(value: string): string {
  return value.replace(/[%_\\]/g, (ch) => `\\${ch}`);
}
