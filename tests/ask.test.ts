import { describe, expect, it, vi } from 'vitest';
import { handleAIRequest, type AIRequest } from '../server/core.js';
import { RateLimiter } from '../server/guards.js';
import { parseAskInput } from '../server/ask.js';
import { runAskTool, floorsOf, describeAskData, type AskData, type AskInput } from '../shared/askTools.js';
import { findSuggested, scriptedAnswer, SUGGESTED_QUESTIONS } from '../shared/askScript.js';
import { financing } from '../shared/deal.js';
import { quoteAppearsIn } from '../shared/grounding.js';
import { MAX_INPUT_CHARS } from '../shared/aiContract.js';
import { SAMPLE_EXTRACTION } from '../src/data/sampleExtraction.js';
import { SAMPLE_MEMO_TEXT } from '../src/data/sampleMemo.js';
import { BUILDINGS, SUITES } from '../src/data/portfolio.js';
import { SAMPLE_INQUIRIES } from '../src/data/inquiries.js';
import { SAMPLE_INQUIRY_EXTRACTIONS } from '../src/data/inquiryExtractions.js';

const TODAY = '2026-12-07';

function data(withDeal = true): AskData {
  return {
    today: TODAY,
    deal: withDeal ? { extraction: structuredClone(SAMPLE_EXTRACTION), financing: { ltv: 0.6, rate: 0.0625, amortYears: 30 } } : null,
    buildings: BUILDINGS,
    suites: SUITES,
    inquiries: SAMPLE_INQUIRIES.map((q) => ({
      inquiry: { id: q.id, channel: q.channel, from: q.from, receivedAt: q.receivedAt, subject: q.subject },
      extraction: SAMPLE_INQUIRY_EXTRACTIONS[q.id] ?? null,
      sent: false,
    })),
  };
}

const ask = (question: string, withDeal = true): AskInput => ({ question, history: [], data: data(withDeal) });

describe('ask tools', () => {
  it('reads multi-floor suites', () => {
    expect(floorsOf('14-15')).toEqual([14, 15]);
    expect(floorsOf('6')).toEqual([6]);
    expect(floorsOf('R1')).toEqual([]);
  });

  it('filterRentRoll finds the leases expiring before 2029, with verbatim row quotes as sources', () => {
    const out = runAskTool('filterRentRoll', { expiresBefore: '2029-01-01' }, data());
    const r = out.result as { count: number; rows: { tenant: string }[] };
    expect(r.count).toBe(5);
    expect(r.rows.map((x) => x.tenant)).toContain('Northvane Architects PC');
    const rowSources = out.sources.filter((s) => s.kind === 'rentRoll');
    expect(rowSources.length).toBeGreaterThanOrEqual(5);
    for (const s of rowSources) expect(quoteAppearsIn(s.detail, SAMPLE_MEMO_TEXT)).toBe(true);
  });

  it('accepts loose argument formats from the model', () => {
    const a = runAskTool('filterRentRoll', { expiresBefore: '2029' }, data()).result as { count: number };
    expect(a.count).toBe(5);
    const f = runAskTool('financingAtTerms', { ltv: 65, rate: '6.75%' }, data()).result as { terms: string };
    expect(f.terms).toContain('65% LTV');
  });

  it('capRateAtPrice divides stated NOI by the price', () => {
    const r = runAskTool('capRateAtPrice', { price: 110_000_000 }, data()).result as { capRate: string; asking: { capRate: string } };
    expect(r.capRate).toBe('6.90%');
    expect(r.asking.capRate).toBe('6.43%');
  });

  it('financingAtTerms uses the shared financing calculator', () => {
    const r = runAskTool('financingAtTerms', { ltv: 0.65, rate: 0.0675 }, data()).result as { dscr: string };
    const expected = financing(118_000_000, 7_589_750, { ltv: 0.65, rate: 0.0675, amortYears: 30 })!;
    expect(r.dscr).toBe(`${expected.dscr!.toFixed(2)}x`);
  });

  it('inquiriesForSpace matches the Lattimer requirement to Corvane suite 1400', () => {
    const r = runAskTool('inquiriesForSpace', { buildingName: 'Corvane', floor: 14 }, data()).result as { fits: { company: string }[] };
    expect(r.fits.map((f) => f.company)).toContain('Lattimer Robotics Inc.');
  });

  it('reports a missing memo instead of inventing data', () => {
    expect(runAskTool('getDealMetrics', {}, data(false)).result).toHaveProperty('error');
    expect(runAskTool('noSuchTool', {}, data()).result).toHaveProperty('error');
    expect(describeAskData(data(false))).toContain('no offering memo loaded');
  });
});

