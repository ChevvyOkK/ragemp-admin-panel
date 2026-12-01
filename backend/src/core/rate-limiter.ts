export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, number[]>();

  constructor(
    private readonly maxAttempts: number,
    private readonly windowMs: number,
    private readonly now: () => number = () => Date.now(),
  ) {}

  tryConsume(key: string): boolean {
    const t = this.now();
    const cutoff = t - this.windowMs;
    const timestamps = (this.buckets.get(key) ?? []).filter((ts) => ts > cutoff);
    if (timestamps.length >= this.maxAttempts) {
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
}
