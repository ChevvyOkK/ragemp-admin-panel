export interface AdminPrincipal {
  accountId: number;
  login: string;
  adminLevel: number;
}

export interface PlayerSummary {
  accountId: number;
  login: string;
  adminLevel: number;
  discordTag: string | null;
  createdAt: string;
  lastLoginAt: string | null;
  character: {
    id: number;
    firstName: string;
    lastName: string;
    cash: number;
    bank: number;
    health: number;
  } | null;
  activeBan: { id: number; reason: string; expiresAt: string | null } | null;
  activeJail: { id: number; reason: string; remainingSeconds: number } | null;
}

export interface PlayerDossier extends PlayerSummary {
  character:
    | (NonNullable<PlayerSummary['character']> & {
        gender: 'male' | 'female';
        posX: number;
        posY: number;
        posZ: number;
        createdAt: string;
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
    createdAt: string;
  }>;
  bans: Array<{
    id: number;
    reason: string;
    adminLogin: string | null;
    createdAt: string;
    expiresAt: string | null;
  }>;
  jails: Array<{
    id: number;
    reason: string;
    minutes: number;
    remainingSeconds: number;
    adminLogin: string | null;
    createdAt: string;
    releasedAt: string | null;
  }>;
  alerts: Array<{
    id: number;
    type: string;
    details: Record<string, unknown>;
    createdAt: string;
  }>;
}

export interface EconomyOverview {
  windowHours: number;
  supply: {
    totalCash: number;
    totalBank: number;
    totalSupply: number;
    characterCount: number;
  };
  flowsByReason: Array<{
    reason: string;
    totalInflow: number;
    totalOutflow: number;
    txCount: number;
  }>;
  topEarners: Array<{
    characterId: number;
    fullName: string;
    accountId: number;
    income: number;
    txCount: number;
  }>;
  anomalies: {
    ledgerMismatches: Array<{
      characterId: number;
      fullName: string;
      kind: 'cash' | 'bank';
      balance: number;
      ledger: number;
    }>;
    incomeSpikes: Array<{
      characterId: number;
      fullName: string;
      accountId: number;
      income: number;
      threshold: number;
    }>;
  };
}

export interface AuditRecord {
  id: number;
  adminAccountId: number;
  adminLogin: string;
  action: string;
  targetAccountId: number | null;
  targetLogin: string | null;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface AnticheatAlertRecord {
  id: number;
  characterId: number | null;
  playerName: string;
  type: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export function formatMoney(value: number): string {
  return `$${value.toLocaleString('en-US')}`;
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('ru-RU', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string };
    throw new Error(body.message || `HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

export const api = {
  login: (login: string, password: string) =>
    request<{ admin: AdminPrincipal }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ login, password }),
    }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  me: () => request<{ admin: AdminPrincipal }>('/api/auth/me'),
  economy: (hours = 24) => request<EconomyOverview>(`/api/economy/overview?hours=${hours}`),
  players: (q = '', page = 1) =>
    request<{ items: PlayerSummary[]; total: number; page: number; limit: number }>(
      `/api/players?q=${encodeURIComponent(q)}&page=${page}`,
    ),
  playerDossier: (accountId: number) => request<PlayerDossier>(`/api/players/${accountId}`),
  kick: (accountId: number, reason: string) =>
    request<{ ok: boolean; queuedToGame: boolean }>(`/api/players/${accountId}/kick`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  ban: (accountId: number, hours: number, reason: string) =>
    request<{ ok: boolean; banId: number; queuedToGame: boolean }>(
      `/api/players/${accountId}/ban`,
      { method: 'POST', body: JSON.stringify({ hours, reason }) },
    ),
  jail: (accountId: number, minutes: number, reason: string) =>
    request<{ ok: boolean; queuedToGame: boolean }>(`/api/players/${accountId}/jail`, {
      method: 'POST',
      body: JSON.stringify({ minutes, reason }),
    }),
  unjail: (accountId: number) =>
    request<{ ok: boolean; queuedToGame: boolean }>(`/api/players/${accountId}/unjail`, {
      method: 'POST',
    }),
  giveMoney: (accountId: number, kind: 'cash' | 'bank', amount: number) =>
    request<{ ok: boolean; balance: { cash: number; bank: number } }>(
      `/api/players/${accountId}/givemoney`,
      { method: 'POST', body: JSON.stringify({ kind, amount }) },
    ),
  audit: (action = '', page = 1) =>
    request<{ items: AuditRecord[]; total: number }>(
      `/api/audit?action=${encodeURIComponent(action)}&page=${page}`,
    ),
  alerts: (page = 1) =>
    request<{ items: AnticheatAlertRecord[]; total: number }>(`/api/alerts?page=${page}`),
};
