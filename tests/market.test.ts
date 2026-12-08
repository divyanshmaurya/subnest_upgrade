import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { generateMarket, getMarketTables } from '../shared/marketData.js';
import { getDataset } from '../shared/marketDataset.js';
import { analyzeMarket, isNew, marketStats, scoreMarket, topMatches } from '../shared/marketAnalytics.js';
import { compsFor, COMP_RULES, locationIndex } from '../shared/marketComps.js';
import { ingest, normalizeAddress, type RawFeedRow } from '../shared/marketIngest.js';
import { DEFAULT_BUY_BOX, fitScore, normalizeBuyBox, SIGNAL_CAP } from '../shared/marketScore.js';
import { signalsFor } from '../shared/marketSignals.js';
import { buildListingSql, EMPTY_FILTER, filterListings, isReadOnlySql, normalizeFilter, SAVED_QUERIES, type ListingFilter } from '../shared/marketQuery.js';
import { scoresToSql, tablesToSql } from '../shared/marketSql.js';
import { MARKET_AS_OF, MARKET_CONFIGS } from '../shared/marketConfig.js';
import { area, money, moneyShort, perArea, unitView } from '../shared/marketUnits.js';
import { daysBetween } from '../shared/dates.js';
import { DEFAULT_UNDERWRITE, memoFacts, pipelineDealFromListing, quickUnderwrite, screeningMemo } from '../shared/marketUnderwrite.js';
import { checkNumbersGrounded } from '../shared/grounding.js';
import { NYC_SAMPLE_FUNNEL, SAMPLE_FX_TO_USD, SF_PER_SQM } from '../shared/marketConfig.js';

const ds = getDataset('nyc');
const an = analyzeMarket(ds);
const scored = scoreMarket(ds, DEFAULT_BUY_BOX.nyc);
const share = (n: number) => n / ds.active.length;
const fired = (k: string) => ds.active.filter((f) => an.byId.get(f.id)!.signals.some((s) => s.key === k)).length;

describe('market data generator', () => {
  it('is deterministic', () => {
    const a = generateMarket('nyc');
    expect(a.listings.length).toBe(ds.tables.listings.length);
    expect(a.listings[123]).toEqual(ds.tables.listings[123]);
    expect(a.sales[77]).toEqual(ds.tables.sales[77]);
    expect(a.ingestIssues.map((i) => i.id)).toEqual(ds.tables.ingestIssues.map((i) => i.id));
  });

  it('has the volumes the brief asks for', () => {
    expect(ds.active.length).toBeGreaterThanOrEqual(2450);
    expect(ds.active.length).toBeLessThanOrEqual(2510);
    expect(ds.tables.sales).toHaveLength(1500);
    expect(ds.tables.loans).toHaveLength(400);
    expect(new Set(ds.tables.submarkets.map((s) => s.district))).toEqual(new Set(['Manhattan', 'Brooklyn', 'Queens', 'Bronx', 'Staten Island']));
    expect(ds.tables.submarkets.length).toBeGreaterThanOrEqual(40);
    expect(new Set(ds.active.map((f) => f.property.assetClass)).size).toBe(7);
    const oldest = ds.tables.sales.reduce((m, s) => (s.closedOn < m ? s.closedOn : m), MARKET_AS_OF);
    expect(daysBetween(oldest, MARKET_AS_OF)).toBeLessThanOrEqual(1100);
    for (const h of ds.tables.priceHistory) expect(daysBetween(h.changedOn, MARKET_AS_OF)).toBeLessThanOrEqual(731);
  });

  it('keeps price, NOI and cap rate consistent', () => {
    for (const f of ds.active) {
      expect(f.listing.askingPrice).toBeGreaterThan(0);
      expect(f.property.grossArea).toBeGreaterThan(0);
      if (f.property.assetClass === 'development') expect(f.capRate).toBeNull();
      else {
        expect(f.capRate!).toBeGreaterThan(0.01);
        expect(f.capRate!).toBeLessThan(0.14);
      }
    }
    // Manhattan office trades well above Queens industrial per SF.
    const med = (xs: number[]) => xs.sort((a, b) => a - b)[xs.length >> 1];
    const mo = med(ds.active.filter((f) => f.submarket.district === 'Manhattan' && f.property.assetClass === 'office').map((f) => f.pricePerArea));
    const qi = med(ds.active.filter((f) => f.submarket.district === 'Queens' && f.property.assetClass === 'industrial').map((f) => f.pricePerArea));
    expect(mo).toBeGreaterThan(qi * 1.2);
  });

  it('plants findable stories at about the brief’s rates', () => {
    expect(share(fired('below_comps'))).toBeGreaterThan(0.05);
    expect(share(fired('below_comps'))).toBeLessThan(0.14);
    expect(share(fired('price_cuts'))).toBeGreaterThan(0.07);
    expect(share(fired('price_cuts'))).toBeLessThan(0.14);
    const distressed = ds.active.filter((f) => an.byId.get(f.id)!.signals.some((s) => s.key === 'loan_maturity') && (f.listing.occupancy ?? 1) < 0.75).length;
    expect(share(distressed)).toBeGreaterThan(0.04);
    expect(share(distressed)).toBeLessThan(0.08);
    expect(fired('unused_far')).toBeGreaterThan(100);
    expect(fired('below_market_rent')).toBeGreaterThan(150);
    expect(ds.active.filter(isNew).length).toBeGreaterThanOrEqual(10);
  });

  it('invents every name (no real firms or people)', () => {
    const banned = /\b(CBRE|JLL|Cushman|Newmark|Meridian|Eastdil|Blackstone|Brookfield|Vornado|SL Green|ACRIS|Land Registry)\b/i;
    const t = getMarketTables('nyc');
    for (const s of [...t.owners.map((o) => o.name), ...t.brokers.map((b) => `${b.name} ${b.firm}`), ...t.sources.map((s) => s.name)]) expect(s).not.toMatch(banned);
  });
});

