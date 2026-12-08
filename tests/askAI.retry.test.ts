import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __clearAICache, __setSleep, AI_RETRY_DELAYS_MS, askAI } from '../src/lib/askAI';

type Reply = { status: number; body: unknown };
const json = (r: Reply) => new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json' } });
const ok = (data: unknown): Reply => ({ status: 200, body: { ok: true, data } });
const busy: Reply = { status: 429, body: { ok: false, error: 'AI request failed' } };
const parse = { query: { classes: ['office'], submarkets: [] }, summary: 'office' };

/** Fake /api/ai: ping says configured, the status probe succeeds, then `replies` in order. */
function mockApi(replies: Reply[]) {
  const tasks: string[] = [];
  const queue = [...replies];
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    const { task } = JSON.parse(String(init.body)) as { task: string };
    tasks.push(task);
    if (task === 'ping') return json(ok({ live: true, model: 'test-model' }));
    if (tasks.filter((t) => t !== 'ping').length === 1) return json(ok(parse)); // status probe
    return json(queue.shift() ?? busy);
  }));
  return tasks;
}

const input = { text: 'office over 100,000 sf', context: { submarkets: [] } };

describe('askAI on a busy AI service', () => {
  const pauses: number[] = [];
  beforeEach(() => {
    __clearAICache();
    pauses.length = 0;
    __setSleep(async (ms) => void pauses.push(ms));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('retries a 429 after 1 s and 3 s, then falls back to the built-in answer', async () => {
    const tasks = mockApi([busy, busy, busy]);
    const out = await askAI({ task: 'parseBuildingQuery', input });
    expect(out.mode).toBe('fallback');
    expect(out.note).toMatch(/AI limited/);
    expect(pauses).toEqual(AI_RETRY_DELAYS_MS);
    expect(tasks.filter((t) => t === 'parseBuildingQuery')).toHaveLength(1 + 3); // probe + 3 attempts
    // The badge now says limited, and the next call falls back at once without calling out.
    const before = tasks.length;
    const again = await askAI({ task: 'parseBuildingQuery', input: { ...input, text: 'retail' } });
    expect(again.mode).toBe('fallback');
    expect(tasks.length).toBe(before);
  });

  it('recovers when a retry succeeds, and answers an identical request from the session cache', async () => {
    const tasks = mockApi([busy, ok(parse)]);
    const out = await askAI({ task: 'parseBuildingQuery', input });
    expect(out.mode).toBe('live');
    expect(pauses).toEqual([1000]);
    const n = tasks.length;
    const cached = await askAI({ task: 'parseBuildingQuery', input });
    expect(cached.mode).toBe('live');
    expect(tasks.length).toBe(n);
  });

  it('does not retry other errors', async () => {
    mockApi([{ status: 400, body: { ok: false, error: 'bad input' } }]);
    const out = await askAI({ task: 'parseBuildingQuery', input });
    expect(out.mode).toBe('fallback');
    expect(pauses).toEqual([]);
  });
});
