import type { AdminGameCommand } from '../../contract/game-commands.js';

export type MoneyKind = 'cash' | 'bank';

export interface ModerationTarget {
  accountId: number;
  login: string;
  adminLevel: number;
  character: {
    id: number;
    fullName: string;
    cash: number;
    bank: number;
  } | null;
}

export interface AuditInput {
  adminAccountId: number;
  action: 'kick' | 'ban' | 'jail' | 'unjail' | 'givemoney';
  targetAccountId: number;
  details: Record<string, unknown>;
}

/**
 * Every mutating method writes the state change, the audit row and (when given) the game command
 * to admin_outbox in one transaction; the relay delivers the command to RabbitMQ afterwards.
 */
export interface ModerationStore {
  findTarget(accountId: number): Promise<ModerationTarget | undefined>;
  kick(entry: AuditInput, command?: AdminGameCommand): Promise<void>;
  ban(
    entry: AuditInput,
    accountId: number,
    reason: string,
    expiresAt: Date | null,
    command?: AdminGameCommand,
  ): Promise<number>;
  jail(
    entry: AuditInput,
    characterId: number,
    minutes: number,
    reason: string,
    command?: AdminGameCommand,
  ): Promise<{ id: number; remainingSeconds: number }>;
  unjail(entry: AuditInput, characterId: number, command?: AdminGameCommand): Promise<boolean>;
  giveMoney(
    entry: AuditInput,
    characterId: number,
    kind: MoneyKind,
    amount: number,
  ): Promise<{ cash: number; bank: number }>;
}
