import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { parseConfig } from '../core/config.js';
import { createDb } from './database.js';

/** Seeds one searchable player for the real-backend Playwright scenario. Never run against production. */
async function main() {
  const config = parseConfig(process.env);
  if (config.NODE_ENV === 'production') throw new Error('seed:e2e refuses to run in production');

  const db = createDb({
    host: config.DB_HOST,
    port: config.DB_PORT,
    database: config.DB_NAME,
    user: config.DB_USER,
    password: config.DB_PASSWORD,
  });

  const account = await db
    .insertInto('accounts')
    .values({
      login: 'e2e_victim',
      password_hash: await bcrypt.hash('not-used-by-the-test', 4),
      admin_level: 0,
      discord_tag: 'e2e#0001',
    })
    .executeTakeFirstOrThrow();

  const character = await db
    .insertInto('characters')
    .values({
      account_id: Number(account.insertId),
      first_name: 'Zed',
      last_name: 'Ketchum',
      gender: 'male',
      father: 1,
      mother: 2,
      similarity: 50,
      skin_tone: 50,
      hair: 1,
      hair_color: 1,
      eye_color: 1,
      pos_x: 0,
      pos_y: 0,
      pos_z: 0,
      heading: 0,
      health: 100,
      cash: 1500,
      bank: 9000,
    })
    .executeTakeFirstOrThrow();

  await db
    .insertInto('money_transactions')
    .values(
      [
        ['cash', 1500],
        ['bank', 9000],
      ].map(([kind, amount]) => ({
        character_id: Number(character.insertId),
        kind: kind as 'cash' | 'bank',
        amount: amount as number,
        balance_after: amount as number,
        reason: 'character_start',
        counterparty_character_id: null,
      })),
    )
    .execute();

  console.log('Seeded player e2e_victim (Zed Ketchum)');
  await db.destroy();
}

main();