describe('ingest', () => {
  it('normalizes addresses', () => {
    expect(normalizeAddress('412 THORNHOLT ST., NEW YORK, NY')).toBe(normalizeAddress('412 Thornholt Street'));
    expect(normalizeAddress('9 Ashford Ave')).toBe('9 ashford ave');
  });

  it('merges duplicates and quarantines invalid rows with the rule that failed', () => {
    const issues = ds.tables.ingestIssues;
    const merged = issues.filter((i) => i.action === 'merged_duplicate');
    const quarantined = issues.filter((i) => i.action === 'quarantined');
    expect(merged.length).toBeGreaterThanOrEqual(60);
    expect(merged.length).toBeLessThanOrEqual(66);
    expect(quarantined).toHaveLength(MARKET_CONFIGS.nyc.counts.invalid);
    expect(new Set(quarantined.map((i) => i.rule)).size).toBe(7);
    for (const m of merged) expect(ds.factById.has(m.listingId!)).toBe(true);
    expect(ds.tables.rawReceived).toBe(ds.tables.listings.length + issues.length);
  });

  it('keeps the higher-priority feed and catches a near-identical building', () => {
    const base = ds.active[0];
    const row = (rawId: string, sourceId: string, dx = 0, priceF = 1): RawFeedRow => ({
      rawId,
      sourceId,
      property: { ...base.property, id: rawId, address: `${rawId} odd address`, lat: base.property.lat + dx },
      listing: { ...base.listing, id: rawId, askingPrice: base.listing.askingPrice * priceF },
    });
    const ctx = { market: ds.market, asOf: MARKET_AS_OF, submarketIds: new Set([base.submarket.id]), sourcePriority: { a: 0, b: 1 } };
    const r = ingest([row('x2', 'b', 0.0001, 1.01), row('x1', 'a')], ctx);
    expect(r.listings.map((l) => l.id)).toEqual(['x1']);
    expect(r.issues[0].rule).toBe('duplicate_building');
    const far = ingest([row('x1', 'a'), row('x2', 'b', 0.01)], ctx);
    expect(far.listings).toHaveLength(2);
  });
});

