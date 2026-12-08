// The one client function every feature uses to reach the AI: askAI({ task, input }).
// It calls POST /api/ai (25 s timeout) with the signed-in user's session token. If the
// endpoint is missing, slow or fails, it returns the built-in result (the rule-based parser,
// or the prepared result for the bundled sample) with a short "AI unavailable" note.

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

/** Ask the server whether live AI is configured. Never sends document text. */
export function checkLiveAI(): Promise<void> {
  pingPromise ??= (async () => {
    try {
      const out = await callApi('ping', {}, 6000);
      setState({ status: out.live ? 'live' : 'unavailable', model: out.model || null });
    } catch {
      setState({ status: 'unavailable', model: null });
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


export async function askAI<K extends AITask>({ task, input }: { task: K; input: TaskInput<K> }): Promise<AIResult<TaskOutput<K>>> {
  await checkLiveAI();
  let reason = 'is not configured';
  if (state.status === 'live') {
    try {
      return { data: await callApi(task, input, CLIENT_TIMEOUT_MS), mode: 'live' };
    } catch (err) {
      reason = err instanceof Error && err.name === 'AbortError' ? 'timed out' : err instanceof ApiError && err.status === 401 ? 'needs you to sign in again' : 'is unavailable';
    }
  }
  const fb = getFallback(task, input);
  if (fb) return { data: fb.data, mode: 'fallback', note: `AI unavailable — showing ${fb.note ?? 'the built-in result'}` };
  throw new AIUnavailableError(`The AI service ${reason} right now. Try again in a minute.`);
}
