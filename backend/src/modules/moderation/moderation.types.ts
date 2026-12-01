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

export interface ModerationStore {
  findTarget(accountId: number): Promise<ModerationTarget | undefined>;
  recordAudit(entry: AuditInput): Promise<void>;
  ban(
    entry: AuditInput,
    accountId: number,
    reason: string,
    expiresAt: Date | null,
  ): Promise<number>;
  jail(
    entry: AuditInput,
    characterId: number,
    minutes: number,
    reason: string,
  ): Promise<{ id: number; remainingSeconds: number }>;
  unjail(entry: AuditInput, characterId: number): Promise<boolean>;
  giveMoney(
    entry: AuditInput,
    characterId: number,
    kind: MoneyKind,
    amount: number,
  ): Promise<{ cash: number; bank: number }>;
}
