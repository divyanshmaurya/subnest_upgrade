import { describe, expect, it, vi } from 'vitest';
import { handleAIRequest, type AIRequest } from '../server/core.js';
import { RateLimiter } from '../server/guards.js';
import { runAskTool, ASK_TOOL_NAMES, type AskData } from '../shared/askTools.js';
import { getDataset } from '../shared/marketDataset.js';
import { scoreMarket } from '../shared/marketAnalytics.js';
import { DEFAULT_BUY_BOX } from '../shared/marketScore.js';
import { EMPTY_FILTER, filterListings } from '../shared/marketQuery.js';
import { bundledParse, filterChips, normalizeParse, parseContextFor, parseMarketQueryRules, SUGGESTED_QUERIES } from '../shared/marketParse.js';
import { checkNumbersGrounded } from '../shared/grounding.js';
import { chatFallback } from '../src/lib/chatFallback.js';
import { getFallback } from '../src/lib/fallbacks.js';

const nyc = getDataset('nyc');
const ctx = parseContextFor(nyc);
const scored = scoreMarket(nyc, DEFAULT_BUY_BOX.nyc);
const parse = (q: string) => parseMarketQueryRules(q, ctx).filter;
const data = (marketId: 'nyc' | 'london' = 'nyc'): AskData => ({ today: '2026-12-07', deal: null, buildings: [], suites: [], inquiries: [], market: { marketId } });

describe('plain-English search: rule parser', () => {
  it('agrees with every bundled parse of the suggested questions, and each finds listings', () => {
    for (const q of SUGGESTED_QUERIES) {
      const c = parseContextFor(getDataset(q.market));
      // A trailing space bypasses the bundled lookup, so this exercises the parser itself.
      expect(parseMarketQueryRules(`${q.text} `, c).filter, q.text).toEqual(bundledParse(q.text, c)!.filter);
      const rows = filterListings(scoreMarket(getDataset(q.market), DEFAULT_BUY_BOX[q.market]), bundledParse(q.text, c)!.filter);
      expect(rows.length, q.text).toBeGreaterThan(0);
    }
  });

  it('reads prices, percents, sizes, dates and sorts', () => {
    expect(parse('industrial in the Bronx between 10 and 40 million, cheapest first')).toMatchObject({ districts: ['Bronx'], assetClasses: ['industrial'], priceMin: 10e6, priceMax: 40e6, sort: 'pricePerArea', sortDir: 'asc' });
    expect(parse('apartments in Harlem built before 1950 cap above 5%')).toMatchObject({ submarketIds: ['nyc-sm-harlem'], assetClasses: ['multifamily'], capMin: 0.05, yearBuiltMax: 1949 });
    expect(parse('offices under $700 psf over 100,000 sf with low occupancy')).toMatchObject({ ppaMax: 700, areaMin: 100_000, signals: ['occupancy_rollover'] });
    expect(parse('distressed retail on the market over 300 days')).toMatchObject({ domMin: 300, priceMin: null, signals: ['motivated_seller'] });
    expect(parse('loans maturing in 2027 in queens')).toMatchObject({ districts: ['Queens'], loanMaturesFrom: '2027-01-01', loanMaturesTo: '2027-12-31' });
    expect(parse('Midtown South office')).toMatchObject({ submarketIds: ['nyc-sm-midtown-south'] });
  });

  it('reports words it could not use instead of guessing', () => {
    const r = parseMarketQueryRules('something with good vibes in Tribeca', ctx);
    expect(r.filter.submarketIds).toEqual(['nyc-sm-tribeca']);
    expect(r.unmatched).toEqual(['good', 'vibes']);
  });

  it('normalizes an AI parse: unknown places, bad enums and percents are fixed or dropped', () => {
    const p = normalizeParse({ filter: { districts: ['Manhattan', 'Atlantis'], submarketIds: ['nyc-sm-soho', 'DROP TABLE'], assetClasses: ['office', 'castle'], capMin: 6, signals: ['price_cuts', 'x'], sort: 'random' }, unmatched: ['z', 3] }, ctx);
    expect(p.filter).toMatchObject({ districts: ['Manhattan'], submarketIds: ['nyc-sm-soho'], assetClasses: ['office'], capMin: 0.06, signals: ['price_cuts'], sort: 'fit' });
    expect(p.unmatched).toEqual(['z']);
  });

  it('chips describe the filter and each removes only its own condition', () => {
    const f = { ...EMPTY_FILTER, assetClasses: ['office' as const], districts: ['Brooklyn'], priceMax: 30e6, signals: ['below_comps' as const] };
    const chips = filterChips(f, ctx, { money: (n) => `$${n / 1e6}M`, perArea: String, area: String });
    expect(chips.map((c) => c.label)).toEqual(['Office', 'Brooklyn', 'Price ≤ $30M', 'Priced below comps']);
    expect(chips[2]!.without(f)).toEqual({ ...f, priceMin: null, priceMax: null });
  });

  it('Demo mode answers the suggested questions with their bundled parse, others with the labeled parser', () => {
    const q = SUGGESTED_QUERIES[0]!;
    expect(getFallback('parseMarketQuery', { text: q.text, context: ctx })!.note).toMatch(/bundled/);
    expect(getFallback('parseMarketQuery', { text: 'hotels in Midtown', context: ctx })!.note).toMatch(/rule-based parser, not AI/);
  });
});

