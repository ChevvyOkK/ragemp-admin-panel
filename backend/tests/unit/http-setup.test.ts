import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcryptjs';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { parseConfig } from '../../src/core/config.js';
import { SlidingWindowRateLimiter } from '../../src/core/rate-limiter.js';
import { MemoryDenylist, MemorySecurityLog } from './memory-denylist.js';
import { TOKENS } from '../../src/core/tokens.js';
import { applyHttpSettings, applySecurityHeaders } from '../../src/http-setup.js';
import { setupDocs } from '../../src/openapi/document.js';
import { AuthController } from '../../src/modules/auth/auth.controller.js';
import { AdminAuthGuard } from '../../src/modules/auth/auth.guard.js';
import { AuthService } from '../../src/modules/auth/auth.service.js';

const SECRET = 'http-setup-secret-minimum-32-characters';
let app: INestApplication | undefined;

async function makeApp(env: Record<string, string>, withDocs = false) {
  const config = parseConfig({ JWT_SECRET: SECRET, ...env });
  const hash = await bcrypt.hash('pass12345', 4);
  const ref = await Test.createTestingModule({
    controllers: [AuthController],
    providers: [
      { provide: TOKENS.CONFIG, useValue: config },
      { provide: TOKENS.RATE_LIMITER, useValue: new SlidingWindowRateLimiter(10, 60_000) },
      { provide: TOKENS.DENYLIST, useValue: new MemoryDenylist() },
      { provide: TOKENS.SECURITY_LOG, useValue: new MemorySecurityLog() },
      {
        provide: TOKENS.AUTH_REPO,
        useValue: {
          findByLogin: async (login: string) =>
            login === 'mod'
              ? { id: 1, login: 'mod', password_hash: hash, admin_level: 1 }
              : undefined,
          findById: async (id: number) =>
            id === 1 ? { id: 1, login: 'mod', admin_level: 1 } : undefined,
        },
      },
      AuthService,
      AdminAuthGuard,
    ],
  }).compile();
  app = ref.createNestApplication();
  applyHttpSettings(app, config);
  applySecurityHeaders(app);
  app.use(cookieParser());
  if (withDocs) setupDocs(app);
  await app.init();
  return app;
}

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function spray(server: ReturnType<INestApplication['getHttpServer']>, ip: string) {
  let last = 0;
  for (let i = 0; i < 35; i++) {
    const res = await request(server)
      .post('/api/auth/login')
      .set('X-Forwarded-For', ip)
      .send({ login: `u${i}`, password: 'guess' });
    last = res.status;
  }
  return last;
}

describe('HTTP settings', () => {
  it('keys the login limiter on the real client when behind one trusted proxy', async () => {
    const a = await makeApp({ TRUST_PROXY: '1' });
    const server = a.getHttpServer();
    expect(await spray(server, '203.0.113.7')).toBe(429);
    const other = await request(server)
      .post('/api/auth/login')
      .set('X-Forwarded-For', '198.51.100.9')
      .send({ login: 'mod', password: 'pass12345' });
    expect(other.status).toBe(200);
  });

  it('ignores X-Forwarded-For when no proxy is trusted (cannot dodge the limiter by spoofing)', async () => {
    const a = await makeApp({ TRUST_PROXY: '0' });
    const server = a.getHttpServer();
    expect(await spray(server, '203.0.113.7')).toBe(429);
    const spoofed = await request(server)
      .post('/api/auth/login')
      .set('X-Forwarded-For', '198.51.100.9')
      .send({ login: 'mod', password: 'pass12345' });
    expect(spoofed.status).toBe(429);
  });

  it('marks the session cookie httpOnly, and Secure in production', async () => {
    const dev = await makeApp({});
    const devRes = await request(dev.getHttpServer())
      .post('/api/auth/login')
      .send({ login: 'mod', password: 'pass12345' })
      .expect(200);
    const devCookie = String(devRes.headers['set-cookie']);
    expect(devCookie).toMatch(/HttpOnly/i);
    expect(devCookie).not.toMatch(/Secure/i);
    expect(devRes.headers['x-powered-by']).toBeUndefined();
    await dev.close();

    const prod = await makeApp({ NODE_ENV: 'production' });
    const prodRes = await request(prod.getHttpServer())
      .post('/api/auth/login')
      .send({ login: 'mod', password: 'pass12345' })
      .expect(200);
    expect(String(prodRes.headers['set-cookie'])).toMatch(/Secure/i);
  });

  it('rejects tokens signed with a different algorithm or secret', async () => {
    const a = await makeApp({});
    const server = a.getHttpServer();
    const forged = jwt.sign({ sub: '1', login: 'mod', adminLevel: 1 }, SECRET, {
      algorithm: 'HS512',
    });
    await request(server).get('/api/auth/me').set('Authorization', `Bearer ${forged}`).expect(401);
    const wrongSecret = jwt.sign({ sub: '1' }, 'some-other-secret-of-sufficient-length-1');
    await request(server)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${wrongSecret}`)
      .expect(401);
    const good = jwt.sign({ sub: '1' }, SECRET, { algorithm: 'HS256', jwtid: 'good-token-1' });
    await request(server).get('/api/auth/me').set('Authorization', `Bearer ${good}`).expect(200);
    // A validly signed token without a jti could never be revoked, so it is refused.
    const noJti = jwt.sign({ sub: '1' }, SECRET, { algorithm: 'HS256' });
    await request(server).get('/api/auth/me').set('Authorization', `Bearer ${noJti}`).expect(401);
  });
});

describe('security headers', () => {
  it('sends helmet headers and a locked-down CSP on API responses, including errors', async () => {
    const server = (await makeApp({})).getHttpServer();
    for (const res of [
      await request(server).get('/api/auth/me'), // 401
      await request(server).get('/api/nope'), // 404
    ]) {
      const csp = String(res.headers['content-security-policy']);
      expect(csp).toContain("default-src 'none'");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['strict-transport-security']).toMatch(/max-age=/);
      expect(res.headers['referrer-policy']).toBe('no-referrer');
      expect(res.headers['cross-origin-opener-policy']).toBe('same-origin');
      expect(res.headers['x-powered-by']).toBeUndefined();
    }
  });

  it('relaxes only what Swagger UI needs on /docs and keeps scripts same-origin', async () => {
    const server = (await makeApp({}, true)).getHttpServer();
    const res = await request(server).get('/docs');
    expect(res.status).toBe(200);
    const csp = String(res.headers['content-security-policy']);
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(csp).toContain("style-src 'self' 'unsafe-inline'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(res.text).not.toMatch(/<script(?![^>]*\ssrc=)[^>]*>/);
  });
});
