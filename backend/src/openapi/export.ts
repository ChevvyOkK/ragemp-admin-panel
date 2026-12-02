import 'reflect-metadata';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Test } from '@nestjs/testing';
import { AppModule } from '../app.module.js';
import { parseConfig } from '../core/config.js';
import { noopPublisher } from '../core/rabbitmq.js';
import { createDb } from '../db/database.js';
import { buildOpenApiDocument } from './document.js';

// The pool is lazy: nothing connects, so the document can be generated without MariaDB or RabbitMQ.
async function main() {
  const config = parseConfig({ JWT_SECRET: 'openapi-export-secret-at-least-32-chars' });
  const db = createDb({
    host: '127.0.0.1',
    port: 3306,
    database: 'unused',
    user: 'unused',
    password: 'unused',
  });
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.register({ config, db, publisher: noopPublisher, manageLifecycle: false })],
  }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  await app.init();

  const target = resolve(dirname(fileURLToPath(import.meta.url)), '../../../docs/openapi.json');
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, JSON.stringify(buildOpenApiDocument(app), null, 2) + '\n');
  console.log('Wrote ' + target);

  await app.close();
  await db.destroy();
}

main();
