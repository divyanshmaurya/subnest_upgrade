// Who is calling /api/ai. When Supabase is configured every AI task (except the ping that
// reports whether AI is available) needs a signed-in user: the browser sends the session's
// access token, and Supabase Auth confirms it. Confirmed tokens are cached for a minute so
// a voice turn (three calls) costs one check.

import type { HeaderBag } from './guards.js';

export interface AuthEnv {
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
}

const CACHE_MS = 60_000;
const cache = new Map<string, { userId: string; until: number }>();

export function authConfigured(env: AuthEnv): boolean {
  return !!(env.SUPABASE_URL?.trim() && env.SUPABASE_ANON_KEY?.trim());
}

export function bearerToken(headers: HeaderBag): string | null {
  const raw = headers['authorization'] ?? headers['Authorization'];
  const v = Array.isArray(raw) ? raw[0] : raw;
  const m = /^Bearer\s+([A-Za-z0-9._~+/=-]{20,4096})$/.exec(v?.trim() ?? '');
  return m ? m[1] : null;
}

/** The user id for a valid session token, or null. */
export async function verifyUser(token: string, env: AuthEnv, opts: { fetchImpl?: typeof fetch; now?: number } = {}): Promise<string | null> {
  const now = opts.now ?? Date.now();
  const hit = cache.get(token);
  if (hit && hit.until > now) return hit.userId;
  const url = env.SUPABASE_URL!.trim().replace(/\/+$/, '');
  try {
    const res = await (opts.fetchImpl ?? fetch)(`${url}/auth/v1/user`, {
      headers: { apikey: env.SUPABASE_ANON_KEY!.trim(), Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) return null;
    const user = (await res.json()) as { id?: unknown };
    if (typeof user.id !== 'string' || !user.id) return null;
    if (cache.size > 5_000) cache.clear();
    cache.set(token, { userId: user.id, until: now + CACHE_MS });
    return user.id;
  } catch {
    return null;
  }
}
