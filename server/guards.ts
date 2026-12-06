// Request guards for the AI endpoint: same-origin check and a per-IP rate limit.

export type HeaderBag = Record<string, string | string[] | undefined>;

export function header(h: HeaderBag, name: string): string | undefined {
  const v = h[name] ?? h[name.toLowerCase()];
  return Array.isArray(v) ? v[0] : v;
}

/**
 * Same-origin only. Browsers send Origin on POST; it must match the Host the request came
 * in on (or an origin listed in ALLOWED_ORIGINS). Requests with no Origin fall back to
 * Sec-Fetch-Site / Referer; anything else is refused.
 */
export function isSameOrigin(h: HeaderBag, allowedOrigins: string[] = []): boolean {
  const host = header(h, 'x-forwarded-host') ?? header(h, 'host');
  const origin = header(h, 'origin');
  if (origin) {
    if (allowedOrigins.includes(origin)) return true;
    try {
      return !!host && new URL(origin).host === host;
    } catch {
      return false;
    }
  }
  const site = header(h, 'sec-fetch-site');
  if (site) return site === 'same-origin';
  const referer = header(h, 'referer');
  if (referer) {
    try {
      return !!host && new URL(referer).host === host;
    } catch {
      return false;
    }
  }
  return false;
}

/** Fixed-window-per-request sliding log, in memory. Best effort: resets on cold start. */
export class RateLimiter {
  private hits = new Map<string, number[]>();
  constructor(
    readonly limit: number,
    readonly windowMs: number,
  ) {}

  check(key: string, now: number): { ok: boolean; retryAfterSec: number } {
    const since = now - this.windowMs;
    const list = (this.hits.get(key) ?? []).filter((t) => t > since);
    if (list.length >= this.limit) {
      this.hits.set(key, list);
      return { ok: false, retryAfterSec: Math.max(1, Math.ceil((list[0] + this.windowMs - now) / 1000)) };
    }
    list.push(now);
    this.hits.set(key, list);
    if (this.hits.size > 5000) this.prune(since);
    return { ok: true, retryAfterSec: 0 };
  }

  private prune(since: number) {
    for (const [k, v] of this.hits) {
      const keep = v.filter((t) => t > since);
      if (keep.length) this.hits.set(k, keep);
      else this.hits.delete(k);
    }
  }
}

export function clientIp(h: HeaderBag, fallback = 'unknown'): string {
  const real = header(h, 'x-real-ip');
  if (real) return real.trim();
  const fwd = header(h, 'x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return fallback;
}
