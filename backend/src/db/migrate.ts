import 'dotenv/config';
import { Migrator } from 'kysely';
import { parseConfig } from '../core/config.js';
import { createDb, migrationProvider } from './database.js';

async function main() {
  const config = parseConfig(process.env);
  const db = createDb({
    host: config.DB_HOST,
    port: config.DB_PORT,
    database: config.DB_NAME,
    user: config.DB_USER,
    password: config.DB_PASSWORD,
  });

  const migrator = new Migrator({ db, provider: migrationProvider });
  const direction = process.argv[2] === 'down' ? 'down' : 'up';
  const { error, results } =
    direction === 'down' ? await migrator.migrateDown() : await migrator.migrateToLatest();

  for (const r of results ?? []) {
    console.log(`${r.migrationName}: ${r.status}`);
  }
  await db.destroy();
  if (error) {
    console.error(error);
    process.exit(1);
  }
}

main();
