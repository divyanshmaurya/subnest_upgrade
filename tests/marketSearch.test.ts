import { describe, expect, it, vi } from 'vitest';
import { handleAIRequest, type AIRequest } from '../server/core.js';
import { RateLimiter } from '../server/guards.js';
import { runAskTool, ASK_TOOL_NAMES, type AskData } from '../shared/askTools.js';
import { EMPTY_QUERY, matchesBuildingQuery, normalizeBuildingQuery, parseBuildingQueryRules, queryChips, removeChip, type QueryFacts } from '../shared/buildingQuery.js';
import { chatFallback } from '../src/lib/chatFallback.js';
import { getFallback } from '../src/lib/fallbacks.js';
import { ASK_RECORDS } from './fixtures/askRecords.js';

const ctx = { submarkets: ['Midtown', 'Midtown South', 'Financial District'] };
const parse = (q: string) => parseBuildingQueryRules(q, ctx).query;
const data = (): AskData => ({ today: '2026-12-07', deal: null, buildings: [], suites: [], inquiries: [] });

describe('plain-English building search: rule parser', () => {
  it('reads classes, places, size, age, occupancy and signals', () => {
    expect(parse('Office over 200,000 SF in Midtown South with a loan coming due')).toMatchObject({ classes: ['office'], submarkets: ['Midtown South'], minSf: 200_000, signals: ['loanDue'] });
    expect(parse('Pre-war buildings under 70% occupied')).toMatchObject({ maxYear: 1945, maxOcc: 70 });
    expect(parse('between 100k and 1.2 million sf, built after 1990, at least 20 floors')).toMatchObject({ minSf: 100_000, maxSf: 1_200_000, minYear: 1991, minFloors: 20 });
    expect(parse('loans maturing in the next 18 months')).toMatchObject({ loanDueMonths: 18, signals: [] });
    expect(parse('conversion candidates with an unsafe facade and tax liens')).toMatchObject({ conversionEligible: true, signals: ['cityCharges', 'unsafeFacade'], classes: [] });
    expect(parse('sold since 2021, last mortgage before 2016')).toMatchObject({ saleSince: 2021, mortgageBefore: 2016 });
  });

  it('normalizes an AI parse: unknown places, classes, signals and out-of-range numbers are dropped', () => {
    const p = normalizeBuildingQuery({ query: { classes: ['office', 'castle'], submarkets: ['midtown', 'Atlantis'], minSf: -5, maxOcc: 140, minYear: 1990, maxYear: 1950, signals: ['loanDue', 'DROP TABLE'] }, unmatched: ['nice views', 3] }, ctx);
    expect(p.query).toMatchObject({ classes: ['office'], submarkets: ['Midtown'], minSf: null, maxOcc: null, minYear: 1950, maxYear: 1990, signals: ['loanDue'] });
    expect(p.unmatched).toEqual(['nice views']);
  });

  it('chips describe the filter and each removes only its own condition', () => {
    const q = { ...EMPTY_QUERY, classes: ['office' as const], minSf: 200_000, signals: ['unsafeFacade' as const] };
    expect(queryChips(q).map((c) => c.label)).toEqual(['Office', '200,000 SF or more', 'Signal: unsafe facade']);
    expect(removeChip(q, 'minSf')).toEqual({ ...q, minSf: null });
    expect(removeChip(q, 'sig:unsafeFacade').signals).toEqual([]);
  });

  it('a missing fact never passes a condition on it', () => {
    const f: QueryFacts = { b: { assetClass: 'office', submarket: 'Midtown', grossSf: 300_000, yearBuilt: null, floors: 30 }, occ: null, lastSaleYear: null, lastMortgageYear: 2012, loanMaturity: '2027-06-01', signals: null, conversionEligible: null };
    expect(matchesBuildingQuery(f, { ...EMPTY_QUERY, minSf: 200_000, mortgageBefore: 2015, loanDueMonths: 12 }, '2026-12-08')).toBe(true);
    expect(matchesBuildingQuery(f, { ...EMPTY_QUERY, maxYear: 1945 }, '2026-12-08')).toBe(false);
    expect(matchesBuildingQuery(f, { ...EMPTY_QUERY, maxOcc: 80 }, '2026-12-08')).toBe(false);
    expect(matchesBuildingQuery(f, { ...EMPTY_QUERY, signals: ['loanDue'] }, '2026-12-08')).toBe(false);
  });

  it('without the AI service the labeled rule parser answers', () => {
    expect(getFallback('parseBuildingQuery', { text: 'hotels in Midtown', context: ctx })!.note).toMatch(/rule-based parser, not AI/);
  });
});

