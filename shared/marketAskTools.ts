// Market tools for the assistant: search listings, comps for one listing, submarket statistics
// and today's top matches. They run the same tested code as the Market page over the same
// deterministic dataset, so a number in the chat matches the number on screen.

import type { AskData, ToolDeclaration, ToolOutput } from './askTools.js';
import { scoreMarket, topMatches as rankTop, marketStats as statsFor, type ScoredListing } from './marketAnalytics.js';
import { getDataset, type MarketDataset } from './marketDataset.js';
import { buildListingSql, filterListings, normalizeFilter, sqlWithParams, type ListingFilter } from './marketQuery.js';
import { filterChips, parseContextFor } from './marketParse.js';
import { DEFAULT_BUY_BOX, normalizeBuyBox, type BuyBox } from './marketScore.js';
import { ASSET_CLASSES, ASSET_LABEL, type AssetClass, type MarketId } from './marketTypes.js';
import { area, money, moneyShort, perArea, unitView, type UnitView } from './marketUnits.js';
import { SIGNAL_KEYS } from './marketSignals.js';
import type { SourceRef } from './types.js';

export interface AskMarket {
  marketId: MarketId;
  buyBox?: BuyBox;
}

type Args = Record<string, unknown>;
type Runner = (args: Args, data: AskData) => ToolOutput;

const pct = (x: number | null | undefined, d = 1) => (x == null ? 'not available' : `${(x * 100).toFixed(d)}%`);
const NO_MARKET = { result: { error: 'No market is selected.' }, sources: [] };

const cache = new Map<string, { ds: MarketDataset; scored: ScoredListing[]; units: UnitView }>();

function load(data: AskData) {
  const mk = data.market;
  if (!mk || (mk.marketId !== 'nyc' && mk.marketId !== 'london')) return null;
  const box = normalizeBuyBox(mk.buyBox, DEFAULT_BUY_BOX[mk.marketId]);
  const key = `${mk.marketId}:${JSON.stringify(box)}`;
  let hit = cache.get(key);
  if (!hit) {
    const ds = getDataset(mk.marketId);
    hit = { ds, scored: scoreMarket(ds, box), units: unitView(ds.market, false) };
    if (cache.size > 8) cache.clear();
    cache.set(key, hit);
  }
  return hit;
}

function listingView(s: ScoredListing, u: UnitView) {
  const f = s.fact;
  return {
    id: f.id,
    name: f.property.buildingName ?? f.property.address,
    assetClass: ASSET_LABEL[f.property.assetClass],
    submarket: `${f.submarket.name}, ${f.submarket.district}`,
    askingPrice: moneyShort(f.listing.askingPrice, u),
    capRate: pct(f.capRate, 2),
    pricePerArea: perArea(f.pricePerArea, u),
    size: area(f.property.grossArea, u),
    occupancy: pct(f.listing.occupancy, 0),
    daysOnMarket: f.daysOnMarket,
    fitScore: s.fit.score,
    inBuyBox: s.fit.inBuyBox,
    versusComps: s.comps ? `${s.comps.gap <= 0 ? pct(-s.comps.gap, 0) + ' below' : pct(s.comps.gap, 0) + ' above'} ${s.comps.comps.length} comps` : 'not enough comps',
    signals: s.signals.map((h) => `${h.label}: ${h.value}`),
  };
}

const listingSource = (s: ScoredListing, u: UnitView): SourceRef => ({
  kind: 'listing',
  id: s.fact.id,
  label: `${s.fact.property.buildingName ?? s.fact.property.address} (${s.fact.id})`,
  detail: `${ASSET_LABEL[s.fact.property.assetClass]} · ${s.fact.submarket.name} · ${moneyShort(s.fact.listing.askingPrice, u)} · fit ${s.fit.score}`,
});

const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** Turns tool arguments into a validated filter (submarkets may be given by name). */
export function filterFromArgs(args: Args, ds: MarketDataset): ListingFilter {
  const ctx = parseContextFor(ds);
  const lower = (s: string) => s.trim().toLowerCase();
  const subIds = strs(args.submarkets)
    .map((n) => ctx.submarkets.find((s) => lower(s.name) === lower(n) || s.id === n)?.id)
    .filter((x): x is string => !!x);
  const districts = strs(args.districts)
    .map((n) => ctx.districts.find((d) => lower(d) === lower(n).replace(/^the /, '')))
    .filter((x): x is string => !!x);
  return normalizeFilter({ ...args, submarketIds: subIds, districts }, { districts: ctx.districts, submarketIds: ctx.submarkets.map((s) => s.id) });
}

const n = (args: Args, k: string) => (typeof args[k] === 'number' && Number.isFinite(args[k] as number) ? (args[k] as number) : null);

