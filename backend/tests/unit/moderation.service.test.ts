import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { adminGameCommandSchema } from '../../src/contract/game-commands.js';
import { MemorySecurityLog } from './memory-denylist.js';
import type { AdminPrincipal } from '../../src/modules/auth/auth.types.js';
import { ModerationService } from '../../src/modules/moderation/moderation.service.js';
import type {
  ModerationStore,
  ModerationTarget,
} from '../../src/modules/moderation/moderation.types.js';

function createSetup(target?: ModerationTarget, outboxEnabled = true) {
  const store: ModerationStore = {
    findTarget: vi.fn(async () => target),
    kick: vi.fn(async () => undefined),
    ban: vi.fn(async () => 99),
    jail: vi.fn(async () => ({ id: 12, remainingSeconds: 900 })),
    unjail: vi.fn(async () => true),
    giveMoney: vi.fn(async () => ({ cash: 5000, bank: 10000 })),
  };
  const securityLog = new MemorySecurityLog();
  const fixedNow = new Date('2026-12-01T12:00:00.000Z');
  const service = new ModerationService(store, outboxEnabled, securityLog, () => fixedNow);
  return { service, store, securityLog };
}

const mod: AdminPrincipal = { accountId: 1, login: 'mod1', adminLevel: 1 };
const admin: AdminPrincipal = { accountId: 2, login: 'admin2', adminLevel: 2 };
const chief: AdminPrincipal = { accountId: 3, login: 'chief3', adminLevel: 3 };

const playerTarget: ModerationTarget = {
  accountId: 50,
  login: 'john',
  adminLevel: 0,
  character: { id: 10, fullName: 'John Doe', cash: 1000, bank: 2000 },
};

describe('ModerationService', () => {
  it('enforces RBAC levels for ban and givemoney', async () => {
    const { service } = createSetup(playerTarget);
    await expect(service.ban(mod, 50, 24, 'RDM')).rejects.toThrow(ForbiddenException);
    await expect(service.giveMoney(admin, 50, 'bank', 5000)).rejects.toThrow(ForbiddenException);
  });

  it('prevents targeting an admin of equal or higher level', async () => {
    const { service } = createSetup({ ...playerTarget, accountId: 9, adminLevel: 2 });
    await expect(service.ban(admin, 9, 1, 'test')).rejects.toThrow(ForbiddenException);
  });

  it('hands the exact game command to the store, to be written in the same transaction', async () => {
    const { service, store } = createSetup(playerTarget);
    const sent = (call: unknown[], index: number) => adminGameCommandSchema.parse(call[index]);

    const kick = await service.kick(mod, 50, 'AFK');
    expect(kick.queuedToGame).toBe(true);
    const kickCmd = sent(vi.mocked(store.kick).mock.calls[0]!, 1);
    expect(kickCmd).toMatchObject({
      type: 'admin.kick',
      at: '2026-12-01T12:00:00.000Z',
      payload: { accountId: 50, adminLogin: 'mod1', reason: 'AFK' },
    });

    const banRes = await service.ban(admin, 50, 12, 'Cheating');
    expect(banRes.banId).toBe(99);
    expect(sent(vi.mocked(store.ban).mock.calls[0]!, 4)).toMatchObject({
      type: 'admin.ban',
      payload: {
        accountId: 50,
        adminLogin: 'admin2',
        reason: 'Cheating',
        expiresAt: '2026-12-02T00:00:00.000Z',
      },
    });

    await service.jail(mod, 50, 15, 'VDM');
    expect(sent(vi.mocked(store.jail).mock.calls[0]!, 4)).toMatchObject({
      type: 'admin.jail',
      payload: { accountId: 50, characterId: 10, adminLogin: 'mod1', minutes: 15, reason: 'VDM' },
    });

    await service.unjail(mod, 50);
    expect(sent(vi.mocked(store.unjail).mock.calls[0]!, 2)).toMatchObject({
      type: 'admin.unjail',
      payload: { accountId: 50, characterId: 10, adminLogin: 'mod1' },
    });
  });

  it('writes no command and reports queuedToGame=false when no broker is configured', async () => {
    const { service, store } = createSetup(playerTarget, false);
    const res = await service.kick(mod, 50, 'AFK');
    expect(res.queuedToGame).toBe(false);
    expect(vi.mocked(store.kick).mock.calls[0]![1]).toBeUndefined();
  });

  it('validates givemoney bounds and delegates to atomic store', async () => {
    const { service, store } = createSetup(playerTarget);
    await expect(service.giveMoney(chief, 50, 'cash', 0)).rejects.toThrow(BadRequestException);
    const res = await service.giveMoney(chief, 50, 'bank', 5000);
    expect(res.balance).toEqual({ cash: 5000, bank: 10000 });
    expect(store.giveMoney).toHaveBeenCalledOnce();
  });

  it('forbids kick, ban and jail on yourself but still lets you receive money', async () => {
    const self: ModerationTarget = {
      accountId: chief.accountId,
      login: chief.login,
      adminLevel: chief.adminLevel,
      character: { id: 77, fullName: 'Chief Self', cash: 1, bank: 1 },
    };
    const { service, store } = createSetup(self);

    await expect(service.kick(chief, chief.accountId, 'oops')).rejects.toThrow(ForbiddenException);
    await expect(service.ban(chief, chief.accountId, 1, 'oops')).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.jail(chief, chief.accountId, 5, 'oops')).rejects.toThrow(
      ForbiddenException,
    );
    expect(store.ban).not.toHaveBeenCalled();
    expect(store.kick).not.toHaveBeenCalled();

    await expect(service.giveMoney(chief, chief.accountId, 'cash', 10)).resolves.toMatchObject({
      ok: true,
    });
  });

  it('records denied actions: too low a level, equal-level target and self-targeting', async () => {
    const peer: ModerationTarget = { ...playerTarget, accountId: 9, adminLevel: 2 };
    const { service, securityLog } = createSetup(peer);
    await expect(service.ban(mod, 9, 1, 'x')).rejects.toThrow(ForbiddenException);
    await expect(service.ban(admin, 9, 1, 'x')).rejects.toThrow(ForbiddenException);
    await expect(service.kick(admin, admin.accountId, 'x')).rejects.toThrow(ForbiddenException);

    expect(securityLog.events.map((e) => [e.kind, e.action, e.adminAccountId, e.details])).toEqual([
      ['action_denied', 'ban', 1, { reason: 'level_too_low', required: 2, actual: 1 }],
      ['action_denied', 'ban', 2, { reason: 'target_level_not_lower', actual: 2, targetLevel: 2 }],
      ['action_denied', 'kick', 2, { reason: 'self_target' }],
    ]);
    expect(securityLog.events[1]!.targetAccountId).toBe(9);
  });
});
