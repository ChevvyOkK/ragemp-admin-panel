import { ForbiddenException, HttpException, UnauthorizedException } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { describe, expect, it } from 'vitest';
import { parseConfig } from '../../src/core/config.js';
import { SlidingWindowRateLimiter } from '../../src/core/rate-limiter.js';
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
  return {
    service: new AuthService(store, config, limiter),
    rows,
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
});
