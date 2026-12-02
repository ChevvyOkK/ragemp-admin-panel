import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import pino from 'pino';
import { AppModule } from './app.module.js';
import { parseConfig } from './core/config.js';
import { applyHttpSettings } from './http-setup.js';
import { setupDocs } from './openapi/document.js';
import { RabbitGamePublisher } from './core/rabbitmq.js';
import { TOKENS } from './core/tokens.js';

const log = pino({ name: 'ragemp-admin-panel' });

async function bootstrap() {
  const config = parseConfig(process.env);
  const app = await NestFactory.create(AppModule.register({ config }), {
    logger: ['error', 'warn'],
  });

  applyHttpSettings(app, config);
  app.use(cookieParser());
  app.enableCors({
    origin: config.CORS_ORIGIN,
    credentials: true,
  });

  setupDocs(app);

  const publisher = app.get(TOKENS.PUBLISHER);
  if (publisher instanceof RabbitGamePublisher) {
    publisher.connect().catch((err) => {
      log.warn({ err }, 'RabbitMQ unavailable at startup; commands will reconnect on publish');
    });
  }

  await app.listen(config.PORT);
  log.info({ port: config.PORT }, 'Admin panel API listening');
}

bootstrap();
