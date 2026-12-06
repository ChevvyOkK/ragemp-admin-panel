import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import pino from 'pino';
import { AppModule } from './app.module.js';
import { parseConfig } from './core/config.js';
import { applyHttpSettings, applySecurityHeaders } from './http-setup.js';
import { setupDocs } from './openapi/document.js';
import { RabbitGamePublisher } from './core/rabbitmq.js';
import { TOKENS } from './core/tokens.js';
import type { OutboxRelay } from './modules/outbox/outbox.relay.js';

const log = pino({ name: 'ragemp-admin-panel' });

async function bootstrap() {
  const config = parseConfig(process.env);
  const app = await NestFactory.create(
    AppModule.register({
      config,
      relayOptions: { onError: (err) => log.warn({ err }, 'outbox relay pass failed') },
    }),
    {
      logger: ['error', 'warn'],
    },
  );

  applyHttpSettings(app, config);
  applySecurityHeaders(app);
  app.use(cookieParser());
  app.enableCors({
    origin: config.CORS_ORIGIN,
    credentials: true,
  });

  setupDocs(app);

  const publisher = app.get(TOKENS.PUBLISHER);
  if (publisher instanceof RabbitGamePublisher) {
    publisher.connect().catch((err) => {
      log.warn({ err }, 'RabbitMQ unavailable at startup; the outbox relay will keep retrying');
    });
  }
  // Commands are already durable in admin_outbox; the relay delivers them whenever the broker is up.
  app.get<OutboxRelay | null>(TOKENS.OUTBOX_RELAY)?.start();

  await app.listen(config.PORT);
  log.info({ port: config.PORT }, 'Admin panel API listening');
}

bootstrap();
