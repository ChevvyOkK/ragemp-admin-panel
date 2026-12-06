import type { NestExpressApplication } from '@nestjs/platform-express';
import type { INestApplication } from '@nestjs/common';
import helmet from 'helmet';
import type { NextFunction, Request, Response } from 'express';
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

/** Registers the security headers; call before any route so errors and 404s carry them too. */
export function applySecurityHeaders(app: INestApplication): void {
  app.use(securityHeaders());
}

// The API only returns JSON: nothing may load, frame or be submitted to from an API response.
const apiHelmet = helmet({
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      defaultSrc: ["'none'"],
      baseUri: ["'none'"],
      formAction: ["'none'"],
      frameAncestors: ["'none'"],
    },
  },
});

// Swagger UI ships one inline <style> block; its scripts, CSS and images are served from /docs itself.
const docsHelmet = helmet({
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      baseUri: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
    },
  },
});

/** helmet defaults (nosniff, HSTS, COOP/CORP, referrer policy, ...) with a CSP per kind of response. */
export function securityHeaders() {
  return (req: Request, res: Response, next: NextFunction) =>
    (req.path === '/docs' || req.path.startsWith('/docs/') ? docsHelmet : apiHelmet)(
      req,
      res,
      next,
    );
}
