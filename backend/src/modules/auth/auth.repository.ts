import type { Kysely } from 'kysely';
import type { Database } from '../../db/schema.js';
import type { AuthAccountRow, AuthStore, TokenDenylist } from './auth.types.js';

export class AuthRepository implements AuthStore {
  constructor(private readonly db: Kysely<Database>) {}

  findByLogin(login: string): Promise<AuthAccountRow | undefined> {
    return this.db
      .selectFrom('accounts')
      .select(['id', 'login', 'password_hash', 'admin_level'])
      .where('login', '=', login)
      .executeTakeFirst();
  }

  findById(id: number): Promise<Pick<AuthAccountRow, 'id' | 'login' | 'admin_level'> | undefined> {
    return this.db
      .selectFrom('accounts')
      .select(['id', 'login', 'admin_level'])
      .where('id', '=', id)
      .executeTakeFirst();
  }
}

export class DbTokenDenylist implements TokenDenylist {
  constructor(private readonly db: Kysely<Database>) {}

  async revoke(jti: string, accountId: number, expiresAt: Date): Promise<void> {
    await this.db
      .insertInto('revoked_tokens')
      .values({ jti, account_id: accountId, expires_at: expiresAt })
      .onDuplicateKeyUpdate({ expires_at: expiresAt })
      .execute();
    // Expired tokens fail signature verification anyway, so their denylist rows are dead weight.
    await this.db.deleteFrom('revoked_tokens').where('expires_at', '<', new Date()).execute();
  }

  async isRevoked(jti: string): Promise<boolean> {
    const row = await this.db
      .selectFrom('revoked_tokens')
      .select('jti')
      .where('jti', '=', jti)
      .executeTakeFirst();
    return row !== undefined;
  }
}
