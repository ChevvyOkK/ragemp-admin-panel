import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { parseConfig } from '../core/config.js';
import { resolveSeedCredentials } from './seed-credentials.js';
import { createDb } from './database.js';

async function main() {
  const { login, password, level, generated } = resolveSeedCredentials(process.env);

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

  if (generated) console.log(`Generated password (shown once): ${password}`);
  await db.destroy();
}

main();
