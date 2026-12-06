import { ForbiddenException, HttpException, UnauthorizedException } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { describe, expect, it } from 'vitest';
import { parseConfig } from '../../src/core/config.js';
import { SlidingWindowRateLimiter } from '../../src/core/rate-limiter.js';
import { MemoryDenylist, MemorySecurityLog } from './memory-denylist.js';
import { AuthService } from '../../src/modules/auth/auth.service.js';
import type { AuthAccountRow, AuthStore } from '../../src/modules/auth/auth.types.js';

function makeAuthService(rows: AuthAccountRow[], maxAttempts = 5) {
  let clock = 1000;
  const store: AuthStore = {
    findByLogin: async (login) => rows.find((r) => r.login.toLowerCase() === login.toLowerCase()),
    findById: async (id) => rows.find((r) => r.id === id),
  };
  const config = parseConfig({
    JWT_SECRET: 'test-secret-with-at-least-32-characters',
    JWT_TTL_SECONDS: '3600',
  });
  const limiter = new SlidingWindowRateLimiter(maxAttempts, 60_000, () => clock);
  const denylist = new MemoryDenylist();
  const securityLog = new MemorySecurityLog();
  return {
    service: new AuthService(store, config, limiter, denylist, securityLog),
    rows,
    denylist,
    securityLog,
    advanceClock: (ms: number) => {
      clock += ms;
    },
  };
}

describe('AuthService', () => {
  it('issues a JWT for an admin and verifies live admin_level', async () => {
    const hash = await bcrypt.hash('secret123', 4);
    const { service, rows } = makeAuthService([
      { id: 1, login: 'ChiefAdmin', password_hash: hash, admin_level: 3 },
    ]);

    const res = await service.login('ChiefAdmin', 'secret123', '127.0.0.1');
    expect(res.admin).toEqual({ accountId: 1, login: 'ChiefAdmin', adminLevel: 3 });

    const verified = await service.verifyToken(res.token);
    expect(verified.adminLevel).toBe(3);

    // Demoting the admin in DB immediately invalidates existing tokens.
    rows[0]!.admin_level = 0;
    await expect(service.verifyToken(res.token)).rejects.toThrow(ForbiddenException);
  });

  it('rejects regular players with admin_level = 0 and bad passwords', async () => {
    const hash = await bcrypt.hash('secret123', 4);
    const { service } = makeAuthService([
      { id: 2, login: 'PlayerOne', password_hash: hash, admin_level: 0 },
    ]);

    await expect(service.login('PlayerOne', 'secret123', '127.0.0.1')).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.login('PlayerOne', 'wrong', '127.0.0.1')).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rate-limits repeated failed login attempts', async () => {
    const hash = await bcrypt.hash('secret123', 4);
    const { service } = makeAuthService(
      [{ id: 1, login: 'Mod', password_hash: hash, admin_level: 1 }],
      2,
    );

    await expect(service.login('Mod', 'bad1', '10.0.0.1')).rejects.toThrow(UnauthorizedException);
    await expect(service.login('Mod', 'bad2', '10.0.0.1')).rejects.toThrow(UnauthorizedException);
    await expect(service.login('Mod', 'secret123', '10.0.0.1')).rejects.toThrow(HttpException);
  });

  it('caps password spraying: many logins from one IP hit the per-IP ceiling', async () => {
    const { service } = makeAuthService([], 5);
    let blocked = false;
    for (let i = 0; i < 40; i++) {
      try {
        await service.login(`user${i}`, 'guess', '10.9.9.9');
      } catch (err) {
        if (err instanceof HttpException && err.getStatus() === 429) blocked = true;
      }
    }
    expect(blocked).toBe(true);
    await expect(service.login('another', 'guess', '10.9.9.9')).rejects.toMatchObject({
      status: 429,
    });
    await expect(service.login('another', 'guess', '10.8.8.8')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('gives every token a unique jti and rejects it after logout, keeping other sessions alive', async () => {
    const hash = await bcrypt.hash('secret123', 4);
    const { service, denylist } = makeAuthService([
      { id: 1, login: 'Mod', password_hash: hash, admin_level: 1 },
    ]);
    const first = await service.login('Mod', 'secret123', '10.0.0.1');
    const second = await service.login('Mod', 'secret123', '10.0.0.1');
    const jti = (t: string) => (jwt.decode(t) as { jti: string }).jti;
    expect(jti(first.token)).not.toBe(jti(second.token));

    await service.logout(first.token);
    expect(denylist.revoked.get(jti(first.token))?.accountId).toBe(1);
    await expect(service.verifyToken(first.token)).rejects.toThrow(UnauthorizedException);
    await expect(service.verifyToken(second.token)).resolves.toMatchObject({ accountId: 1 });
  });

  it('ignores logout for garbage or foreign tokens and refuses tokens without a jti', async () => {
    const { service, denylist } = makeAuthService([]);
    await service.logout('not-a-jwt');
    await service.logout(jwt.sign({ sub: '1', jti: 'x' }, 'another-secret-of-at-least-32-chars!'));
    expect(denylist.revoked.size).toBe(0);

    const noJti = jwt.sign({ sub: '1' }, 'test-secret-with-at-least-32-characters');
    await expect(service.verifyToken(noJti)).rejects.toThrow(UnauthorizedException);
  });

  it('logs failed and denied logins with the login and address but never the password', async () => {
    const hash = await bcrypt.hash('secret123', 4);
    const { service, securityLog } = makeAuthService([
      { id: 1, login: 'Mod', password_hash: hash, admin_level: 1 },
      { id: 2, login: 'Player', password_hash: hash, admin_level: 0 },
    ]);
    const guess = 'hunter2-not-the-password';

    await expect(service.login('Mod', guess, '10.0.0.1')).rejects.toThrow(UnauthorizedException);
    await expect(service.login('ghost', guess, '10.0.0.1')).rejects.toThrow(UnauthorizedException);
    await expect(service.login('Player', 'secret123', '10.0.0.2')).rejects.toThrow(
      ForbiddenException,
    );
    await service.login('Mod', 'secret123', '10.0.0.1');

    expect(securityLog.events).toEqual([
      {
        kind: 'login_failed',
        adminAccountId: 1,
        login: 'Mod',
        ip: '10.0.0.1',
        details: { reason: 'bad_password' },
      },
      {
        kind: 'login_failed',
        adminAccountId: undefined,
        login: 'ghost',
        ip: '10.0.0.1',
        details: { reason: 'unknown_login' },
      },
      {
        kind: 'login_denied',
        adminAccountId: 2,
        login: 'Player',
        ip: '10.0.0.2',
        details: { reason: 'not_an_admin', adminLevel: 0 },
      },
    ]);
    expect(JSON.stringify(securityLog.events)).not.toContain(guess);
    expect(JSON.stringify(securityLog.events)).not.toContain('secret123');
  });

  it('does not log rate-limited attempts, so a flood cannot grow the table', async () => {
    const { service, securityLog } = makeAuthService([], 2);
    for (let i = 0; i < 6; i++)
      await service.login('ghost', 'x', '10.0.0.9').catch(() => undefined);
    expect(securityLog.events).toHaveLength(2);
  });
});
