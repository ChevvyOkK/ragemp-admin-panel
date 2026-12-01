import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { parseConfig } from '../core/config.js';
import { createDb } from './database.js';

async function main() {
  const login = process.env.SEED_ADMIN_LOGIN ?? 'admin';
  const password = process.env.SEED_ADMIN_PASSWORD ?? 'Admin12345!';
  const level = Number(process.env.SEED_ADMIN_LEVEL ?? '3');

  const config = parseConfig(process.env);
  const db = createDb({
    host: config.DB_HOST,
    port: config.DB_PORT,
    database: config.DB_NAME,
    user: config.DB_USER,
    password: config.DB_PASSWORD,
  });

  const hash = await bcrypt.hash(password, 10);
  const existing = await db
    .selectFrom('accounts')
    .select(['id'])
    .where('login', '=', login)
    .executeTakeFirst();

  if (existing) {
    await db
      .updateTable('accounts')
      .set({ password_hash: hash, admin_level: level })
      .where('id', '=', existing.id)
      .execute();
    console.log(`Updated admin account "${login}" (level ${level})`);
  } else {
    await db
      .insertInto('accounts')
      .values({ login, password_hash: hash, admin_level: level })
      .execute();
    console.log(`Created admin account "${login}" (level ${level})`);
  }

  await db.destroy();
}

main();
