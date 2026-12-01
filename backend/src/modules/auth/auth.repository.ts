import type { Kysely } from 'kysely';
import type { Database } from '../../db/schema.js';
import type { AuthAccountRow, AuthStore } from './auth.types.js';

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
