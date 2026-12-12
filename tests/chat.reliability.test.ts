import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleAIRequest, type AIRequest } from '../server/core.js';
import { __resetCoolDown } from '../server/gemini.js';
import { RateLimiter } from '../server/guards.js';
import { runAskTool, type AskData } from '../shared/askTools.js';
import { chatBuildingQuery } from '../shared/buildingQuery.js';
import { __clearAICache, __setSleep, askAI } from '../src/lib/askAI.js';
import { chatFallback } from '../src/lib/chatFallback.js';
import { base64Pcm16, pcm16Base64 } from '../src/lib/liveVoice.js';
import { ASK_RECORDS } from './fixtures/askRecords.js';

const ENV = { GEMINI_API_KEY: 'test-key', GEMINI_MODEL: 'main', GEMINI_FALLBACK_MODELS: 'second, third' };
const post = (body: unknown): AIRequest => ({ method: 'POST', headers: { host: 'subnest.ai', origin: 'https://subnest.ai' }, body, ip: '1.2.3.4' });
const deps = (fetchImpl: typeof fetch) => ({ limiter: new RateLimiter(100, 60_000), log: vi.fn(), fetchImpl });
const says = (parts: unknown[]) => new Response(JSON.stringify({ candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP' }] }), { status: 200 });
const fails = (status: number, code: string) => new Response(JSON.stringify({ error: { status: code } }), { status });
const data = (o: Partial<AskData> = {}): AskData => ({ today: '2026-12-12', deal: null, buildings: [], suites: [], inquiries: [], records: ASK_RECORDS, ...o });
const chat = (question: string, d = data()) => post({ task: 'chat', input: { question, history: [], data: d } });
const modelOf = (url: unknown) => /models\/([^:]+):/.exec(String(url))![1];

describe('chat model fallback', () => {
  beforeEach(__resetCoolDown);

  it('moves to the next model when one is overloaded, and starts with it next time', async () => {
    const used: string[] = [];
    const f = vi.fn(async (url: unknown) => {
      used.push(modelOf(url));
      return modelOf(url) === 'main' ? fails(503, 'UNAVAILABLE') : says([{ text: 'Hello.' }]);
    }) as unknown as typeof fetch;
    expect((await handleAIRequest(chat('hi'), ENV, deps(f))).status).toBe(200);
    expect((await handleAIRequest(chat('hi'), ENV, deps(f))).status).toBe(200);
    expect(used).toEqual(['main', 'second', 'second']);
  });

  it('starts the question again when a model fails after its tool calls', async () => {
    const used: string[] = [];
    const bodies: { contents: unknown[] }[] = [];
    const f = vi.fn(async (url: unknown, init: RequestInit) => {
      const m = modelOf(url);
      used.push(m);
      bodies.push(JSON.parse(String(init.body)));
      if (m === 'main') return used.length === 1 ? says([{ functionCall: { name: 'topTargets', args: {} }, thoughtSignature: 'main-only' }]) : fails(503, 'UNAVAILABLE');
      return says([{ text: 'Done.' }]);
    }) as unknown as typeof fetch;
    expect((await handleAIRequest(chat('top targets'), ENV, deps(f))).status).toBe(200);
    expect(used).toEqual(['main', 'main', 'second']);
    expect(JSON.stringify(bodies[2])).not.toContain('main-only');
  });

  it('does not try other models for a rejected key, and reports the first failure when all fail', async () => {
    const denied = vi.fn(async () => fails(403, 'PERMISSION_DENIED')) as unknown as typeof fetch;
    expect((await handleAIRequest(chat('hi'), ENV, deps(denied))).body.error).toContain('PERMISSION_DENIED');
    expect(denied).toHaveBeenCalledTimes(1);
    const quota = vi.fn(async () => fails(429, 'RESOURCE_EXHAUSTED')) as unknown as typeof fetch;
    expect((await handleAIRequest(chat('hi'), ENV, deps(quota))).status).toBe(429);
    expect(quota).toHaveBeenCalledTimes(3);
  });

  it('asks for the question again on an empty reply', async () => {
    const r = await handleAIRequest(chat('hi'), ENV, deps(vi.fn(async () => says([{ text: '' }])) as unknown as typeof fetch));
    expect(r.status).toBe(200);
    expect((r.body.data as { answer: string }).answer).toMatch(/another way/);
  });

  it('accepts a memo, pipeline and public records together (over the one-document limit)', async () => {
    const big = data({ records: { ...ASK_RECORDS, loansDue: Array.from({ length: 400 }, () => ASK_RECORDS.loansDue[0]!) } });
    expect(JSON.stringify(big).length).toBeGreaterThan(24_000);
    const r = await handleAIRequest(chat('hi', big), ENV, deps(vi.fn(async () => says([{ text: 'Hello.' }])) as unknown as typeof fetch));
    expect(r.status).toBe(200);
  });
});

describe('live voice token', () => {
  it('locks the model, prompt and tools into a single-use token and never returns the key', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ name: 'auth_tokens/abc' }), { status: 200 }));
    const r = await handleAIRequest(post({ task: 'liveToken', input: { context: 'Today: 2026-12-12.' } }), ENV, deps(f as unknown as typeof fetch));
    expect(r.status).toBe(200);
    expect((r.body.data as { token: string }).token).toBe('auth_tokens/abc');
    expect(JSON.stringify(r.body)).not.toContain('test-key');
    const sent = JSON.parse(String((f.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(sent.uses).toBe(1);
    expect(sent.bidiGenerateContentSetup.systemInstruction.parts[0].text).toContain('Today: 2026-12-12.');
    expect(sent.bidiGenerateContentSetup.tools[0].functionDeclarations.map((d: { name: string }) => d.name)).toContain('searchBuildings');
  });

  it('round-trips microphone samples as 16-bit audio', () => {
    const back = base64Pcm16(pcm16Base64(new Float32Array([0, 0.5, -0.5, 1, -1])));
    [0, 0.5, -0.5, 1, -1].forEach((v, i) => expect(back[i]).toBeCloseTo(v, 3));
  });
});

describe('building questions', () => {
  const ctx = { submarkets: ['Financial District', 'Midtown'] };
  const search = { filters: ['Office', 'Financial District'], count: 42, totalSf: 9_000_000, buildings: ASK_RECORDS.topTargets };

  it('reads filters, and a short follow-up keeps the earlier ones', () => {
    const first = 'How many office buildings are in the Financial District over 500,000 square feet?';
    expect(chatBuildingQuery(first, null, ctx)).toMatchObject({ classes: ['office'], submarkets: ['Financial District'], minSf: 500_000 });
    expect(chatBuildingQuery('What about Midtown?', first, ctx)).toMatchObject({ classes: ['office'], submarkets: ['Midtown'], minSf: 500_000 });
    expect(chatBuildingQuery('Hotels in Midtown', first, ctx)).toMatchObject({ classes: ['hotel'], minSf: null });
    expect(chatBuildingQuery('What is a cap rate?', null, ctx)).toBeNull();
  });

  it('returns the exact count with the filters, or says no filter was read', () => {
    const out = runAskTool('searchBuildings', { filters: 'x' }, data({ records: { ...ASK_RECORDS, search } })).result;
    expect(out).toMatchObject({ matchingBuildings: 42, filtersApplied: ['Office', 'Financial District'] });
    expect(runAskTool('searchBuildings', { filters: 'x' }, data()).result).toHaveProperty('error');
  });

  it('gives the lender, violations and same-name owners of a named building', () => {
    const b = { ...ASK_RECORDS.named[0]!, lastMortgage: { date: '2020-01-02', amount: 50_000_000, lender: 'TEST BANK' }, violations: { open: 3, hazardous: 1, balanceDue: 2500, latest: '2026-10-01' }, sameOwner: { count: 0, buildings: [] } };
    const view = JSON.stringify(runAskTool('findBuilding', { address: '100 TEST STREET' }, data({ records: { ...ASK_RECORDS, named: [b] } })).result);
    expect(view).toContain('TEST BANK');
    expect(view).toContain('3 open, 1 of them class 1');
    expect(view).toContain('no other loaded building');
  });

  it('still answers a search when the AI is down', () => {
    const fb = chatFallback({ question: 'How many office buildings are in the Financial District?', history: [], data: data({ records: { ...ASK_RECORDS, search } }) });
    expect(fb.data.answer).toContain('**42** buildings match');
    expect(fb.data.grounding.ungrounded).toEqual([]);
  });
});

describe('askAI for chat', () => {
  beforeEach(() => {
    __clearAICache();
    __setSleep(async () => {});
  });
  afterEach(() => vi.unstubAllGlobals());
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const answer = { answer: 'Hi', answered: true, sources: [], toolCalls: [], grounding: { checked: 0, ungrounded: [] } };

  it('still tries the AI while the badge says limited, and recovers', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init: RequestInit) => {
      const { task } = JSON.parse(String(init.body)) as { task: string };
      if (task === 'ping') return json(200, { ok: true, data: { live: true, model: 'm' } });
      return task === 'chat' ? json(200, { ok: true, data: answer }) : json(503, { ok: false, error: 'busy' });
    }));
    expect((await askAI({ task: 'chat', input: { question: 'hi', history: [], data: data() } })).mode).toBe('live');
  });

  it('one timed-out answer does not switch the AI off', async () => {
    let chats = 0;
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init: RequestInit) => {
      const { task } = JSON.parse(String(init.body)) as { task: string };
      if (task === 'ping') return json(200, { ok: true, data: { live: true, model: 'm' } });
      if (task !== 'chat') return json(200, { ok: true, data: { query: {}, unmatched: [] } });
      return ++chats <= 3 ? json(504, { ok: false, error: 'AI timed out' }) : json(200, { ok: true, data: answer });
    }));
    const input = { question: 'hi there', history: [], data: data() };
    expect((await askAI({ task: 'chat', input })).mode).toBe('fallback');
    expect((await askAI({ task: 'parseBuildingQuery', input: { text: 'office', context: { submarkets: [] } } })).mode).toBe('live');
    expect((await askAI({ task: 'chat', input })).mode).toBe('live');
  });
});
