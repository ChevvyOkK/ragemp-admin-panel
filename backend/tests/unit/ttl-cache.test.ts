import { describe, expect, it, vi } from 'vitest';
import { TtlCache } from '../../src/core/ttl-cache.js';

describe('TtlCache', () => {
  it('reuses the value until the ttl passes, then reloads', async () => {
    let clock = 0;
    let loads = 0;
    const load = vi.fn(async () => ++loads);
    const cache = new TtlCache<number>(1000, () => clock);

    expect(await cache.get(load)).toBe(1);
    clock = 999;
    expect(await cache.get(load)).toBe(1);
    expect(load).toHaveBeenCalledTimes(1);
    clock = 1000;
    expect(await cache.get(load)).toBe(2);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('lets concurrent callers share one load', async () => {
    let release!: (n: number) => void;
    const load = vi.fn(() => new Promise<number>((resolve) => (release = resolve)));
    const cache = new TtlCache<number>(1000);
    const calls = [cache.get(load), cache.get(load), cache.get(load)];
    release(7);
    expect(await Promise.all(calls)).toEqual([7, 7, 7]);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('is off with ttl 0 and does not cache failures', async () => {
    const off = new TtlCache<number>(0);
    const load = vi.fn(async () => 1);
    await off.get(load);
    await off.get(load);
    expect(load).toHaveBeenCalledTimes(2);

    const cache = new TtlCache<number>(1000);
    await expect(cache.get(async () => Promise.reject(new Error('db down')))).rejects.toThrow(
      'db down',
    );
    expect(await cache.get(async () => 5)).toBe(5);
  });
});
