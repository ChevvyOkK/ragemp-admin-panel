import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { GameCommandPublisher } from '../../core/rabbitmq.js';
import { TOKENS } from '../../core/tokens.js';
import type { AdminPrincipal } from '../auth/auth.types.js';
import type { ModerationStore, ModerationTarget, MoneyKind } from './moderation.types.js';

export const ADMIN_COMMAND_LEVELS = {
  kick: 1,
  jail: 1,
  unjail: 1,
  ban: 2,
  givemoney: 3,
} as const;

export const MAX_ADMIN_GIVE_AMOUNT = 100_000_000;

@Injectable()
export class ModerationService {
  constructor(
    @Inject(TOKENS.MODERATION_REPO) private readonly store: ModerationStore,
    @Inject(TOKENS.PUBLISHER) private readonly publisher: GameCommandPublisher,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async kick(admin: AdminPrincipal, targetAccountId: number, reason: string) {
    this.requireLevel(admin, 'kick');
    const target = await this.requireTarget(admin, targetAccountId);

    await this.store.recordAudit({
      adminAccountId: admin.accountId,
      action: 'kick',
      targetAccountId,
      details: { name: target.character?.fullName ?? target.login, reason, source: 'web_panel' },
    });

    const queuedToGame = await this.publisher.publish('admin.kick', {
      accountId: targetAccountId,
      adminLogin: admin.login,
      reason,
    });
    return { ok: true, queuedToGame };
  }

  async ban(admin: AdminPrincipal, targetAccountId: number, hours: number, reason: string) {
    this.requireLevel(admin, 'ban');
    const target = await this.requireTarget(admin, targetAccountId);

    const expiresAt = hours === 0 ? null : new Date(this.now().getTime() + hours * 3600 * 1000);
    const banId = await this.store.ban(
      {
        adminAccountId: admin.accountId,
        action: 'ban',
        targetAccountId,
        details: {
          name: target.character?.fullName ?? target.login,
          hours,
          reason,
          source: 'web_panel',
        },
      },
      targetAccountId,
      reason,
      expiresAt,
    );

    const queuedToGame = await this.publisher.publish('admin.ban', {
      accountId: targetAccountId,
      adminLogin: admin.login,
      reason,
      expiresAt: expiresAt ? expiresAt.toISOString() : null,
    });

    return { ok: true, banId, expiresAt, queuedToGame };
  }

  async jail(admin: AdminPrincipal, targetAccountId: number, minutes: number, reason: string) {
    this.requireLevel(admin, 'jail');
    const target = await this.requireTarget(admin, targetAccountId);
    if (!target.character) {
      throw new BadRequestException('Target account has no character');
    }

    const sentence = await this.store.jail(
      {
        adminAccountId: admin.accountId,
        action: 'jail',
        targetAccountId,
        details: {
          name: target.character.fullName,
          characterId: target.character.id,
          minutes,
          reason,
          source: 'web_panel',
        },
      },
      target.character.id,
      minutes,
      reason,
    );

    const queuedToGame = await this.publisher.publish('admin.jail', {
      accountId: targetAccountId,
      characterId: target.character.id,
      adminLogin: admin.login,
      minutes,
      reason,
    });

    return { ok: true, sentence, queuedToGame };
  }

  async unjail(admin: AdminPrincipal, targetAccountId: number) {
    this.requireLevel(admin, 'unjail');
    const target = await this.requireTarget(admin, targetAccountId, false);
    if (!target.character) {
      throw new BadRequestException('Target account has no character');
    }

    const released = await this.store.unjail(
      {
        adminAccountId: admin.accountId,
        action: 'unjail',
        targetAccountId,
        details: {
          name: target.character.fullName,
          characterId: target.character.id,
          source: 'web_panel',
        },
      },
      target.character.id,
    );
    if (!released) {
      throw new BadRequestException('Player has no active jail sentence');
    }

    const queuedToGame = await this.publisher.publish('admin.unjail', {
      accountId: targetAccountId,
      characterId: target.character.id,
      adminLogin: admin.login,
    });

    return { ok: true, queuedToGame };
  }

  async giveMoney(admin: AdminPrincipal, targetAccountId: number, kind: MoneyKind, amount: number) {
    this.requireLevel(admin, 'givemoney');
    if (!Number.isInteger(amount) || amount <= 0 || amount > MAX_ADMIN_GIVE_AMOUNT) {
      throw new BadRequestException(`Amount must be between 1 and ${MAX_ADMIN_GIVE_AMOUNT}`);
    }
    const target = await this.requireTarget(admin, targetAccountId, false);
    if (!target.character) {
      throw new BadRequestException('Target account has no character');
    }

    const balance = await this.store.giveMoney(
      {
        adminAccountId: admin.accountId,
        action: 'givemoney',
        targetAccountId,
        details: {
          name: target.character.fullName,
          characterId: target.character.id,
          kind,
          amount,
          source: 'web_panel',
        },
      },
      target.character.id,
      kind,
      amount,
    );

    return { ok: true, balance };
  }

  private requireLevel(admin: AdminPrincipal, action: keyof typeof ADMIN_COMMAND_LEVELS): void {
    const needed = ADMIN_COMMAND_LEVELS[action];
    if (admin.adminLevel < needed) {
      throw new ForbiddenException(`Requires admin level ${needed}`);
    }
  }

  private async requireTarget(
    admin: AdminPrincipal,
    targetAccountId: number,
    enforceHierarchy = true,
  ): Promise<ModerationTarget> {
    // A mistyped ID must not end with the admin banning or jailing themselves.
    if (enforceHierarchy && targetAccountId === admin.accountId) {
      throw new ForbiddenException('Cannot apply this action to yourself');
    }
    const target = await this.store.findTarget(targetAccountId);
    if (!target) throw new NotFoundException('Target account not found');
    if (enforceHierarchy && admin.adminLevel <= target.adminLevel) {
      throw new ForbiddenException('Cannot target an admin of equal or higher level');
    }
    return target;
  }
}
