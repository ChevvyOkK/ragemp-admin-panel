import { describe, expect, it } from 'vitest';
import { SlidingWindowRateLimiter } from '../../src/core/rate-limiter.js';

describe('SlidingWindowRateLimiter', () => {
  it('blocks after the ceiling and recovers when the window slides', () => {
    let now = 0;
    const limiter = new SlidingWindowRateLimiter(2, 1000, () => now);
    expect(limiter.tryConsume('k')).toBe(true);
    expect(limiter.tryConsume('k')).toBe(true);
    expect(limiter.tryConsume('k')).toBe(false);
    now = 1001;
    expect(limiter.tryConsume('k')).toBe(true);
  });

  it('accepts a per-call ceiling', () => {
    const limiter = new SlidingWindowRateLimiter(1, 1000, () => 0);
    expect(limiter.tryConsume('ip', 3)).toBe(true);
    expect(limiter.tryConsume('ip', 3)).toBe(true);
    expect(limiter.tryConsume('ip', 3)).toBe(true);
    expect(limiter.tryConsume('ip', 3)).toBe(false);
  });

  it('evicts expired keys so random keys cannot grow memory without bound', () => {
    let now = 0;
    const limiter = new SlidingWindowRateLimiter(5, 1000, () => now);
    for (let i = 0; i < 100; i++) limiter.tryConsume(`spray-${i}`);
    expect(limiter.size).toBe(100);
    now = 5000;
    limiter.tryConsume('fresh');
    expect(limiter.size).toBe(1);
  });
});
