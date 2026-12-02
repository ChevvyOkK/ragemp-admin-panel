import type { Page, Route } from '@playwright/test';

export const CHIEF = { accountId: 1, login: 'chief', adminLevel: 3 };

const iso = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();

export const economy = {
  windowHours: 24,
  supply: {
    totalCash: 1_284_300,
    totalBank: 9_742_050,
    totalSupply: 11_026_350,
    characterCount: 214,
  },
  flowsByReason: [
    { reason: 'job_courier', totalInflow: 412_800, totalOutflow: 0, txCount: 318 },
    { reason: 'admin_give', totalInflow: 150_000, totalOutflow: 0, txCount: 3 },
    { reason: 'shop_purchase', totalInflow: 0, totalOutflow: 287_450, txCount: 402 },
    { reason: 'transfer_in', totalInflow: 96_200, totalOutflow: 0, txCount: 57 },
  ],
  topEarners: [
    { characterId: 17, accountId: 31, fullName: 'Carlos Reyes', income: 158_400, txCount: 14 },
    { characterId: 4, accountId: 9, fullName: 'Marta Vance', income: 61_900, txCount: 41 },
    { characterId: 52, accountId: 70, fullName: 'Tony Bell', income: 33_250, txCount: 27 },
  ],
  anomalies: {
    ledgerMismatches: [
      { characterId: 88, fullName: 'Ivan Petrov', kind: 'cash', balance: 99_999, ledger: 1_000 },
    ],
    incomeSpikes: [
      {
        characterId: 17,
        accountId: 31,
        fullName: 'Carlos Reyes',
        income: 158_400,
        threshold: 100_000,
      },
    ],
  },
};

const baseCharacter = {
  id: 17,
  firstName: 'Carlos',
  lastName: 'Reyes',
  cash: 18_450,
  bank: 240_900,
  health: 100,
};

type ActiveBan = { id: number; reason: string; expiresAt: string | null } | null;

export const playerSummary = {
  accountId: 31,
  login: 'vagos_kid',
  adminLevel: 0,
  discordTag: 'kid#0001',
  createdAt: iso(60 * 24 * 40),
  lastLoginAt: iso(35),
  character: baseCharacter,
  activeJail: null,
};

export function dossier(activeBan: ActiveBan) {
  return {
    ...playerSummary,
    activeBan,
    character: {
      ...baseCharacter,
      gender: 'male',
      posX: -1037.2,
      posY: -2737.9,
      posZ: 20.2,
      createdAt: iso(60 * 24 * 40),
    },
    inventory: [
      { slot: 0, itemKey: 'water', quantity: 3 },
      { slot: 1, itemKey: 'phone', quantity: 1 },
      { slot: 4, itemKey: 'bandage', quantity: 5 },
    ],
    transactions: [
      {
        id: 903,
        kind: 'bank',
        amount: 150_000,
        balanceAfter: 240_900,
        reason: 'admin_give',
        counterpartyCharacterId: null,
        createdAt: iso(120),
      },
      {
        id: 877,
        kind: 'cash',
        amount: 2_400,
        balanceAfter: 18_450,
        reason: 'job_courier',
        counterpartyCharacterId: null,
        createdAt: iso(300),
      },
      {
        id: 860,
        kind: 'cash',
        amount: -650,
        balanceAfter: 16_050,
        reason: 'shop_purchase',
        counterpartyCharacterId: null,
        createdAt: iso(420),
      },
    ],
    bans: activeBan
      ? [
          {
            id: activeBan.id,
            reason: activeBan.reason,
            adminLogin: 'chief',
            createdAt: iso(0),
            expiresAt: activeBan.expiresAt,
          },
        ]
      : [],
    jails: [],
    alerts: [{ id: 12, type: 'teleport', details: { distance: 812 }, createdAt: iso(600) }],
  };
}

export interface MockState {
  loggedIn: boolean;
  bans: Array<{ hours: number; reason: string }>;
  searches: string[];
}

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

/** Stateful stand-in for the NestJS API: login flips the session, ban makes the dossier show an active ban. */
export async function mockApi(page: Page): Promise<MockState> {
  const state: MockState = { loggedIn: false, bans: [], searches: [] };
  let activeBan: ActiveBan = null;

  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const method = req.method();

    if (path === '/api/auth/me') {
      return state.loggedIn
        ? json(route, { admin: CHIEF })
        : json(route, { message: 'Missing authentication token' }, 401);
    }
    if (path === '/api/auth/login' && method === 'POST') {
      const body = req.postDataJSON() as { login: string; password: string };
      if (body.login === 'chief' && body.password === 'correct-horse') {
        state.loggedIn = true;
        return json(route, { admin: CHIEF });
      }
      return json(route, { message: 'Invalid credentials' }, 401);
    }
    if (!state.loggedIn) return json(route, { message: 'Missing authentication token' }, 401);

    if (path === '/api/economy/overview') return json(route, economy);
    if (path === '/api/players' && method === 'GET') {
      const q = url.searchParams.get('q') ?? '';
      state.searches.push(q);
      const hit = q === '' || 'carlos reyes vagos_kid'.includes(q.toLowerCase());
      return json(route, {
        items: hit ? [{ ...playerSummary, activeBan }] : [],
        total: hit ? 1 : 0,
        page: 1,
        limit: 20,
      });
    }
    if (path === '/api/players/31' && method === 'GET') return json(route, dossier(activeBan));
    if (path === '/api/players/31/ban' && method === 'POST') {
      const body = req.postDataJSON() as { hours: number; reason: string };
      state.bans.push(body);
      activeBan = {
        id: 5,
        reason: body.reason,
        expiresAt: new Date(Date.now() + body.hours * 3_600_000).toISOString(),
      };
      return json(
        route,
        { ok: true, banId: 5, expiresAt: activeBan.expiresAt, queuedToGame: true },
        201,
      );
    }
    return json(route, { message: 'Not mocked: ' + method + ' ' + path }, 404);
  });

  return state;
}
