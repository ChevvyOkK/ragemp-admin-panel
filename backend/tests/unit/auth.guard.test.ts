import 'reflect-metadata';
import { ForbiddenException, UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import {
  ADMIN_COOKIE_NAME,
  AdminAuthGuard,
  MIN_ADMIN_LEVEL_KEY,
  type AuthedRequest,
} from '../../src/modules/auth/auth.guard.js';
import { MemorySecurityLog } from './memory-denylist.js';
import type { AuthService } from '../../src/modules/auth/auth.service.js';
import type { AdminPrincipal } from '../../src/modules/auth/auth.types.js';

function setup(requiredLevel: number | undefined, principal?: AdminPrincipal) {
  const authService = {
    verifyToken: vi.fn(async () => {
      if (!principal) throw new UnauthorizedException('bad token');
      return principal;
    }),
  } as unknown as AuthService;
  const handler = () => undefined;
  class Controller {}
  if (requiredLevel !== undefined)
    Reflect.defineMetadata(MIN_ADMIN_LEVEL_KEY, requiredLevel, handler);
  const securityLog = new MemorySecurityLog();
  const guard = new AdminAuthGuard(authService, new Reflector(), securityLog);

  const run = (req: Partial<AuthedRequest>) => {
    const ctx = {
      getHandler: () => handler,
      getClass: () => Controller,
      switchToHttp: () => ({ getRequest: () => req }),
    } as unknown as ExecutionContext;
    return guard.canActivate(ctx);
  };
  return { guard, authService, run, securityLog };
}

const level = (n: number): AdminPrincipal => ({ accountId: 1, login: 'a', adminLevel: n });

describe('AdminAuthGuard', () => {
  it('rejects a request without any token', async () => {
    const { run, authService } = setup(1, level(1));
    await expect(run({ headers: {}, cookies: {} })).rejects.toThrow(UnauthorizedException);
    expect(authService.verifyToken).not.toHaveBeenCalled();
  });

  it('reads the token from the cookie and attaches the principal', async () => {
    const { run, authService } = setup(1, level(2));
    const req = {
      headers: {},
      cookies: { [ADMIN_COOKIE_NAME]: 'tok' },
    } as unknown as AuthedRequest;
    await expect(run(req)).resolves.toBe(true);
    expect(authService.verifyToken).toHaveBeenCalledWith('tok');
    expect(req.admin).toEqual(level(2));
  });

  it('falls back to a Bearer header and prefers the cookie when both are present', async () => {
    const { run, authService } = setup(1, level(1));
    await run({ headers: { authorization: 'Bearer hdr' }, cookies: {} });
    expect(authService.verifyToken).toHaveBeenLastCalledWith('hdr');
    await run({ headers: { authorization: 'Bearer hdr' }, cookies: { [ADMIN_COOKIE_NAME]: 'ck' } });
    expect(authService.verifyToken).toHaveBeenLastCalledWith('ck');
  });

  it('ignores a non-Bearer Authorization scheme', async () => {
    const { run } = setup(1, level(1));
    await expect(run({ headers: { authorization: 'Basic abc' }, cookies: {} })).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it.each([
    [1, 0, false],
    [1, 1, true],
    [2, 1, false],
    [2, 2, true],
    [3, 2, false],
    [3, 3, true],
  ])('required level %i with admin level %i -> allowed=%s', async (required, have, allowed) => {
    const { run } = setup(required, level(have));
    const result = run({ headers: {}, cookies: { [ADMIN_COOKIE_NAME]: 't' } });
    if (allowed) await expect(result).resolves.toBe(true);
    else await expect(result).rejects.toThrow(ForbiddenException);
  });

  it('defaults to level 1 when no level metadata is set', async () => {
    const { run } = setup(undefined, level(0));
    await expect(run({ headers: {}, cookies: { [ADMIN_COOKIE_NAME]: 't' } })).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('propagates an invalid-token error from the auth service', async () => {
    const { run } = setup(1, undefined);
    await expect(run({ headers: {}, cookies: { [ADMIN_COOKIE_NAME]: 'x' } })).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('records a denied action with the route pattern and target, not the raw URL', async () => {
    const { run, securityLog } = setup(2, { accountId: 7, login: 'mod', adminLevel: 1 });
    await expect(
      run({
        method: 'POST',
        route: { path: '/api/players/:accountId/ban' },
        params: { accountId: '42' },
        ip: '203.0.113.5',
        headers: {},
        cookies: { [ADMIN_COOKIE_NAME]: 't' },
      } as unknown as Partial<AuthedRequest>),
    ).rejects.toThrow(ForbiddenException);
    expect(securityLog.events).toEqual([
      {
        kind: 'action_denied',
        adminAccountId: 7,
        ip: '203.0.113.5',
        action: 'POST /api/players/:accountId/ban',
        targetAccountId: 42,
        details: { reason: 'level_too_low', required: 2, actual: 1 },
      },
    ]);
  });

  it('records nothing for an allowed request', async () => {
    const { run, securityLog } = setup(1, level(1));
    await run({ headers: {}, cookies: { [ADMIN_COOKIE_NAME]: 't' } });
    expect(securityLog.events).toEqual([]);
  });
});
