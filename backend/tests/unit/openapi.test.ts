import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../src/app.module.js';
import { parseConfig } from '../../src/core/config.js';
import { noopPublisher } from '../../src/core/rabbitmq.js';
import { createDb } from '../../src/db/database.js';
import { buildOpenApiDocument } from '../../src/openapi/document.js';

type Doc = ReturnType<typeof buildOpenApiDocument>;

describe('OpenAPI document', () => {
  let doc: Doc;
  let close: () => Promise<void>;

  beforeAll(async () => {
    const db = createDb({ host: '127.0.0.1', port: 3306, database: 'x', user: 'x', password: 'x' });
    const ref = await Test.createTestingModule({
      imports: [
        AppModule.register({
          config: parseConfig({ JWT_SECRET: 'openapi-test-secret-at-least-32-chars' }),
          db,
          publisher: noopPublisher,
          manageLifecycle: false,
        }),
      ],
    }).compile();
    const app = ref.createNestApplication({ logger: false });
    await app.init();
    doc = buildOpenApiDocument(app);
    close = async () => {
      await app.close();
      await db.destroy();
    };
  });

  afterAll(async () => {
    await close();
  });

  it('documents every route of the API', () => {
    expect(Object.keys(doc.paths).sort()).toEqual(
      [
        '/api/alerts',
        '/api/audit',
        '/api/audit/security',
        '/api/auth/login',
        '/api/auth/logout',
        '/api/auth/me',
        '/api/economy/overview',
        '/api/health',
        '/api/players',
        '/api/players/{accountId}',
        '/api/players/{accountId}/ban',
        '/api/players/{accountId}/givemoney',
        '/api/players/{accountId}/jail',
        '/api/players/{accountId}/kick',
        '/api/players/{accountId}/unjail',
      ].sort(),
    );
  });

  it('derives request bodies from the zod validation schemas', () => {
    const ban = doc.paths['/api/players/{accountId}/ban']?.post;
    const body = (ban?.requestBody as { content: Record<string, { schema: object }> }).content[
      'application/json'
    ]?.schema;
    expect(body).toMatchObject({
      required: ['hours', 'reason'],
      properties: { hours: { minimum: 0 }, reason: { maxLength: 200 } },
    });
  });

  it('requires authentication on everything except health and login/logout', () => {
    const open = new Set(['/api/health', '/api/auth/login', '/api/auth/logout']);
    for (const [path, item] of Object.entries(doc.paths)) {
      for (const op of Object.values(item)) {
        if (typeof op !== 'object' || op === null || !('responses' in op)) continue;
        const secured = Array.isArray(op.security) && op.security.length > 0;
        expect(secured, path).toBe(!open.has(path));
      }
    }
  });
});
