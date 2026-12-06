// Opt-in smoke test against the real Gemini API. Skipped unless GEMINI_API_KEY is set
// (in the environment or in .env). Run before a demo:  npm run test:live
import { describe, expect, it } from 'vitest';
import { loadEnv } from 'vite';
import { handleAIRequest } from '../server/core.js';
import { RateLimiter } from '../server/guards.js';
import { SAMPLE_MEMO_TEXT } from '../src/data/sampleMemo.js';
import { quoteAppearsIn } from '../shared/grounding.js';
import { crossChecks } from '../shared/deal.js';
import type { MemoExtraction } from '../shared/types.js';

const env = { ...loadEnv('development', process.cwd(), ''), ...process.env };
const key = env.GEMINI_API_KEY;
const live = { GEMINI_API_KEY: key, GEMINI_MODEL: env.GEMINI_MODEL };
const headers = { host: 'localhost', origin: 'http://localhost' };
const deps = { limiter: new RateLimiter(100, 60_000), deadlineMs: 60_000 };

describe.skipIf(!key)('live Gemini', () => {
  it('extracts the sample memo with verbatim quotes', { timeout: 90_000 }, async () => {
    const r = await handleAIRequest({ method: 'POST', headers, body: { task: 'extractMemo', input: { text: SAMPLE_MEMO_TEXT } } }, live, deps);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const ex = r.body.data as MemoExtraction;
    expect(ex.fields.askingPrice.value).toBe(118_000_000);
    expect(ex.rentRoll.length).toBeGreaterThanOrEqual(15);
    const missing = ex.rentRoll.filter((row) => !quoteAppearsIn(row.quote, SAMPLE_MEMO_TEXT)).map((row) => row.suite);
    expect(missing).toEqual([]);
    const occ = crossChecks(ex).find((c) => c.key === 'occupancy');
    expect(occ?.status).toBe('mismatch');
  });
});
