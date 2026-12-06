import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  buildGameCommand,
  type AdminGameCommandType,
  type AdminGamePayload,
} from '../../contract/game-commands.js';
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
    @Inject(TOKENS.OUTBOX_ENABLED) private readonly outboxEnabled: boolean,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async kick(admin: AdminPrincipal, targetAccountId: number, reason: string) {
    this.requireLevel(admin, 'kick');
    const target = await this.requireTarget(admin, targetAccountId);

    await this.store.kick(
      {
        adminAccountId: admin.accountId,
        action: 'kick',
        targetAccountId,
        details: { name: target.character?.fullName ?? target.login, reason, source: 'web_panel' },
      },
      this.command('admin.kick', { accountId: targetAccountId, adminLogin: admin.login, reason }),
    );
    return { ok: true, queuedToGame: this.outboxEnabled };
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
      this.command('admin.ban', {
        accountId: targetAccountId,
        adminLogin: admin.login,
        reason,
        expiresAt: expiresAt ? expiresAt.toISOString() : null,
      }),
    );

    return { ok: true, banId, expiresAt, queuedToGame: this.outboxEnabled };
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
      this.command('admin.jail', {
        accountId: targetAccountId,
        characterId: target.character.id,
        adminLogin: admin.login,
        minutes,
        reason,
      }),
    );

    return { ok: true, sentence, queuedToGame: this.outboxEnabled };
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
      this.command('admin.unjail', {
        accountId: targetAccountId,
        characterId: target.character.id,
        adminLogin: admin.login,
      }),
    );
    if (!released) {
      throw new BadRequestException('Player has no active jail sentence');
    }

    return { ok: true, queuedToGame: this.outboxEnabled };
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

  /** Builds the envelope now so its id is fixed before the outbox row is written. */
  private command<T extends AdminGameCommandType>(type: T, payload: AdminGamePayload<T>) {
    return this.outboxEnabled ? buildGameCommand(type, payload, undefined, this.now()) : undefined;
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