export const MARKET_TOOLS: Record<string, { decl: ToolDeclaration; run: Runner }> = {
  searchListings: {
    decl: {
      name: 'searchListings',
      description:
        'Search the active for-sale listings in the selected market (fictional sample data) with a filter. Returns the match count, the filters applied, the parameterized SQL, and the top listings with asking price, cap rate, price per area, occupancy, fit score against the buy box, discount to comps and the signals that fired. Money is the full amount in the market currency; cap rates and occupancy are ratios (0.06 = 6%). "Value-add" usually means occMax 0.8.',
      parameters: {
        type: 'object',
        properties: {
          assetClasses: { type: 'array', items: { type: 'string', enum: [...ASSET_CLASSES] } },
          districts: { type: 'array', items: { type: 'string' }, description: 'Boroughs (NYC) or London boroughs' },
          submarkets: { type: 'array', items: { type: 'string' }, description: 'Neighborhood names, e.g. "Williamsburg"' },
          priceMin: { type: 'number' },
          priceMax: { type: 'number' },
          capMin: { type: 'number' },
          capMax: { type: 'number' },
          occMin: { type: 'number' },
          occMax: { type: 'number' },
          areaMin: { type: 'number' },
          areaMax: { type: 'number' },
          signals: { type: 'array', items: { type: 'string', enum: [...SIGNAL_KEYS] } },
          inBuyBoxOnly: { type: 'boolean' },
          sort: { type: 'string', enum: ['fit', 'price', 'capRate', 'pricePerArea', 'daysOnMarket', 'occupancy', 'area', 'gapToComps'] },
          sortDir: { type: 'string', enum: ['asc', 'desc'] },
          limit: { type: 'integer', description: 'Listings to return, 1-15 (default 8)' },
        },
      },
    },
    run: (args, data) => {
      const m = load(data);
      if (!m) return NO_MARKET;
      const filter = filterFromArgs(args, m.ds);
      const rows = filterListings(m.scored, filter);
      const limit = Math.max(1, Math.min(15, Math.round(n(args, 'limit') ?? 8)));
      const top = rows.slice(0, limit);
      const ctx = parseContextFor(m.ds);
      const chips = filterChips(filter, ctx, { money: (x) => moneyShort(x, m.units), perArea: (x) => perArea(x, m.units), area: (x) => area(x, m.units) });
      return {
        result: {
          market: m.ds.market.name,
          sampleData: true,
          matchCount: rows.length,
          activeListings: m.scored.length,
          filtersApplied: chips.map((c) => c.label),
          sortedBy: `${filter.sort} ${filter.sortDir}`,
          sql: sqlWithParams(buildListingSql(m.ds.id, filter, { limit })),
          listings: top.map((s) => listingView(s, m.units)),
        },
        sources: [
          ...top.map((s) => listingSource(s, m.units)),
          { kind: 'formula', id: 'formula-fit', label: 'Fit score', detail: 'Mandate 30 + pricing 25 + signals up to 45 points, against the saved buy box.' },
        ],
      };
    },
  },

  compsFor: {
    decl: {
      name: 'compsFor',
      description:
        'Comparable closed sales for one listing (by listing id such as NYC-L-00920, or a building name fragment): each comp with its date, size, sale price per area adjusted for location, cap rate and similarity weight, plus the weighted value and the listing’s discount or premium to comps.',
      parameters: { type: 'object', properties: { listing: { type: 'string' } }, required: ['listing'] },
    },
    run: (args, data) => {
      const m = load(data);
      if (!m) return NO_MARKET;
      const q = typeof args.listing === 'string' ? args.listing.trim().toLowerCase() : '';
      if (!q) return { result: { error: 'Give a listing id or building name.' }, sources: [] };
      const s =
        m.scored.find((x) => x.fact.id.toLowerCase() === q) ??
        m.scored.find((x) => (x.fact.property.buildingName ?? '').toLowerCase().includes(q) || x.fact.property.address.toLowerCase().includes(q));
      if (!s) return { result: { error: `No active listing matches "${args.listing}".` }, sources: [] };
      const c = s.comps;
      if (!c) return { result: { listing: listingView(s, m.units), comps: [], note: 'Fewer than the minimum comparable sales, even after relaxing the rules.' }, sources: [listingSource(s, m.units)] };
      return {
        result: {
          listing: listingView(s, m.units),
          weightedValuePerArea: perArea(c.weightedPricePerArea, m.units),
          impliedValue: `${money(c.impliedValue, m.units)} (range ${moneyShort(c.impliedLow, m.units)} to ${moneyShort(c.impliedHigh, m.units)})`,
          gap: `${c.gap <= 0 ? pct(-c.gap) + ' below' : pct(c.gap) + ' above'} comps`,
          weightedCapRate: pct(c.weightedCapRate, 2),
          rulesUsed: c.relaxed ? 'relaxed rules (too few strict matches)' : 'strict rules',
          comps: c.comps.map((x) => ({
            saleId: x.sale.sale.id,
            name: x.sale.property.buildingName ?? x.sale.property.address,
            submarket: x.sale.submarket.name,
            closed: x.sale.sale.closedOn,
            size: area(x.sale.property.grossArea, m.units),
            salePricePerArea: perArea(x.sale.pricePerArea, m.units),
            locationAdjustedPerArea: perArea(x.adjustedPricePerArea, m.units),
            capRate: pct(x.sale.sale.capRate, 2),
            similarity: x.similarity.toFixed(2),
          })),
        },
        sources: [
          listingSource(s, m.units),
          ...c.comps.map((x) => ({
            kind: 'listing' as const,
            id: x.sale.sale.id,
            label: `Sale ${x.sale.sale.id}: ${x.sale.property.buildingName ?? x.sale.property.address}`,
            detail: `${x.sale.sale.closedOn} · ${perArea(x.sale.pricePerArea, m.units)}`,
          })),
          { kind: 'formula', id: 'formula-comps', label: 'Comps gap', detail: 'Asking price per area ÷ similarity-weighted, location-adjusted comps price per area − 1.' },
        ],
      };
    },
  },

  marketStats: {
    decl: {
      name: 'marketStats',
      description:
        'Submarket statistics for the selected market: active listings, median asking price per area, median sale cap rate, median days on market, share of listings with price cuts, and the 24-month change in median sale price per area. Optionally for one asset class and/or one district.',
      parameters: { type: 'object', properties: { assetClass: { type: 'string', enum: [...ASSET_CLASSES] }, district: { type: 'string' } } },
    },
    run: (args, data) => {
      const m = load(data);
      if (!m) return NO_MARKET;
      const cls = (ASSET_CLASSES as readonly string[]).includes(args.assetClass as string) ? (args.assetClass as AssetClass) : null;
      const district = typeof args.district === 'string' ? args.district.trim().toLowerCase().replace(/^the /, '') : null;
      const rows = statsFor(m.ds, 'submarket', cls).filter((r) => !district || r.district.toLowerCase() === district);
      return {
        result: {
          market: m.ds.market.name,
          assetClass: cls ? ASSET_LABEL[cls] : 'all',
          submarkets: rows.map((r) => ({
            submarket: r.submarket,
            district: r.district,
            activeListings: r.inventory,
            medianAskPerArea: perArea(r.medianAskPerArea, m.units),
            medianSaleCapRate: pct(r.medianCapRate, 2),
            medianDaysOnMarket: r.medianDom != null ? Math.round(r.medianDom) : 'not available',
            shareWithPriceCuts: pct(r.cutShare, 0),
            salesLast24Months: r.sales24m,
            priceChange24Months: r.trendChange != null ? `${r.trendChange > 0 ? '+' : ''}${(r.trendChange * 100).toFixed(0)}%` : 'not available',
          })),
        },
        sources: [{ kind: 'formula', id: 'formula-stats', label: 'Market statistics', detail: 'Medians over active listings (asking) and closed sales in the last 24 months (cap rate, trend).' }],
      };
    },
  },

  topMatches: {
    decl: {
      name: 'topMatches',
      description: "Today's highest fit scores inside the buy box, with the score breakdown and the signals behind each.",
      parameters: { type: 'object', properties: { limit: { type: 'integer', description: '1-12, default 5' } } },
    },
    run: (args, data) => {
      const m = load(data);
      if (!m) return NO_MARKET;
      const limit = Math.max(1, Math.min(12, Math.round(n(args, 'limit') ?? 5)));
      const top = rankTop(m.scored).slice(0, limit);
      const box = normalizeBuyBox(data.market?.buyBox, DEFAULT_BUY_BOX[m.ds.id]);
      return {
        result: {
          market: m.ds.market.name,
          buyBox: {
            assetClasses: box.assetClasses.map((c) => ASSET_LABEL[c]),
            areas: box.districts.length ? box.districts : 'all',
            price: `${box.priceMin != null ? moneyShort(box.priceMin, m.units) : 'any'} to ${box.priceMax != null ? moneyShort(box.priceMax, m.units) : 'any'}`,
          },
          inBuyBox: m.scored.filter((s) => s.fit.inBuyBox).length,
          matches: top.map((s) => ({
            ...listingView(s, m.units),
            scoreBreakdown: s.fit.lines.filter((l) => l.points > 0).map((l) => `${l.label} ${l.points}/${l.max}`),
          })),
        },
        sources: [
          ...top.map((s) => listingSource(s, m.units)),
          { kind: 'formula', id: 'formula-fit', label: 'Fit score', detail: 'Mandate 30 + pricing 25 + signals up to 45 points, against the saved buy box.' },
        ],
      };
    },
  },
};
