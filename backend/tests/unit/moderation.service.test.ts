import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { GameCommandPublisher } from '../../src/core/rabbitmq.js';
import type { AdminPrincipal } from '../../src/modules/auth/auth.types.js';
import { ModerationService } from '../../src/modules/moderation/moderation.service.js';
import type {
  ModerationStore,
  ModerationTarget,
} from '../../src/modules/moderation/moderation.types.js';

function createSetup(target?: ModerationTarget) {
  const store: ModerationStore = {
    findTarget: vi.fn(async () => target),
    recordAudit: vi.fn(async () => undefined),
    ban: vi.fn(async () => 99),
    jail: vi.fn(async () => ({ id: 12, remainingSeconds: 900 })),
    unjail: vi.fn(async () => true),
    giveMoney: vi.fn(async () => ({ cash: 5000, bank: 10000 })),
  };
  const publisher: GameCommandPublisher = {
    publish: vi.fn(async () => true),
    isConnected: () => true,
    close: async () => undefined,
  };
  const fixedNow = new Date('2026-12-01T12:00:00.000Z');
  const service = new ModerationService(store, publisher, () => fixedNow);
  return { service, store, publisher };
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

  it('publishes RabbitMQ commands on kick, ban, jail, and unjail', async () => {
    const { service, publisher } = createSetup(playerTarget);

    await service.kick(mod, 50, 'AFK');
    expect(publisher.publish).toHaveBeenCalledWith('admin.kick', {
      accountId: 50,
      adminLogin: 'mod1',
      reason: 'AFK',
    });

    const banRes = await service.ban(admin, 50, 12, 'Cheating');
    expect(banRes.banId).toBe(99);
    expect(publisher.publish).toHaveBeenCalledWith('admin.ban', {
      accountId: 50,
      adminLogin: 'admin2',
      reason: 'Cheating',
      expiresAt: '2026-12-02T00:00:00.000Z',
    });

    await service.jail(mod, 50, 15, 'VDM');
    expect(publisher.publish).toHaveBeenCalledWith('admin.jail', {
      accountId: 50,
      characterId: 10,
      adminLogin: 'mod1',
      minutes: 15,
      reason: 'VDM',
    });

    await service.unjail(mod, 50);
    expect(publisher.publish).toHaveBeenCalledWith('admin.unjail', {
      accountId: 50,
      characterId: 10,
      adminLogin: 'mod1',
    });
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
    const { service, store, publisher } = createSetup(self);

    await expect(service.kick(chief, chief.accountId, 'oops')).rejects.toThrow(ForbiddenException);
    await expect(service.ban(chief, chief.accountId, 1, 'oops')).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.jail(chief, chief.accountId, 5, 'oops')).rejects.toThrow(
      ForbiddenException,
    );
    expect(store.ban).not.toHaveBeenCalled();
    expect(store.recordAudit).not.toHaveBeenCalled();
    expect(publisher.publish).not.toHaveBeenCalled();

    await expect(service.giveMoney(chief, chief.accountId, 'cash', 10)).resolves.toMatchObject({
      ok: true,
    });
  });
});
