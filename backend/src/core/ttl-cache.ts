/**
 * Keeps one computed value for ttlMs and lets concurrent callers share a single in-flight computation,
 * so a burst of dashboard requests triggers one expensive query instead of one per request.
 * ttlMs = 0 turns the cache off. Failures are not cached.
 */
export class TtlCache<T> {
  private value?: { at: number; data: T };
  private inFlight?: Promise<T>;

  constructor(
    private readonly ttlMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  async get(load: () => Promise<T>): Promise<T> {
    if (this.ttlMs <= 0) return load();
    if (this.value && this.now() - this.value.at < this.ttlMs) return this.value.data;
    this.inFlight ??= load()
      .then((data) => {
        this.value = { at: this.now(), data };
        return data;
      })
      .finally(() => {
        this.inFlight = undefined;
      });
    return this.inFlight;
  }
}
