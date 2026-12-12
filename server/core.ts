// Framework-agnostic AI endpoint. Hosts call handleAIRequest() with a plain request object
// and write the plain response it returns: api/ai.ts does this for Vercel, vite.config.ts
// for local development. Another host only needs a ~15-line adapter.
//
// Protections: POST only, same-origin check, input capped at MAX_INPUT_CHARS, output capped
// at MAX_OUTPUT_TOKENS, per-IP rate limit, and no logging of request or document text.

import { isAITask, MAX_AUDIO_CHARS, MAX_CHAT_INPUT_CHARS, MAX_INPUT_CHARS } from '../shared/aiContract.js';
import { clientIp, isSameOrigin, RateLimiter, type HeaderBag } from './guards.js';
import { GeminiError } from './gemini.js';
import { RUNNERS, TaskInputError, TaskOutputError } from './tasks.js';
import { authConfigured, bearerToken, verifyUser } from './auth.js';

export const DEFAULT_MODEL = 'gemini-3.8-flash';
/** Tried in order when the main model is overloaded, slow or out of quota. */
export const DEFAULT_FALLBACK_MODELS = ['gemini-3.5-flash', 'gemini-3.5-flash-lite'];
/** Stay under the browser's 25 s timeout so the client gets a real error, not an abort. */
export const SERVER_DEADLINE_MS = 22_000;

export interface AIEnv {
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  /** Comma-separated; replaces DEFAULT_FALLBACK_MODELS. */
  GEMINI_FALLBACK_MODELS?: string;
  /** Model for live voice conversations. */
  GEMINI_LIVE_MODEL?: string;
  /** Speech model for voice replies. */
  GEMINI_TTS_MODEL?: string;
  ALLOWED_ORIGINS?: string;
  /** Optional: a different Gemini base URL (a proxy, or a local mock in tests). */
  GEMINI_BASE_URL?: string;
  /** When both are set, AI tasks require a signed-in Supabase user. */
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
}

export interface AIRequest {
  method: string;
  headers: HeaderBag;
  /** Parsed JSON body, or the raw string. */
  body: unknown;
  ip?: string;
}

export interface AIResponse {
  status: number;
  headers: Record<string, string>;
  body: { ok: boolean; data?: unknown; error?: string };
}

export interface AIDeps {
  fetchImpl?: typeof fetch;
  now?: () => number;
  limiter?: RateLimiter;
  /** fetch for verifying the caller's session with Supabase Auth. */
  authFetch?: typeof fetch;
  deadlineMs?: number;
  log?: (msg: string) => void;
}

// A voice turn makes three calls (transcribe, chat, speak), so the budget allows for that.
const defaultLimiter = new RateLimiter(40, 60_000);

function reply(status: number, body: AIResponse['body'], extra: Record<string, string> = {}): AIResponse {
  return {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extra,
    },
    body,
  };
}