describe('comps, signals and fit score', () => {
  it('finds 5–8 similar sales and prices the gap', () => {
    let withComps = 0;
    for (const f of ds.active.slice(0, 400)) {
      const c = an.byId.get(f.id)!.comps;
      if (!c) continue;
      withComps++;
      expect(c.comps.length).toBeLessThanOrEqual(COMP_RULES.max);
      for (const x of c.comps) {
        expect(x.sale.property.assetClass).toBe(f.property.assetClass);
        if (!c.relaxed) {
          expect(x.sizeRatio).toBeGreaterThanOrEqual(0.7);
          expect(x.sizeRatio).toBeLessThanOrEqual(1.3);
          expect(x.monthsAgo).toBeLessThanOrEqual(24.01);
        }
      }
      expect(c.gap).toBeCloseTo(f.pricePerArea / c.weightedPricePerArea - 1, 10);
      expect(c.impliedLow).toBeLessThan(c.impliedValue);
      expect(c.impliedHigh).toBeGreaterThan(c.impliedValue);
    }
    expect(withComps).toBeGreaterThan(350);
  });

  it('weights comps by similarity with a location adjustment', () => {
    const f = ds.active.find((x) => an.byId.get(x.id)!.comps?.comps.length === 8)!;
    const c = compsFor(f, ds)!;
    const w = c.comps.reduce((s, x) => s + x.similarity, 0);
    expect(c.weightedPricePerArea).toBeCloseTo(c.comps.reduce((s, x) => s + x.similarity * x.adjustedPricePerArea, 0) / w, 6);
    const loc = locationIndex(ds.sales);
    for (const x of c.comps) expect(x.locationAdj).toBeCloseTo((loc.get(f.submarket.id) ?? 1) / (loc.get(x.sale.submarket.id) ?? 1), 10);
  });

  it('fires each signal only past its threshold', () => {
    for (const f of ds.active.slice(0, 600)) {
      const a = an.byId.get(f.id)!;
      const keys = a.signals.map((s) => s.key);
      expect(keys.includes('below_comps')).toBe(!!a.comps && a.comps.gap <= -0.15);
      expect(keys.includes('price_cuts')).toBe(f.priceCuts.length >= 2);
      expect(keys.includes('motivated_seller')).toBe(['lender_reo', 'estate', 'fund_end_of_life'].includes(f.owner.ownerType));
      const d = f.loan ? daysBetween(MARKET_AS_OF, f.loan.maturityDate) : -1;
      expect(keys.includes('loan_maturity')).toBe(d >= 0 && d <= 365);
      if (f.listing.inPlaceRent && f.listing.marketRent) expect(keys.includes('below_market_rent')).toBe(f.listing.inPlaceRent / f.listing.marketRent <= 0.8);
      for (const s of a.signals) expect(s.sources.length).toBeGreaterThan(0);
    }
  });

  it('scores 0–100 with lines that add up', () => {
    for (const s of scored.slice(0, 300)) {
      expect(s.fit.score).toBeGreaterThanOrEqual(0);
      expect(s.fit.score).toBeLessThanOrEqual(100);
      expect(Math.round(s.fit.lines.reduce((a, l) => a + l.points, 0))).toBe(s.fit.score);
      expect(s.fit.lines.filter((l) => l.group === 'Signals').reduce((a, l) => a + l.points, 0)).toBeLessThanOrEqual(SIGNAL_CAP);
    }
    const top = topMatches(scored);
    expect(top).toHaveLength(12);
    for (const t of top) {
      expect(t.fit.inBuyBox).toBe(true);
      expect(DEFAULT_BUY_BOX.nyc.assetClasses).toContain(t.fact.property.assetClass);
      expect(t.fit.score).toBeGreaterThanOrEqual(60);
    }
  });

  it('only counts the signals the buy box cares about', () => {
    const s = scored.find((x) => x.signals.some((h) => h.key === 'loan_maturity'))!;
    const without = fitScore(s.fact, s.comps, s.signals, { ...DEFAULT_BUY_BOX.nyc, signals: [] });
    expect(without.lines.some((l) => l.group === 'Signals')).toBe(false);
    expect(without.score).toBeLessThan(s.fit.score);
  });

  it('validates a stored buy box', () => {
    const b = normalizeBuyBox({ assetClasses: ['office', 'castle'], priceMax: -5, signals: ['price_cuts', 'nope'] }, DEFAULT_BUY_BOX.nyc);
    expect(b.assetClasses).toEqual(['office']);
    expect(b.priceMax).toBeNull();
    expect(b.signals).toEqual(['price_cuts']);
    expect(normalizeBuyBox('junk', DEFAULT_BUY_BOX.nyc)).toEqual(DEFAULT_BUY_BOX.nyc);
  });

  it('signals use the listing’s own submarket median for days on market', () => {
    const f = ds.active.find((x) => x.daysOnMarket > 400)!;
    const hits = signalsFor(f, { asOf: MARKET_AS_OF, comps: null, medianDom: 100, areaUnit: 'sf' });
    expect(hits.some((h) => h.key === 'stale')).toBe(true);
    expect(signalsFor(f, { asOf: MARKET_AS_OF, comps: null, medianDom: 300, areaUnit: 'sf' }).some((h) => h.key === 'stale')).toBe(false);
  });
});

