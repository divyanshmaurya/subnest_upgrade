// The one client function every feature uses to reach the AI: askAI({ task, input }).
// It calls POST /api/ai with the signed-in user's session token. A 429 or a timeout is retried
// after 1 s and then 3 s (at most twice), and no call blocks for more than about 12 s in all (25 s
// for chat, Ask and voice, whose answers take several steps); after that it returns the built-in
// result (the rule-based parser or a scripted answer) with a short note. Identical requests are answered once per session.
// The status badge comes from a real one-line request after sign-in, cached for 10 minutes.

import { useSyncExternalStore } from 'react';
import { CLIENT_TIMEOUT_MS, type AITask, type TaskInput, type TaskOutput } from '../../shared/aiContract';
import { getFallback } from './fallbacks';

export type AIStatus = 'checking' | 'live' | 'unavailable';

interface ModeState {
  status: AIStatus;
  model: string | null;
}

/** /api/ai on Vercel and in development; the Lambda function URL on AWS (set at build time). */
const AI_URL = (import.meta.env.VITE_AI_URL as string | undefined)?.trim() || '/api/ai';

/** The whole wait for one askAI call, retries included. */
export const AI_TOTAL_BUDGET_MS = 12_000;
/** Conversation tasks take several model steps, and the server switches models inside this time. */
const LONG_TASKS: ReadonlySet<AITask> = new Set(['chat', 'ask', 'transcribe', 'speak']);
const budgetOf = (task: AITask) => (LONG_TASKS.has(task) ? CLIENT_TIMEOUT_MS : AI_TOTAL_BUDGET_MS);
/** Pauses before the first and second retry. */
export const AI_RETRY_DELAYS_MS = [1000, 3000];
/** How long a status check holds. */
export const AI_STATUS_TTL_MS = 10 * 60_000;
/** "Unavailable" is checked again sooner: the server's model cool-down is two minutes. */
export const AI_UNAVAILABLE_TTL_MS = 2 * 60_000;
const STATUS_KEY = 'subnest.aiStatus';

let state: ModeState = { status: 'checking', model: null };
const listeners = new Set<() => void>();
let pingPromise: Promise<void> | null = null;
let tokenGetter: () => Promise<string | null> = async () => null;

/** Set by the auth layer: returns the current session's access token. */
export function setAuthTokenGetter(fn: () => Promise<string | null>) {
  tokenGetter = fn;
}

function setState(patch: Partial<ModeState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function useAIMode(): ModeState & { isLive: boolean } {
  const s = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
  return { ...s, isLive: s.status === 'live' };
}

let sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Tests only: skip the real pauses. */
export function __setSleep(fn: (ms: number) => Promise<void>) {
  sleep = fn;
}

let memStatus: { status: AIStatus; model: string | null; at: number } | null = null;

function saveStatus(status: AIStatus, model: string | null) {
  setState({ status, model });
  memStatus = { status, model, at: Date.now() };
  try {
    localStorage.setItem(STATUS_KEY, JSON.stringify({ status, model, at: Date.now() }));
  } catch {
    /* private mode */
  }
}

function cachedStatus(): ModeState | null {
  let c = memStatus;
  try {
    c = (JSON.parse(localStorage.getItem(STATUS_KEY) ?? 'null') as typeof memStatus) ?? memStatus;
  } catch {
    /* no storage */
  }
  if (c && (c.status === 'live' || c.status === 'unavailable') && Date.now() - c.at < (c.status === 'live' ? AI_STATUS_TTL_MS : AI_UNAVAILABLE_TTL_MS)) return { status: c.status, model: c.model };
  return null;
}

/**
 * After sign-in: is live AI configured and answering? A configured key is not enough (a
 * free-tier key answers 429), so this sends one tiny real request (a two-word search, never
 * document text). The answer is cached for 10 minutes.
 */
export function checkLiveAI(): Promise<void> {
  const cached = cachedStatus();
  if (cached) {
    if (state.status !== cached.status || state.model !== cached.model) setState(cached);
    return Promise.resolve();
  }
  pingPromise ??= (async () => {
    try {
      const out = await callApi('ping', {}, 6000);
      if (!out.live) return saveStatus('unavailable', out.model || null);
      await callApi('parseBuildingQuery', { text: 'office midtown', context: { submarkets: ['Midtown'] } }, 8000);
      saveStatus('live', out.model || null);
    } catch {
      saveStatus('unavailable', null);
    } finally {
      pingPromise = null;
    }
  })();
  return pingPromise;
}

export class AIUnavailableError extends Error {}

export interface AIResult<T> {
  data: T;
  mode: 'live' | 'fallback';
  note?: string;
}

class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function callApi<K extends AITask>(task: K, input: TaskInput<K>, timeoutMs: number): Promise<TaskOutput<K>> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const token = await tokenGetter().catch(() => null);
    const res = await fetch(AI_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ task, input }),
      signal: ctrl.signal,
    });
    const type = res.headers.get('content-type') ?? '';
    if (!type.includes('application/json')) throw new ApiError('AI endpoint not available', res.status);
    const body = (await res.json()) as { ok?: boolean; data?: TaskOutput<K>; error?: string };
    if (!res.ok || !body.ok || body.data === undefined) throw new ApiError(body.error ?? `HTTP ${res.status}`, res.status);
    return body.data;
  } finally {
    clearTimeout(timer);
  }
}


