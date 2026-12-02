import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import { ADMIN_COOKIE_NAME } from '../modules/auth/auth.guard.js';

export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const options = new DocumentBuilder()
    .setTitle('RAGE MP Admin Panel API')
    .setDescription(
      'Admin API over the ragemp-rp-server database. Authenticate with POST /api/auth/login: ' +
        'the JWT is set in an httpOnly cookie (a Bearer header is also accepted). ' +
        'RBAC levels: 1 = view/kick/jail/unjail, 2 = ban, 3 = givemoney.',
    )
    .setVersion('0.1.0')
    .addCookieAuth(
      ADMIN_COOKIE_NAME,
      { type: 'apiKey', in: 'cookie', name: ADMIN_COOKIE_NAME },
      'cookie',
    )
    .addBearerAuth(undefined, 'bearer')
    .build();
  return SwaggerModule.createDocument(app, options);
}

/** Serves Swagger UI at /docs and the raw document at /docs/openapi.json. */
export function setupDocs(app: INestApplication): void {
  SwaggerModule.setup('docs', app, buildOpenApiDocument(app), {
    jsonDocumentUrl: 'docs/openapi.json',
  });
}
