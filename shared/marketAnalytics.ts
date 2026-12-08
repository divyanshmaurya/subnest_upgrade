// Runs comps, signals and the fit score over a whole market, and the market statistics.
// Comps and signals do not depend on the buy box, so they are computed once per market;
// scores are recomputed when the buy box changes.

import { addMonths } from './dates.js';
import { compsFor, salesByAssetClass, type CompsResult } from './marketComps.js';
import type { ListingFact, MarketDataset } from './marketDataset.js';
import { fitScore, type BuyBox, type FitScore } from './marketScore.js';
import { signalsFor, type SignalHit } from './marketSignals.js';
import type { AssetClass } from './marketTypes.js';

export interface ListingAnalysis {
  fact: ListingFact;
  comps: CompsResult | null;
  signals: SignalHit[];
}

export interface ScoredListing extends ListingAnalysis {
  fit: FitScore;
}

export interface MarketAnalysis {
  byId: Map<string, ListingAnalysis>;
  /** Median days on market for active listings, keyed `${submarketId}|${assetClass}`. */
  medianDom: Map<string, number>;
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const analysisCache = new WeakMap<MarketDataset, MarketAnalysis>();

export function analyzeMarket(ds: MarketDataset): MarketAnalysis {
  const hit = analysisCache.get(ds);
  if (hit) return hit;
  const groups = new Map<string, number[]>();
  for (const f of ds.active) {
    const k = `${f.submarket.id}|${f.property.assetClass}`;
    groups.set(k, [...(groups.get(k) ?? []), f.daysOnMarket]);
  }
  const medianDom = new Map([...groups].map(([k, v]) => [k, median(v)!]));
  const byClass = salesByAssetClass(ds.sales);
  const byId = new Map<string, ListingAnalysis>();
  for (const f of ds.facts) {
    const comps = compsFor(f, ds, byClass);
    const signals = signalsFor(f, { asOf: ds.asOf, comps, medianDom: medianDom.get(`${f.submarket.id}|${f.property.assetClass}`) ?? null, areaUnit: ds.market.areaUnit });
    byId.set(f.id, { fact: f, comps, signals });
  }
  const out = { byId, medianDom };
  analysisCache.set(ds, out);
  return out;
}

/** Scores every active listing against the buy box, best first. */
export function scoreMarket(ds: MarketDataset, box: BuyBox): ScoredListing[] {
  const a = analyzeMarket(ds);
  return ds.active
    .map((f) => {
      const x = a.byId.get(f.id)!;
      return { ...x, fit: fitScore(f, x.comps, x.signals, box) };
    })
    .sort((p, q) => q.fit.score - p.fit.score || p.fact.id.localeCompare(q.fact.id));
}

export const TOP_MATCHES = 12;

export function topMatches(scored: ScoredListing[], n = TOP_MATCHES): ScoredListing[] {
  return scored.filter((s) => s.fit.inBuyBox).slice(0, n);
}

/** Listed on the as-of date or the day before. */
export function isNew(f: ListingFact): boolean {
  return f.daysOnMarket <= 1;
}

// ------------------------------------------------------------------ market statistics

export interface StatRow {
  key: string;
  submarketId: string | null;
  submarket: string;
  district: string;
  assetClass: AssetClass | null;
  inventory: number;
  medianAskPerArea: number | null;
  /** Median cap rate of closed sales in the last 12 months. */
  medianCapRate: number | null;
  medianDom: number | null;
  /** Share of active listings with at least one price cut. */
  cutShare: number | null;
  /** Median sale price per area by quarter, oldest first (8 quarters = 24 months). */
  trend: (number | null)[];
  sales24m: number;
  /** Last quarter with sales ÷ first quarter with sales − 1. */
  trendChange: number | null;
}

export type StatGrouping = 'submarket' | 'assetClass' | 'submarketClass';

export function marketStats(ds: MarketDataset, grouping: StatGrouping, filterClass?: AssetClass | null): StatRow[] {
  const keyOf = (smId: string, cls: AssetClass) => (grouping === 'submarket' ? smId : grouping === 'assetClass' ? cls : `${smId}|${cls}`);
  const rows = new Map<string, { sm: string | null; cls: AssetClass | null; listings: ListingFact[]; sales: MarketDataset['sales'] }>();
  const ensure = (smId: string, cls: AssetClass) => {
    const k = keyOf(smId, cls);
    let r = rows.get(k);
    if (!r) {
      r = { sm: grouping === 'assetClass' ? null : smId, cls: grouping === 'submarket' ? null : cls, listings: [], sales: [] };
      rows.set(k, r);
    }
    return r;
  };
  for (const f of ds.active) {
    if (filterClass && f.property.assetClass !== filterClass) continue;
    ensure(f.submarket.id, f.property.assetClass).listings.push(f);
  }
  for (const s of ds.sales) {
    if (filterClass && s.property.assetClass !== filterClass) continue;
    ensure(s.submarket.id, s.property.assetClass).sales.push(s);
  }
  const q0 = addMonths(ds.asOf, -24);
  const y1 = addMonths(ds.asOf, -12);
  const out: StatRow[] = [];
  for (const [key, r] of rows) {
    const sm = r.sm ? ds.submarketById.get(r.sm)! : null;
    const recent = r.sales.filter((s) => s.sale.closedOn > q0);
    const trend: (number | null)[] = [];
    for (let q = 0; q < 8; q++) {
      const from = addMonths(q0, q * 3);
      const to = addMonths(q0, q * 3 + 3);
      trend.push(median(recent.filter((s) => s.sale.closedOn > from && s.sale.closedOn <= to).map((s) => s.pricePerArea)));
    }
    const firstQ = trend.find((x) => x != null) ?? null;
    const lastQ = [...trend].reverse().find((x) => x != null) ?? null;
    out.push({
      key,
      submarketId: r.sm,
      submarket: sm?.name ?? 'All submarkets',
      district: sm?.district ?? ds.market.name,
      assetClass: r.cls,
      inventory: r.listings.length,
      medianAskPerArea: median(r.listings.map((f) => f.pricePerArea)),
      medianCapRate: median(r.sales.filter((s) => s.sale.closedOn > y1 && s.sale.capRate != null).map((s) => s.sale.capRate!)),
      medianDom: median(r.listings.map((f) => f.daysOnMarket)),
      cutShare: r.listings.length ? r.listings.filter((f) => f.priceCuts.length > 0).length / r.listings.length : null,
      trend,
      sales24m: recent.length,
      trendChange: firstQ && lastQ && firstQ !== lastQ ? lastQ / firstQ - 1 : null,
    });
  }
  return out.sort((a, b) => b.inventory - a.inventory || a.key.localeCompare(b.key));
}