export async function handleAIRequest(req: AIRequest, env: AIEnv, deps: AIDeps = {}): Promise<AIResponse> {
  const log = deps.log ?? ((m: string) => console.error(m));
  if (req.method !== 'POST') return reply(405, { ok: false, error: 'Method not allowed' }, { Allow: 'POST' });

  const allowed = (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!isSameOrigin(req.headers, allowed)) return reply(403, { ok: false, error: 'Forbidden' });

  const now = (deps.now ?? Date.now)();
  const rl = (deps.limiter ?? defaultLimiter).check(req.ip ?? clientIp(req.headers), now);
  if (!rl.ok) return reply(429, { ok: false, error: 'Too many requests' }, { 'Retry-After': String(rl.retryAfterSec) });

  let body = req.body;
  if (typeof body === 'string') {
    if (body.length > MAX_AUDIO_CHARS + 4_000) return reply(413, { ok: false, error: 'Request too large' });
    try {
      body = JSON.parse(body);
    } catch {
      return reply(400, { ok: false, error: 'Invalid JSON' });
    }
  }
  if (!body || typeof body !== 'object') return reply(400, { ok: false, error: 'Invalid request' });
  const { task, input } = body as { task?: unknown; input?: unknown };
  if (!isAITask(task)) return reply(400, { ok: false, error: 'Unknown task' });
  // Voice clips get their own, larger cap (checked again by the transcribe task). Chat and Ask
  // send the workspace data with the question, which is larger than one document.
  const cap = task === 'transcribe' ? MAX_AUDIO_CHARS + 2_000 : task === 'chat' || task === 'ask' ? MAX_CHAT_INPUT_CHARS : MAX_INPUT_CHARS;
  if (JSON.stringify(input ?? {}).length > cap) {
    return reply(413, { ok: false, error: `Input over ${cap} characters` });
  }

  const model = env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
  if (task === 'ping') return reply(200, { ok: true, data: { live: !!env.GEMINI_API_KEY, model } });
  if (authConfigured(env)) {
    const token = bearerToken(req.headers);
    if (!token || !(await verifyUser(token, env, { fetchImpl: deps.authFetch, now }))) {
      return reply(401, { ok: false, error: 'Sign in to use AI features' }, { 'WWW-Authenticate': 'Bearer' });
    }
  }
  if (!env.GEMINI_API_KEY) return reply(503, { ok: false, error: 'AI is not configured' });

  const runner = RUNNERS[task];
  if (!runner) return reply(400, { ok: false, error: 'Task not available' });

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), deps.deadlineMs ?? SERVER_DEADLINE_MS);
  const started = now;
  try {
    const data = await runner(input, {
      apiKey: env.GEMINI_API_KEY,
      model,
      fallbackModels: env.GEMINI_FALLBACK_MODELS?.trim() ? env.GEMINI_FALLBACK_MODELS.split(',').map((s) => s.trim()).filter(Boolean) : DEFAULT_FALLBACK_MODELS,
      liveModel: env.GEMINI_LIVE_MODEL?.trim() || undefined,
      signal: ctrl.signal,
      fetchImpl: deps.fetchImpl,
      baseUrl: env.GEMINI_BASE_URL?.trim() || undefined,
      ttsModel: env.GEMINI_TTS_MODEL?.trim() || undefined,
    });
    return reply(200, { ok: true, data });
  } catch (err) {
    // Log the task and an error code only: never the input, the document or the model output.
    const ms = (deps.now ?? Date.now)() - started;
    if (ctrl.signal.aborted) {
      log(`[ai] task=${task} error=timeout ms=${ms}`);
      return reply(504, { ok: false, error: 'AI timed out' });
    }
    if (err instanceof TaskInputError) return reply(400, { ok: false, error: err.message });
    if (err instanceof GeminiError) {
      log(`[ai] task=${task} error=upstream code=${err.code} status=${err.status} ms=${ms}`);
      // Pass Google's status name (an enum such as PERMISSION_DENIED, never its message) so a
      // failure can be diagnosed from the browser. 429 and 503 keep their status: the client retries those.
      const code = /^[A-Z0-9_]{1,40}$/.test(err.code) ? err.code : `HTTP_${err.status}`;
      const status = err.status === 429 || err.status === 503 ? err.status : 502;
      return reply(status, { ok: false, error: `AI request failed (${code})` });
    }
    // fetch() rejects with a TypeError when the AI host can't be reached (DNS, refused, reset).
    if (err instanceof TypeError && /fetch failed|network|ECONNREFUSED|ENOTFOUND/i.test(`${err.message} ${String((err as { cause?: unknown }).cause ?? '')}`)) {
      log(`[ai] task=${task} error=unreachable ms=${ms}`);
      return reply(502, { ok: false, error: 'AI service unreachable' });
    }
    if (err instanceof TaskOutputError) {
      log(`[ai] task=${task} error=bad_output reason="${err.message}" ms=${ms}`);
      return reply(502, { ok: false, error: 'AI returned an unusable answer' });
    }
    log(`[ai] task=${task} error=internal name=${err instanceof Error ? err.name : 'unknown'} ms=${ms}`);
    return reply(500, { ok: false, error: 'Internal error' });
  } finally {
    clearTimeout(timer);
  }
}