describe('plain-English building search: live task', () => {
  const post = (body: unknown): AIRequest => ({ method: 'POST', headers: { host: 'subnest.ai', origin: 'https://subnest.ai' }, body, ip: '1.2.3.4' });
  const deps = (fetchImpl: typeof fetch) => ({ limiter: new RateLimiter(100, 60_000), log: vi.fn(), fetchImpl });

  it('sends the schema, and validates what comes back', async () => {
    const reply = { query: { classes: ['office'], submarkets: ['Midtown', 'Gotham'], signals: ['loanDue'], maxOcc: 80 }, unmatched: [] };
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(reply) }] }, finishReason: 'STOP' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    );
    const r = await handleAIRequest(post({ task: 'parseBuildingQuery', input: { text: 'Midtown offices under 80% occupied with a loan coming due', context: ctx } }), { GEMINI_API_KEY: 'k' }, deps(fetchImpl));
    expect(r.status).toBe(200);
    const out = r.body.data as { query: typeof EMPTY_QUERY };
    expect(out.query).toMatchObject({ classes: ['office'], submarkets: ['Midtown'], maxOcc: 80, signals: ['loanDue'] });
    const sent = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(sent.systemInstruction.parts[0].text).toContain('Never write SQL');
    expect(sent.generationConfig.responseJsonSchema ?? sent.generationConfig.responseSchema).toBeTruthy();
  });

  it('rejects a missing context', async () => {
    const r = await handleAIRequest(post({ task: 'parseBuildingQuery', input: { text: 'office' } }), { GEMINI_API_KEY: 'k' }, deps(vi.fn()));
    expect(r.status).toBe(400);
  });
});

describe('assistant public-record tools', () => {
  const rd = (): AskData => ({ ...data(), records: ASK_RECORDS });
  it('are registered, and the sample market tools are gone', () => {
    for (const t of ['findBuilding', 'topTargets', 'conversionCandidates', 'loansComingDue', 'portfolioSummary']) expect(ASK_TOOL_NAMES).toContain(t);
    for (const t of ['searchListings', 'compsFor', 'marketStats', 'topMatches']) expect(ASK_TOOL_NAMES).not.toContain(t);
  });

  it('findBuilding returns the named building with its record facts', () => {
    const r = runAskTool('findBuilding', { address: '100 Test Street' }, rd()).result as { buildings: { bbl: string; reportedOccupancy: string }[] };
    expect(r.buildings[0]!.bbl).toBe('1000000001');
    expect(r.buildings[0]!.reportedOccupancy).toMatch(/82%/);
  });

  it('loansComingDue keeps only loans inside the window', () => {
    const r = runAskTool('loansComingDue', { months: 24 }, rd()).result as { count: number; totalBalance: string };
    expect(r.count).toBe(1);
    expect(r.totalBalance).toBe('$85.0M');
  });

  it('tools say so when the records are not loaded', () => {
    expect((runAskTool('topTargets', {}, data()).result as { error?: string }).error).toMatch(/not loaded/);
  });

  it('chat without the AI service answers target and conversion questions from the tools, grounded', () => {
    for (const [q, tool] of [['What are the top targets today?', 'topTargets'], ['Which buildings are conversion candidates?', 'conversionCandidates'], ['Which loans are maturing soon?', 'loansComingDue']] as const) {
      const { data: a, note } = chatFallback({ question: q, history: [], data: rd() });
      expect(note, q).toMatch(tool);
      expect(a.grounding.ungrounded, q).toEqual([]);
    }
  });

  it('pipeline questions still go to the pipeline tool', () => {
    const { note } = chatFallback({ question: 'How is the pipeline looking?', history: [], data: { ...rd(), pipeline: [] } });
    expect(note).not.toMatch(/topTargets/);
  });
});
