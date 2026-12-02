import type { NestExpressApplication } from '@nestjs/platform-express';
import type { INestApplication } from '@nestjs/common';
import type { AppConfig } from './core/config.js';

/** Express-level settings that must be identical in production and in tests. */
export function applyHttpSettings(app: INestApplication, config: AppConfig): void {
  const express = (app as NestExpressApplication).getHttpAdapter().getInstance() as {
    set(name: string, value: unknown): void;
    disable(name: string): void;
  };
  // Behind a reverse proxy req.ip is the proxy; trust exactly N hops so the login limiter keys real clients.
  express.set('trust proxy', config.TRUST_PROXY);
  express.disable('x-powered-by');
}
