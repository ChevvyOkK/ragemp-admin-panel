import { describe, expect, it } from 'vitest';
import { resolveSeedCredentials } from '../../src/db/seed-credentials.js';

describe('resolveSeedCredentials', () => {
  it('generates a random password instead of a hardcoded default', () => {
    const a = resolveSeedCredentials({});
    const b = resolveSeedCredentials({});
    expect(a.generated).toBe(true);
    expect(a.password).not.toBe('Admin12345!');
    expect(a.password).not.toBe(b.password);
    expect(a.password.length).toBeGreaterThanOrEqual(16);
  });

  it('uses the provided password and login', () => {
    expect(
      resolveSeedCredentials({
        SEED_ADMIN_LOGIN: 'boss',
        SEED_ADMIN_PASSWORD: 'long-enough-pass',
        SEED_ADMIN_LEVEL: '2',
      }),
    ).toEqual({ login: 'boss', password: 'long-enough-pass', level: 2, generated: false });
  });

  it('rejects weak passwords and invalid levels', () => {
    expect(() => resolveSeedCredentials({ SEED_ADMIN_PASSWORD: 'short' })).toThrow();
    expect(() => resolveSeedCredentials({ SEED_ADMIN_LEVEL: '9' })).toThrow();
    expect(() => resolveSeedCredentials({ SEED_ADMIN_LEVEL: 'x' })).toThrow();
  });
});
