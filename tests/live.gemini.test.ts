// Opt-in smoke test against the real Gemini API. Skipped unless GEMINI_API_KEY is set
// (in the environment or in .env). Run before a demo:  npm run test:live
import { describe, expect, it } from 'vitest';
import { loadEnv } from 'vite';
import { handleAIRequest } from '../server/core.js';
import { RateLimiter } from '../server/guards.js';
import { SAMPLE_MEMO_TEXT } from './fixtures/sampleMemo.js';
import { quoteAppearsIn } from '../shared/grounding.js';
import { crossChecks } from '../shared/deal.js';
import type { AskAnswer, InquiryExtraction, MemoExtraction, ReplyDraft } from '../shared/types.js';
import { SAMPLE_EXTRACTION } from './fixtures/sampleExtraction.js';
import { BUILDINGS, SUITES } from './fixtures/portfolio.js';
import { SAMPLE_INQUIRIES } from './fixtures/inquiries.js';
import { SAMPLE_INQUIRY_EXTRACTIONS } from './fixtures/inquiryExtractions.js';
import type { AskData } from '../shared/askTools.js';
import { getDataset } from '../shared/marketDataset.js';
import { parseContextFor, type MarketQueryParse } from '../shared/marketParse.js';
import { ASK_RECORDS } from './fixtures/askRecords.js';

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

  it('reads the Spanish inquiry and replies in Spanish with an English translation', { timeout: 90_000 }, async () => {
    const q = SAMPLE_INQUIRIES.find((x) => x.id === 'inq-es')!;
    const ex = await handleAIRequest({ method: 'POST', headers, body: { task: 'extractInquiry', input: { id: q.id, text: q.body } } }, live, deps);
    expect(ex.status, JSON.stringify(ex.body)).toBe(200);
    const e = ex.body.data as InquiryExtraction;
    expect(e.language.code).toBe('es');
    expect(e.sfMin.value).toBe(8000);
    const reply = await handleAIRequest(
      {
        method: 'POST',
        headers,
        body: {
          task: 'draftReply',
          input: {
            inquiryId: q.id, inquiryText: q.body, languageCode: 'es', languageName: 'Spanish', contactName: 'Lucía Barrenechea', company: 'Andavia Logística',
            routing: 'hot', suites: ['Suite 300, Tillford Lofts: 9,600 SF at $68.00/SF, available Apr 1, 2027'], suitesLocal: ['Suite 300, Tillford Lofts: 9.600 pies cuadrados a US$68,00, disponible el 1 de abril de 2027'],
            tourSlotsEnglish: ['Monday, December 7 at 10:00 AM'], tourSlotsLocal: ['lunes, 7 de diciembre, 10:00'], missingInfo: [], senderName: 'The Leasing Team',
          },
        },
      },
      live,
      deps,
    );
    expect(reply.status, JSON.stringify(reply.body)).toBe(200);
    const d = reply.body.data as ReplyDraft;
    expect(d.reply).toMatch(/Tillford/);
    expect(d.replyEnglish).not.toEqual(d.reply);
  });

  it('answers an Ask question through the tools', { timeout: 90_000 }, async () => {
    const data: AskData = {
      today: '2026-12-07',
      deal: { extraction: SAMPLE_EXTRACTION, financing: { ltv: 0.6, rate: 0.0625, amortYears: 30 } },
      buildings: BUILDINGS,
      suites: SUITES,
      inquiries: SAMPLE_INQUIRIES.map((x) => ({ inquiry: x, extraction: SAMPLE_INQUIRY_EXTRACTIONS[x.id] ?? null, sent: false })),
    };
    const r = await handleAIRequest({ method: 'POST', headers, body: { task: 'ask', input: { question: 'What is the cap rate if we pay $110M?', history: [], data } } }, live, deps);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const a = r.body.data as AskAnswer;
    expect(a.toolCalls.map((t) => t.name)).toContain('capRateAtPrice');
    expect(a.answer).toContain('6.90%');
    expect(a.grounding.ungrounded).toEqual([]);
  });

  it('parses a plain-English market search into a filter, and chats with the market tools', { timeout: 90_000 }, async () => {
    const context = parseContextFor(getDataset('nyc'));
    const p = await handleAIRequest({ method: 'POST', headers, body: { task: 'parseMarketQuery', input: { text: 'Retail in Brooklyn under $30M priced below comps', context } } }, live, deps);
    expect(p.status, JSON.stringify(p.body)).toBe(200);
    const f = (p.body.data as MarketQueryParse).filter;
    expect(f.assetClasses).toEqual(['retail']);
    expect(f.districts).toEqual(['Brooklyn']);
    expect(f.priceMax).toBe(30_000_000);
    expect(f.signals).toContain('below_comps');

    const data: AskData = { today: '2026-12-07', deal: null, buildings: BUILDINGS, suites: SUITES, inquiries: [], records: ASK_RECORDS };
    const c = await handleAIRequest({ method: 'POST', headers, body: { task: 'chat', input: { question: 'What are the top acquisition targets today?', history: [], data } } }, live, deps);
    expect(c.status, JSON.stringify(c.body)).toBe(200);
    const a = c.body.data as AskAnswer;
    expect(a.toolCalls.some((t) => t.name === 'topTargets')).toBe(true);
    expect(a.grounding.ungrounded).toEqual([]);
  });
});