function retryable(err: unknown): boolean {
  if (err instanceof Error && err.name === 'AbortError') return true;
  return err instanceof ApiError && (err.status === 429 || err.status === 504 || err.status === 503);
}

/** One live call: retries a 429 or timeout after 1 s, then 3 s, all within the task's budget. */
async function callWithRetry<K extends AITask>(task: K, input: TaskInput<K>): Promise<TaskOutput<K>> {
  const deadline = Date.now() + budgetOf(task);
  for (let attempt = 0; ; attempt++) {
    const left = deadline - Date.now();
    try {
      return await callApi(task, input, Math.min(CLIENT_TIMEOUT_MS, left));
    } catch (err) {
      const pause = AI_RETRY_DELAYS_MS[attempt];
      if (!retryable(err) || pause === undefined || deadline - Date.now() - pause < 1500) throw err;
      await sleep(pause);
    }
  }
}

/** Identical requests in this session (same task and input) share one live answer. */
const sessionCache = new Map<string, Promise<unknown>>();

export function __clearAICache() {
  sessionCache.clear();
  pingPromise = null;
  memStatus = null;
  state = { status: 'checking', model: null };
}

export async function askAI<K extends AITask>({ task, input }: { task: K; input: TaskInput<K> }): Promise<AIResult<TaskOutput<K>>> {
  await checkLiveAI();
  let reason = 'is not configured';
  // A person waiting in the chat always gets a real attempt, even while the badge says limited.
  if (state.status === 'live' || task === 'chat') {
    const key = `${task}:${JSON.stringify(input)}`;
    let p = sessionCache.get(key) as Promise<TaskOutput<K>> | undefined;
    if (!p) {
      p = state.status === 'live' ? callWithRetry(task, input) : callApi(task, input, CLIENT_TIMEOUT_MS);
      // A live voice token works once, so it is never reused.
      if (task !== 'liveToken') sessionCache.set(key, p);
      p.catch(() => sessionCache.delete(key));
    }
    try {
      const data = await p;
      if (state.status !== 'live') saveStatus('live', state.model);
      return { data, mode: 'live' };
    } catch (err) {
      reason = err instanceof Error && err.name === 'AbortError' ? 'timed out' : err instanceof ApiError && err.status === 401 ? 'needs you to sign in again' : 'is unavailable';
      // Still refused after the retries: say so on the badge, and use built-in answers for two
      // minutes. One slow answer is not an outage, so a timeout changes nothing.
      if (err instanceof ApiError && (err.status === 429 || err.status === 503) && task !== 'liveToken') saveStatus('unavailable', state.model);
      // A built-in chat answer would hide the one thing the user can fix.
      if (task === 'chat' && err instanceof ApiError && err.status === 401) throw new AIUnavailableError('Your session has expired. Sign in again to keep chatting.');
    }
  }
  const fb = getFallback(task, input);
  if (fb) return { data: fb.data, mode: 'fallback', note: `AI limited — showing ${fb.note ?? 'the built-in result'}` };
  throw new AIUnavailableError(`The AI service ${reason} right now. Try again in a minute.`);
}