describe('market stats', () => {
  it('rolls up inventory, medians and a 24-month trend', () => {
    const rows = marketStats(ds, 'submarket');
    expect(rows.reduce((s, r) => s + r.inventory, 0)).toBe(ds.active.length);
    for (const r of rows) {
      expect(r.trend).toHaveLength(8);
      if (r.cutShare != null) expect(r.cutShare).toBeLessThanOrEqual(1);
    }
    const office = marketStats(ds, 'assetClass', 'office');
    expect(office).toHaveLength(1);
    expect(office[0].inventory).toBe(ds.active.filter((f) => f.property.assetClass === 'office').length);
    // Office prices fall over the period in the generator's trend; the stats should see it.
    expect(office[0].trendChange!).toBeLessThan(0.02);
  });
});

describe('filters and SQL', () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(readFileSync('db/schema.sql', 'utf8'));
    await db.exec(tablesToSql(getMarketTables('nyc')));
    await db.exec(tablesToSql(getMarketTables('london')));
    await db.exec(scoresToSql('nyc', scored));
  }, 120_000);

  const cases: Partial<ListingFilter>[] = [
    {},
    { assetClasses: ['office'], districts: ['Manhattan'], priceMax: 80_000_000 },
    { capMin: 0.06, occMax: 0.75 },
    { signals: ['loan_maturity', 'occupancy_rollover'] },
    { loanMaturesFrom: '2027-01-01', loanMaturesTo: '2027-12-31', assetClasses: ['office', 'retail'] },
    { ppaMax: 600, yearBuiltMin: 1950, domMin: 90, areaMin: 20_000 },
    { inBuyBoxOnly: true, minFit: 60 },
    { submarketIds: ['nyc-sm-midtown-south', 'nyc-sm-chelsea'], sort: 'price', sortDir: 'asc' },
  ];

  it('in-memory and SQL results agree, row for row', async () => {
    for (const c of cases) {
      const f = { ...EMPTY_FILTER, ...c };
      const mem = filterListings(scored, f);
      const q = buildListingSql('nyc', f, { limit: 5000 });
      const r = await db.query<{ id: string }>(q.sql, q.params);
      expect(r.rows.length, JSON.stringify(c)).toBe(mem.length);
      if (c.sort) expect(r.rows.map((x) => x.id)).toEqual(mem.map((m) => m.fact.id));
      else expect(new Set(r.rows.map((x) => x.id))).toEqual(new Set(mem.map((m) => m.fact.id)));
      const n = buildListingSql('nyc', f, { count: true });
      expect((await db.query<{ n: number }>(n.sql, n.params)).rows[0].n).toBe(mem.length);
    }
  });

  it('never puts values in the SQL text', () => {
    const q = buildListingSql('nyc', { ...EMPTY_FILTER, districts: ["Manhattan'; DROP TABLE listings; --"], priceMax: 5 });
    expect(q.sql).not.toContain('DROP');
    expect(q.params).toContain(5);
  });

  it('runs every saved query', async () => {
    for (const s of SAVED_QUERIES) {
      expect(isReadOnlySql(s.sql), s.id).toBe(true);
      const r = await db.query(s.sql);
      // Public-record queries run here on empty tables; tests/recordsSql.test.ts runs them on real fixture rows.
      if (!s.id.startsWith('pr-')) expect(r.rows.length, s.id).toBeGreaterThan(0);
    }
  });

  it('loads every row', async () => {
    const t = getMarketTables('nyc');
    const n = async (sql: string) => (await db.query<{ n: number }>(sql)).rows[0].n;
    expect(await n(`SELECT count(*)::int AS n FROM listings l JOIN properties p ON p.id = l.property_id WHERE p.market_id = 'nyc'`)).toBe(t.listings.length);
    expect(await n(`SELECT count(*)::int AS n FROM markets`)).toBe(2);
    expect(await n(`SELECT count(*)::int AS n FROM listing_scores`)).toBe(scored.length);
  });

  it('guards the console to read-only statements', () => {
    expect(isReadOnlySql('select 1')).toBe(true);
    expect(isReadOnlySql("SELECT * FROM owners WHERE name = 'drop'")).toBe(true);
    expect(isReadOnlySql('DELETE FROM listings')).toBe(false);
    expect(isReadOnlySql('select 1; drop table listings')).toBe(false);
    expect(isReadOnlySql('with x as (delete from listings returning *) select * from x')).toBe(false);
  });

  it('normalizes a filter from untrusted input', () => {
    const f = normalizeFilter({ assetClasses: ['office', 'spaceport'], capMin: 6.5, occMax: 75, districts: ['Manhattan', 'Atlantis'], sort: 'bogus' }, { districts: ['Manhattan'], submarketIds: [] });
    expect(f.assetClasses).toEqual(['office']);
    expect(f.capMin).toBeCloseTo(0.065);
    expect(f.occMax).toBeCloseTo(0.75);
    expect(f.districts).toEqual(['Manhattan']);
    expect(f.sort).toBe('fit');
  });
});

