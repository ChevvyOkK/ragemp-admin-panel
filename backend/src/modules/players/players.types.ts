export interface PlayerSummary {
  accountId: number;
  login: string;
  adminLevel: number;
  discordTag: string | null;
  createdAt: Date;
  lastLoginAt: Date | null;
  character: {
    id: number;
    firstName: string;
    lastName: string;
    cash: number;
    bank: number;
    health: number;
  } | null;
  activeBan: { id: number; reason: string; expiresAt: Date | null } | null;
  activeJail: { id: number; reason: string; remainingSeconds: number } | null;
}

export interface PlayerDossier extends PlayerSummary {
  character:
    | (NonNullable<PlayerSummary['character']> & {
        gender: 'male' | 'female';
        posX: number;
        posY: number;
        posZ: number;
        createdAt: Date;
      })
    | null;
  inventory: Array<{ slot: number; itemKey: string; quantity: number }>;
  transactions: Array<{
    id: number;
    kind: 'cash' | 'bank';
    amount: number;
    balanceAfter: number;
    reason: string;
    counterpartyCharacterId: number | null;
    createdAt: Date;
  }>;
  bans: Array<{
    id: number;
    reason: string;
    adminLogin: string | null;
    createdAt: Date;
    expiresAt: Date | null;
  }>;
  jails: Array<{
    id: number;
    reason: string;
    minutes: number;
    remainingSeconds: number;
    adminLogin: string | null;
    createdAt: Date;
    releasedAt: Date | null;
  }>;
  alerts: Array<{
    id: number;
    type: string;
    details: Record<string, unknown>;
    createdAt: Date;
  }>;
}

export interface PlayersStore {
  search(
    query: string,
    limit: number,
    offset: number,
  ): Promise<{ items: PlayerSummary[]; total: number }>;
  findDossier(accountId: number): Promise<PlayerDossier | undefined>;
}
