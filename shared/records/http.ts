/**
 * Small HTTP layer for the records sync: a concurrency limiter, a minimum spacing between
 * requests, backoff on 429 and 5xx, request counting per host group, and an optional
 * raw-response cache (the CLI passes a folder cache; the Lambda can pass none).
 */

export type FetchLike = (url: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}>;

/** Raw-response cache. Keys are opaque strings; values are response bodies. */
export interface ResponseCache {
  get(key: string): Promise<string | null>;
  set(key: string, body: string): Promise<void>;
}

export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly url: string,
  ) {
    super(message);
  }
}

export class BudgetExceeded extends Error {}

export interface LimiterOptions {
  /** Requests in flight at once. */
  concurrency: number;
  /** Minimum milliseconds between request starts (5 req/s = 200). */
  minSpacingMs?: number;
}

/** A FIFO limiter: at most `concurrency` tasks at once, starts spaced by `minSpacingMs`. */
export class Limiter {
  private active = 0;
  private queue: (() => void)[] = [];
  private lastStart = 0;
  constructor(private readonly opts: LimiterOptions) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await task();
    } finally {
      this.active--;
      const next = this.queue.shift();
      if (next) next();
    }
  }

  private async acquire(): Promise<void> {
    if (this.active >= this.opts.concurrency) await new Promise<void>((resolve) => this.queue.push(resolve));
    this.active++;
    const spacing = this.opts.minSpacingMs ?? 0;
    if (spacing > 0) {
      const wait = this.lastStart + spacing - Date.now();
      this.lastStart = Math.max(Date.now(), this.lastStart + spacing);
      if (wait > 0) await sleep(wait);
    }
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface HttpClientOptions {
  fetchImpl: FetchLike;
  limiter: Limiter;
  headers?: Record<string, string>;
  cache?: ResponseCache | null;
  /** Hard cap on network requests (cache hits are free). */
  maxRequests?: number;
  /** Attempts per request, including the first. */
  attempts?: number;
  /** Per-attempt timeout. */
  timeoutMs?: number;
  /** Base backoff; doubles each retry. Tests set 0. */
  backoffMs?: number;
}

export class HttpClient {
  requests = 0;
  cacheHits = 0;
  constructor(readonly opts: HttpClientOptions) {}

  /**
   * GET a URL as text. `cacheKey` (when given and a cache is set) makes a re-run free; pass a key
   * that changes when the publisher's data changes.
   */
  async getText(url: string, opts: { cacheKey?: string | null; timeoutMs?: number; headers?: Record<string, string>; attempts?: number; retryTimeouts?: boolean } = {}): Promise<string> {
    const cache = this.opts.cache;
    if (cache && opts.cacheKey) {
      const hit = await cache.get(opts.cacheKey);
      if (hit != null) {
        this.cacheHits++;
        return hit;
      }
    }
    const attempts = opts.attempts ?? this.opts.attempts ?? 5;
    const backoff = this.opts.backoffMs ?? 2000;
    let lastErr: unknown = null;
    for (let i = 0; i < attempts; i++) {
      if (this.opts.maxRequests != null && this.requests >= this.opts.maxRequests) {
        throw new BudgetExceeded(`request budget of ${this.opts.maxRequests} reached`);
      }
      try {
        const body = await this.opts.limiter.run(async () => {
          this.requests++;
          const ctl = new AbortController();
          const timer = setTimeout(() => ctl.abort(), opts.timeoutMs ?? this.opts.timeoutMs ?? 120_000);
          try {
            const res = await this.opts.fetchImpl(url, { headers: { ...this.opts.headers, ...opts.headers }, signal: ctl.signal });
            const text = await res.text();
            if (!res.ok) throw new HttpError(`HTTP ${res.status}: ${text.slice(0, 200)}`, res.status, url);
            // Socrata sometimes answers 200 with an error body under load.
            if (/^\s*\{\s*"message"\s*:\s*"Service unavailable"/.test(text)) throw new HttpError('Service unavailable', 503, url);
            return text;
          } finally {
            clearTimeout(timer);
          }
        });
        if (cache && opts.cacheKey) await cache.set(opts.cacheKey, body);
        return body;
      } catch (err) {
        lastErr = err;
        const status = err instanceof HttpError ? err.status : 0;
        const timedOut = err instanceof Error && err.name === 'AbortError';
        const retryable = (status === 0 && (!timedOut || opts.retryTimeouts !== false)) || status === 429 || status >= 500;
        if (!retryable || i === attempts - 1) break;
        await sleep(Math.min(60_000, backoff * 2 ** i));
      }
    }
    if (lastErr instanceof Error) throw lastErr;
    throw new Error(String(lastErr));
  }

  async getJson<T>(url: string, opts: { cacheKey?: string | null; timeoutMs?: number; headers?: Record<string, string>; attempts?: number; retryTimeouts?: boolean } = {}): Promise<T> {
    const text = await this.getText(url, opts);
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new Error(`Not JSON from ${url}: ${text.slice(0, 120)}`);
    }
  }
}