describe('scripted answers (Demo mode)', () => {
  it('answers every suggested question from the tools, with sources and no ungrounded numbers', () => {
    for (const s of SUGGESTED_QUESTIONS) {
      const a = scriptedAnswer(ask(s.question))!;
      expect(a, s.id).not.toBeNull();
      expect(a.answered, s.id).toBe(true);
      expect(a.sources.length, s.id).toBeGreaterThan(0);
      expect(a.toolCalls.length, s.id).toBeGreaterThan(0);
      expect(a.grounding.ungrounded, `${s.id}: ${a.answer}`).toEqual([]);
    }
  });

  it('flags the occupancy mismatch and the termination option among the risks', () => {
    const a = scriptedAnswer(ask('What are the biggest risks in this deal?'))!;
    expect(a.answer).toMatch(/occupancy.*doesn't reconcile/i);
    expect(a.sources.map((x) => x.id)).toEqual(expect.arrayContaining(['field:statedOccupancy', 'calc:check:occupancy', 'calc:rollover24']));
    expect(a.sources.length).toBeLessThan(15);
    expect(a.answer).toContain('95.0%');
    expect(a.answer).toContain('Halcyra');
  });

  it('follows edits made in Deal Desk', () => {
    const input = ask('What is the cap rate if we pay $110M?');
    input.data.deal!.extraction.fields.statedNoi = { ...input.data.deal!.extraction.fields.statedNoi, value: 8_800_000, edited: true };
    expect(scriptedAnswer(input)!.answer).toContain('8.00%');
  });

  it('matches typed variants only when the parameters are the same', () => {
    expect(findSuggested('which leases expire before 2029')?.id).toBe('expiring');
    expect(findSuggested('cap rate at $110 million?')?.id).toBe('cap110');
    expect(findSuggested('DSCR at 70% LTV and 7%?')).toBeNull();
    expect(findSuggested('What is the WALT?')).toBeNull();
  });

  it('says so when no memo is loaded', () => {
    const a = scriptedAnswer(ask('Which leases expire before 2029?', false))!;
    expect(a.answered).toBe(false);
    expect(a.sources).toEqual([]);
  });

  it('the full sample payload fits under the input cap', () => {
    const input = { ...ask('x'), history: [{ question: 'q'.repeat(600), answer: 'a'.repeat(1200) }] };
    expect(JSON.stringify(input).length).toBeLessThan(MAX_INPUT_CHARS);
  });
});

// --------------------------------------------------------- the live loop

const ENV = { GEMINI_API_KEY: 'test-key' };
const HEADERS = { host: 'subnest.ai', origin: 'https://subnest.ai' };
const post = (body: unknown): AIRequest => ({ method: 'POST', headers: HEADERS, body, ip: '1.2.3.4' });
const fresh = () => ({ limiter: new RateLimiter(100, 60_000), log: vi.fn() });

function gemini(parts: unknown[]) {
  return new Response(JSON.stringify({ candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP' }] }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('server tool loop', () => {
  it('runs the tools the model calls and returns the answer with sources', async () => {
    const callPart = { functionCall: { id: 'call-1', name: 'capRateAtPrice', args: { price: 110000000 } }, thoughtSignature: 'sig-abc' };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(gemini([callPart]))
      .mockResolvedValueOnce(gemini([{ text: 'At $110,000,000 the going-in cap rate is **6.90%**.' }]));
    const r = await handleAIRequest(post({ task: 'ask', input: ask('Cap rate at 110M?') }), ENV, { ...fresh(), fetchImpl });
    expect(r.status).toBe(200);
    const body = r.body as { ok: true; data: { answer: string; sources: { kind: string }[]; toolCalls: { name: string }[]; grounding: { ungrounded: string[] } } };
    expect(body.data.toolCalls.map((t) => t.name)).toEqual(['capRateAtPrice']);
    expect(body.data.sources.some((s) => s.kind === 'quote')).toBe(true);
    expect(body.data.grounding.ungrounded).toEqual([]);

    // Second request: the model turn echoed unchanged, then a functionResponse with the same id.
    const second = JSON.parse(fetchImpl.mock.calls[1][1].body as string);
    const contents = second.contents as { role: string; parts: Record<string, any>[] }[];
    expect(contents[1]).toEqual({ role: 'model', parts: [callPart] });
    expect(contents[2].parts[0].functionResponse.id).toBe('call-1');
    expect(contents[2].parts[0].functionResponse.response.result.capRate).toBe('6.90%');
    expect(second.tools[0].functionDeclarations.length).toBeGreaterThan(5);
  });

  it('flags numbers that did not come from the tools', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(gemini([{ functionCall: { id: 'c', name: 'capRateAtPrice', args: { price: 110000000 } } }]))
      .mockResolvedValueOnce(gemini([{ text: 'The cap rate is 7.25%.' }]));
    const r = await handleAIRequest(post({ task: 'ask', input: ask('Cap rate at 110M?') }), ENV, { ...fresh(), fetchImpl });
    expect((r.body as { data: { grounding: { ungrounded: string[] } } }).data.grounding.ungrounded).toEqual(['7.25%']);
  });

  it('rejects an answer that used no data, so the client falls back', async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(gemini([{ text: 'Cap rates in Midtown South are about 6%.' }]));
    const r = await handleAIRequest(post({ task: 'ask', input: ask('What are cap rates like?') }), ENV, { ...fresh(), fetchImpl });
    expect(r.status).toBe(502);
  });

  it('accepts an honest "not in the data" answer without tool calls', async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(gemini([{ text: "The app's data doesn't contain market cap rates." }]));
    const r = await handleAIRequest(post({ task: 'ask', input: ask('What are market cap rates?') }), ENV, { ...fresh(), fetchImpl });
    expect(r.status).toBe(200);
    expect((r.body as { data: { answered: boolean } }).data.answered).toBe(false);
  });

  it('stops a runaway tool loop', async () => {
    const fetchImpl = vi.fn().mockImplementation(async () => gemini([{ functionCall: { name: 'getDealMetrics', args: {} } }]));
    const r = await handleAIRequest(post({ task: 'ask', input: ask('Loop forever') }), ENV, { ...fresh(), fetchImpl });
    expect(r.status).toBe(502);
    expect(fetchImpl).toHaveBeenCalledTimes(5);
  });

  it('validates the input', () => {
    expect(() => parseAskInput({ question: '' })).toThrow();
    expect(() => parseAskInput({ question: 'hi', data: {} })).toThrow();
    expect(parseAskInput({ question: ' hi ', data: data(), history: 'nope' }).history).toEqual([]);
  });
});