describe('plain-English search: live task', () => {
  const post = (body: unknown): AIRequest => ({ method: 'POST', headers: { host: 'subnest.ai', origin: 'https://subnest.ai' }, body, ip: '1.2.3.4' });
  const deps = (fetchImpl: typeof fetch) => ({ limiter: new RateLimiter(100, 60_000), log: vi.fn(), fetchImpl });

  it('sends the schema, and validates what comes back', async () => {
    const reply = { filter: { districts: ['Brooklyn', 'Gotham'], submarketIds: [], assetClasses: ['office'], signals: [], inBuyBoxOnly: false, occMax: 80, sort: 'fit', sortDir: 'desc' }, unmatched: [] };
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(reply) }] }, finishReason: 'STOP' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    );
    const r = await handleAIRequest(post({ task: 'parseMarketQuery', input: { text: 'Best value-add office deals in Brooklyn', context: ctx } }), { GEMINI_API_KEY: 'k' }, deps(fetchImpl));
    expect(r.status).toBe(200);
    const out = r.body.data as { filter: typeof EMPTY_FILTER };
    expect(out.filter).toMatchObject({ districts: ['Brooklyn'], assetClasses: ['office'], occMax: 0.8 });
    const sent = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(sent.systemInstruction.parts[0].text).toContain('Never write SQL');
    expect(sent.generationConfig.responseJsonSchema ?? sent.generationConfig.responseSchema).toBeTruthy();
  });

  it('rejects a missing context', async () => {
    const r = await handleAIRequest(post({ task: 'parseMarketQuery', input: { text: 'office' } }), { GEMINI_API_KEY: 'k' }, deps(vi.fn()));
    expect(r.status).toBe(400);
  });
});

describe('assistant market tools', () => {
  it('are registered', () => {
    for (const t of ['searchListings', 'compsFor', 'marketStats', 'topMatches']) expect(ASK_TOOL_NAMES).toContain(t);
  });

  it('searchListings matches the Market page filter and returns the SQL', () => {
    const out = runAskTool('searchListings', { assetClasses: ['office'], districts: ['brooklyn'], occMax: 0.8 }, data());
    const r = out.result as { matchCount: number; sql: string; listings: { id: string }[] };
    const expected = filterListings(scored, { ...EMPTY_FILTER, assetClasses: ['office'], districts: ['Brooklyn'], occMax: 0.8 });
    expect(r.matchCount).toBe(expected.length);
    expect(r.listings.map((l) => l.id)).toEqual(expected.slice(0, 8).map((s) => s.fact.id));
    expect(r.sql).toMatch(/FROM listing_facts/);
    expect(out.sources.some((s) => s.kind === 'listing')).toBe(true);
  });

  it('compsFor, marketStats and topMatches return computed values', () => {
    const top = runAskTool('topMatches', { limit: 3 }, data()).result as { matches: { id: string; fitScore: number }[] };
    expect(top.matches).toHaveLength(3);
    const comps = runAskTool('compsFor', { listing: top.matches[0]!.id }, data()).result as { comps: unknown[]; gap: string };
    expect(comps.comps.length).toBeGreaterThanOrEqual(5);
    expect(comps.gap).toMatch(/below|above/);
    const stats = runAskTool('marketStats', { assetClass: 'office', district: 'Brooklyn' }, data()).result as { submarkets: { district: string }[] };
    expect(stats.submarkets.length).toBeGreaterThan(0);
    expect(stats.submarkets.every((s) => s.district === 'Brooklyn')).toBe(true);
    expect((runAskTool('compsFor', { listing: 'nope-nope' }, data()).result as { error?: string }).error).toBeTruthy();
    expect((runAskTool('searchListings', {}, { ...data(), market: undefined }).result as { error?: string }).error).toBeTruthy();
  });

  it('London works in local units', () => {
    const r = runAskTool('searchListings', { assetClasses: ['office'] }, data('london')).result as { listings: { askingPrice: string; pricePerArea: string }[] };
    expect(r.listings[0]!.askingPrice).toMatch(/^£/);
    expect(r.listings[0]!.pricePerArea).toMatch(/sq m/);
  });

  it('Demo-mode chat answers "best value-add office deals in Brooklyn" from the tool, fully grounded', () => {
    const { data: a, note } = chatFallback({ question: 'Best value-add office deals in Brooklyn', history: [], data: data() });
    expect(note).toMatch(/searchListings/);
    expect(a.answered).toBe(true);
    expect(a.answer).toMatch(/of 2,?499 listings/);
    expect(a.grounding.ungrounded).toEqual([]);
    const ids = filterListings(scored, { ...EMPTY_FILTER, assetClasses: ['office'], districts: ['Brooklyn'], occMax: 0.8 }).slice(0, 5).map((s) => s.fact.id);
    for (const id of ids) expect(a.answer).toContain(id);
  });

  it('pipeline questions still go to the pipeline tool', () => {
    const { note } = chatFallback({ question: 'How is the pipeline looking?', history: [], data: { ...data(), pipeline: [] } });
    expect(note).not.toMatch(/searchListings/);
  });

  it('market answers in chat pass the grounding check for every suggested question', () => {
    for (const q of SUGGESTED_QUERIES.filter((x) => x.market === 'nyc')) {
      const { data: a } = chatFallback({ question: q.text, history: [], data: data() });
      expect(checkNumbersGrounded(a.answer, { x: 1 }).checked).toBeGreaterThan(0);
      expect(a.grounding.ungrounded, q.text).toEqual([]);
    }
  });
});
