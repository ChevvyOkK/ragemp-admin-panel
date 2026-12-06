import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcryptjs';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { parseConfig } from '../../src/core/config.js';
import { SlidingWindowRateLimiter } from '../../src/core/rate-limiter.js';
import { MemoryDenylist, MemorySecurityLog } from './memory-denylist.js';
import { TOKENS } from '../../src/core/tokens.js';
import { AuditController } from '../../src/modules/audit/audit.controller.js';
import { AuthController } from '../../src/modules/auth/auth.controller.js';
import { AdminAuthGuard } from '../../src/modules/auth/auth.guard.js';
import { AuthService } from '../../src/modules/auth/auth.service.js';
import { EconomyController } from '../../src/modules/economy/economy.controller.js';
import { ModerationController } from '../../src/modules/moderation/moderation.controller.js';
import { ModerationService } from '../../src/modules/moderation/moderation.service.js';
import { PlayersController } from '../../src/modules/players/players.controller.js';

describe('Admin Panel HTTP RBAC & Routing', () => {
  let app: INestApplication;
  let modHash: string;
  let chiefHash: string;

  beforeAll(async () => {
    modHash = await bcrypt.hash('modpass123', 4);
    chiefHash = await bcrypt.hash('chiefpass123', 4);

    const accounts = [
      { id: 1, login: 'mod', password_hash: modHash, admin_level: 1 },
      { id: 2, login: 'chief', password_hash: chiefHash, admin_level: 3 },
    ];

    const config = parseConfig({
      JWT_SECRET: 'http-test-secret-minimum-32-characters',
      JWT_TTL_SECONDS: '3600',
    });

    const modRef = await Test.createTestingModule({
      controllers: [
        AuthController,
        PlayersController,
        ModerationController,
        EconomyController,
        AuditController,
      ],
      providers: [
        { provide: TOKENS.CONFIG, useValue: config },
        { provide: TOKENS.OUTBOX_ENABLED, useValue: false },
        { provide: TOKENS.RATE_LIMITER, useValue: new SlidingWindowRateLimiter(10, 60_000) },
        { provide: TOKENS.DENYLIST, useValue: new MemoryDenylist() },
        { provide: TOKENS.SECURITY_LOG, useValue: new MemorySecurityLog() },
        {
          provide: TOKENS.AUTH_REPO,
          useValue: {
            findByLogin: async (login: string) => accounts.find((a) => a.login === login),
            findById: async (id: number) => accounts.find((a) => a.id === id),
          },
        },
        {
          provide: TOKENS.PLAYERS_REPO,
          useValue: {
            search: vi.fn(async () => ({ items: [], total: 0 })),
            findDossier: vi.fn(async () => undefined),
          },
        },
        {
          provide: TOKENS.MODERATION_REPO,
          useValue: {
            findTarget: vi.fn(async () => ({
              accountId: 50,
              login: 'player50',
              adminLevel: 0,
              character: { id: 10, fullName: 'Bob Test', cash: 100, bank: 500 },
            })),
            kick: vi.fn(async () => undefined),
            ban: vi.fn(async () => 1),
            jail: vi.fn(async () => ({ id: 1, remainingSeconds: 600 })),
            unjail: vi.fn(async () => true),
            giveMoney: vi.fn(async () => ({ cash: 100, bank: 1500 })),
          },
        },
        {
          provide: TOKENS.ECONOMY_REPO,
          useValue: {
            getOverview: vi.fn(async () => ({
              windowHours: 24,
              supply: { totalCash: 100, totalBank: 500, totalSupply: 600, characterCount: 1 },
              flowsByReason: [],
              topEarners: [],
              anomalies: { ledgerMismatches: [], incomeSpikes: [] },
            })),
          },
        },
        {
          provide: TOKENS.AUDIT_REPO,
          useValue: {
            listSecurityEvents: vi.fn(async () => ({ items: [], total: 0 })),
            listAudit: vi.fn(async () => ({ items: [], total: 0 })),
            listAlerts: vi.fn(async () => ({ items: [], total: 0 })),
          },
        },
        AuthService,
        AdminAuthGuard,
        ModerationService,
      ],
    }).compile();

    app = modRef.createNestApplication();
    app.use(cookieParser());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('rejects unauthenticated requests to protected endpoints', async () => {
    await request(app.getHttpServer()).get('/api/economy/overview').expect(401);
  });

  it('enforces level 3 on givemoney while allowing level 1 on economy overview', async () => {
    const modAgent = request.agent(app.getHttpServer());
    await modAgent
      .post('/api/auth/login')
      .send({ login: 'mod', password: 'modpass123' })
      .expect(200);
    await modAgent.get('/api/economy/overview').expect(200);
    await modAgent
      .post('/api/players/50/givemoney')
      .send({ kind: 'bank', amount: 1000 })
      .expect(403);

    const chiefAgent = request.agent(app.getHttpServer());
    await chiefAgent
      .post('/api/auth/login')
      .send({ login: 'chief', password: 'chiefpass123' })
      .expect(200);
    const res = await chiefAgent
      .post('/api/players/50/givemoney')
      .send({ kind: 'bank', amount: 1000 })
      .expect(201);
    expect(res.body.balance).toEqual({ cash: 100, bank: 1500 });
  });

  it('stops accepting a token once its owner has logged out', async () => {
    const agent = request.agent(app.getHttpServer());
    const login = await agent
      .post('/api/auth/login')
      .send({ login: 'mod', password: 'modpass123' })
      .expect(200);
    const cookie = String(login.headers['set-cookie']);

    await agent.get('/api/auth/me').expect(200);
    await agent.post('/api/auth/logout').expect(200);
    // The cookie jar is cleared, so replay the stolen cookie by hand: it must be dead server-side.
    await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', cookie).expect(401);
  });

  it('rejects an oversized player search query with 400', async () => {
    const agent = request.agent(app.getHttpServer());
    await agent.post('/api/auth/login').send({ login: 'mod', password: 'modpass123' }).expect(200);
    await agent
      .get('/api/players')
      .query({ q: 'x'.repeat(65) })
      .expect(400);
    await agent
      .get('/api/players')
      .query({ q: 'x'.repeat(64) })
      .expect(200);
  });
});
