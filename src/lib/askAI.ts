// The one client function every feature uses to reach the AI: askAI({ task, input }).
// It calls POST /api/ai (25 s timeout). If the endpoint is missing, slow or fails — or the
// presenter switched to Demo mode — it returns the bundled/scripted result instead, with a note.

import { useSyncExternalStore } from 'react';
import { CLIENT_TIMEOUT_MS, type AITask, type TaskInput, type TaskOutput } from '../../shared/aiContract';
import { getFallback } from './fallbacks';

export type AIStatus = 'checking' | 'live' | 'unavailable';

interface ModeState {
  status: AIStatus;
  model: string | null;
  /** Presenter switched to Demo mode even though live AI is available. */
  preferDemo: boolean;
}

let state: ModeState = { status: 'checking', model: null, preferDemo: readPreferDemo() };
const listeners = new Set<() => void>();
let pingPromise: Promise<void> | null = null;

function readPreferDemo(): boolean {
  try {
    return localStorage.getItem('subnest.preferDemo') === '1';
  } catch {
    return false;
  }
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
  return { ...s, isLive: s.status === 'live' && !s.preferDemo };
}

export function setPreferDemo(v: boolean) {
  try {
    localStorage.setItem('subnest.preferDemo', v ? '1' : '0');
  } catch {
    /* private mode */
  }
  setState({ preferDemo: v });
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
    const res = await fetch('/api/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function askAI<K extends AITask>({ task, input }: { task: K; input: TaskInput<K> }): Promise<AIResult<TaskOutput<K>>> {
  await checkLiveAI();
  const live = state.status === 'live' && !state.preferDemo;
  if (live) {
    try {
      return { data: await callApi(task, input, CLIENT_TIMEOUT_MS), mode: 'live' };
    } catch (err) {
      const fb = getFallback(task, input);
      if (fb) return { data: fb.data, mode: 'fallback', note: `Live AI unavailable — showing ${fb.note ?? 'sample result'}` };
      const reason = err instanceof Error && err.name === 'AbortError' ? 'timed out' : 'failed';
      throw new AIUnavailableError(`Live AI ${reason}, and there is no sample result for this input.`);
    }
  }
  // Demo mode: a short pause so loading states are visible, then the scripted result.
  await sleep(450);
  const fb = getFallback(task, input);
  if (fb) return { data: fb.data, mode: 'fallback', note: `Demo mode — showing ${fb.note ?? 'sample result'}` };
  throw new AIUnavailableError('This input needs live AI. In Demo mode only the sample data has prepared results.');
}
