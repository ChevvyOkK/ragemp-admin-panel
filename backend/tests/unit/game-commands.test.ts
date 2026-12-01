import { describe, expect, it } from 'vitest';
import { adminGameCommandSchema, buildGameCommand } from '../../src/contract/game-commands.js';

describe('game command contract', () => {
  const fixedId = '11111111-1111-4111-8111-111111111111';
  const fixedAt = new Date('2026-12-01T00:00:00.000Z');

  it('builds and validates admin.kick, admin.ban, admin.jail, admin.unjail envelopes', () => {
    const kick = buildGameCommand(
      'admin.kick',
      { accountId: 42, adminLogin: 'chief', reason: 'AFK in spawn' },
      fixedId,
      fixedAt,
    );
    expect(adminGameCommandSchema.parse(kick)).toEqual({
      id: fixedId,
      type: 'admin.kick',
      at: '2026-12-01T00:00:00.000Z',
      payload: { accountId: 42, adminLogin: 'chief', reason: 'AFK in spawn' },
    });

    const ban = buildGameCommand(
      'admin.ban',
      { accountId: 42, adminLogin: 'chief', reason: 'Cheats', expiresAt: null },
      fixedId,
      fixedAt,
    );
    expect(ban.payload.expiresAt).toBeNull();

    const jail = buildGameCommand(
      'admin.jail',
      { accountId: 42, characterId: 7, adminLogin: 'mod', minutes: 30, reason: 'DM' },
      fixedId,
      fixedAt,
    );
    expect(jail.payload.minutes).toBe(30);

    const unjail = buildGameCommand(
      'admin.unjail',
      { accountId: 42, characterId: 7, adminLogin: 'mod' },
      fixedId,
      fixedAt,
    );
    expect(unjail.type).toBe('admin.unjail');
  });

  it('rejects out-of-range jail minutes and invalid account ids', () => {
    expect(() =>
      buildGameCommand('admin.jail', {
        accountId: 0,
        characterId: 1,
        adminLogin: 'mod',
        minutes: 30,
        reason: 'DM',
      }),
    ).toThrow();

    expect(() =>
      buildGameCommand('admin.jail', {
        accountId: 1,
        characterId: 1,
        adminLogin: 'mod',
        minutes: 9999,
        reason: 'DM',
      }),
    ).toThrow();
  });
});
