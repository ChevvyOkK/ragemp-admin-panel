import { describe, expect, it } from 'vitest';
import { parseConfig } from '../../src/core/config.js';

const SECRET = 'a-unique-production-secret-of-32-chars-or-more';

describe('parseConfig', () => {
  it('applies development defaults', () => {
    const config = parseConfig({});
    expect(config.NODE_ENV).toBe('development');
    expect(config.TRUST_PROXY).toBe(0);
  });

  it('refuses the placeholder JWT secret in production', () => {
    expect(() => parseConfig({ NODE_ENV: 'production' })).toThrow(/JWT_SECRET/);
    expect(() =>
      parseConfig({
        NODE_ENV: 'production',
        JWT_SECRET: 'change-this-dev-secret-at-least-32-chars',
      }),
    ).toThrow(/JWT_SECRET/);
  });

  it('accepts an explicit secret in production', () => {
    expect(parseConfig({ NODE_ENV: 'production', JWT_SECRET: SECRET }).NODE_ENV).toBe('production');
  });

  it('rejects an out-of-range proxy hop count', () => {
    expect(() => parseConfig({ TRUST_PROXY: '99' })).toThrow();
  });
});