describe('global markets', () => {
  it('generates London from the same code path in GBP and square metres', () => {
    const l = getDataset('london');
    expect(l.market.currency).toBe('GBP');
    expect(l.market.areaUnit).toBe('sqm');
    expect(l.active.length).toBeGreaterThanOrEqual(290);
    expect(topMatches(scoreMarket(l, DEFAULT_BUY_BOX.london)).length).toBeGreaterThan(5);
  });

  it('formats local and normalized units', () => {
    const local = unitView({ currency: 'GBP', areaUnit: 'sqm' }, false);
    const usd = unitView({ currency: 'GBP', areaUnit: 'sqm' }, true);
    expect(moneyShort(10_000_000, local)).toBe('£10.00M');
    expect(moneyShort(10_000_000, usd)).toBe('$12.70M');
    expect(perArea(1076.39, local)).toBe('£1,076/sq m');
    expect(perArea(1076.39, usd)).toBe('$127/SF');
    expect(area(100, usd)).toBe('1,076 SF');
    expect(money(5, unitView({ currency: 'USD', areaUnit: 'sf' }, true))).toBe('$5');
  });
});

describe('market quick underwrite, memo and pipeline', () => {
  const flat = { ...DEFAULT_UNDERWRITE, noiGrowth: 0, exitCapSpread: 0, closingCosts: 0, sellingCosts: 0 };
  const income = scored.find((s) => s.fact.listing.noiInPlace != null && s.fact.listing.noiInPlace > 0 && s.fact.listing.occupancy != null && s.fact.listing.occupancy < 0.8)!;

  it('unlevered IRR equals the cap rate when nothing changes (hand check)', () => {
    // Buy at 6% cap, flat NOI, sell at the same cap with no costs: the unlevered IRR is exactly 6%.
    const price = 10_000_000;
    const x = { ...income, comps: null, fact: { ...income.fact, capRate: 0.06, listing: { ...income.fact.listing, askingPrice: price, noiInPlace: 600_000 } } };
    const u = quickUnderwrite(x, flat);
    expect(u.capRate).toBeCloseTo(0.06, 10);
    expect(u.inPlace!.exitCap).toBeCloseTo(0.06, 10);
    expect(u.inPlace!.exitValue).toBeCloseTo(price, 2);
    expect(u.inPlace!.unleveredIrr!).toBeCloseTo(0.06, 6);
  });

  it('sizes the loan as the smallest of the three limits', () => {
    const u = quickUnderwrite(income);
    const s = u.sizing!;
    const min = Math.min(...s.limits.map((l) => l.loan));
    // shared/debt.ts rounds the loan down to the nearest $10,000.
    expect(s.maxLoan).toBeLessThanOrEqual(min);
    expect(s.maxLoan).toBeGreaterThan(min - 10_000);
  });

  it('value-add stabilized NOI follows its formula', () => {
    const u = quickUnderwrite(income);
    const l = income.fact.listing;
    const occLift = Math.max(1, DEFAULT_UNDERWRITE.stabilizedOccupancy / l.occupancy!);
    const rentLift = l.inPlaceRent && l.marketRent ? Math.max(1, l.marketRent / l.inPlaceRent) : 1;
    expect(u.stabilizedNoi!).toBeCloseTo(l.noiInPlace! * occLift * rentLift, 2);
    expect(u.valueAdd!.capex).toBeCloseTo((u.stabilizedNoi! - l.noiInPlace!) * DEFAULT_UNDERWRITE.capexPerNoiDollar, 2);
  });

  it('development sites get a note, not returns', () => {
    const dev = scored.find((s) => s.fact.property.assetClass === 'development')!;
    const u = quickUnderwrite(dev);
    expect(u.inPlace).toBeNull();
    expect(u.note).toMatch(/Development site/);
  });

  it('every screening memo passes the grounding check, in both markets', () => {
    for (const id of ['nyc', 'london'] as const) {
      const d = getDataset(id);
      const units = unitView(d.market, false);
      for (const s of scoreMarket(d, DEFAULT_BUY_BOX[id])) {
        const u = quickUnderwrite(s);
        const facts = memoFacts(s, s.fit, u, units);
        const g = checkNumbersGrounded(screeningMemo(s, s.fit, u, facts), facts);
        expect(g.ungrounded, s.fact.id).toEqual([]);
      }
    }
  });

  it('builds a Screening-stage pipeline deal linked to the listing', () => {
    const top = topMatches(scored)[0]!;
    const u = quickUnderwrite(top);
    const d = pipelineDealFromListing(top, top.fit, u, { owner: 'Avery Chen', now: '2026-12-07T15:00:00Z', marketId: 'nyc', currency: 'USD', areaUnit: 'sf' });
    expect(d.stage).toBe('Screening');
    expect(d.source).toBe('market');
    expect(d.marketListingId).toBe(top.fact.id);
    expect(d.fitScore).toBe(top.fit.score);
    expect(d.signals).toEqual(top.signals.map((s) => s.key));
    expect(d.price).toBe(top.fact.listing.askingPrice);
  });

  it('converts London deals to USD and SF at the sample rate', () => {
    const ldn = getDataset('london');
    const s = scoreMarket(ldn, DEFAULT_BUY_BOX.london).find((x) => x.fact.listing.noiInPlace)!;
    const u = quickUnderwrite(s);
    const d = pipelineDealFromListing(s, s.fit, u, { owner: 'Avery Chen', now: '2026-12-07T15:00:00Z', marketId: 'london', currency: 'GBP', areaUnit: 'sqm' });
    expect(d.price).toBe(Math.round(s.fact.listing.askingPrice * SAMPLE_FX_TO_USD.GBP!));
    expect(d.rsf).toBe(Math.round(s.fact.property.grossArea * SF_PER_SQM));
    expect(d.note).toMatch(/sample FX/);
  });
});

describe('landing page funnel', () => {
  it('quotes the real New York numbers under the default buy box', () => {
    expect(NYC_SAMPLE_FUNNEL.active).toBe(scored.length);
    expect(NYC_SAMPLE_FUNNEL.inBuyBox).toBe(scored.filter((s) => s.fit.inBuyBox).length);
    expect(NYC_SAMPLE_FUNNEL.topMatches).toBe(topMatches(scored).length);
  });
});
