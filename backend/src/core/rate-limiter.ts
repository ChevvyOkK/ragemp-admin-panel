export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, number[]>();
  private lastPrune = 0;

  constructor(
    private readonly maxAttempts: number,
    private readonly windowMs: number,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** `maxAttempts` can be overridden per call so one limiter can hold buckets with different ceilings. */
  tryConsume(key: string, maxAttempts: number = this.maxAttempts): boolean {
    const t = this.now();
    this.pruneExpired(t);
    const cutoff = t - this.windowMs;
    const timestamps = (this.buckets.get(key) ?? []).filter((ts) => ts > cutoff);
    if (timestamps.length >= maxAttempts) {
      this.buckets.set(key, timestamps);
      return false;
    }
    timestamps.push(t);
    this.buckets.set(key, timestamps);
    return true;
  }

  reset(key: string): void {
    this.buckets.delete(key);
  }

  get size(): number {
    return this.buckets.size;
  }

  // Without eviction every unique key (e.g. random logins) would stay in memory forever.
  private pruneExpired(t: number): void {
    if (t - this.lastPrune < this.windowMs) return;
    this.lastPrune = t;
    const cutoff = t - this.windowMs;
    for (const [key, timestamps] of this.buckets) {
      if (timestamps.every((ts) => ts <= cutoff)) this.buckets.delete(key);
    }
  }
}
