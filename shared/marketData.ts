// Seeded generator for the Market database. Same seed, same rows, every time, on every
// machine (browser, server, tests and db/seed.ts all call this). All names, addresses, owners,
// brokers and lenders are invented; submarket names and centroids are real places.
//
// The numbers hang together the way a market does: a building's value per area is
// stabilized NOI ÷ a cap rate that depends on the asset class and the submarket's tier; the
// asking price sits near that value; closed sales follow the same rule with a 36-month price
// trend per asset class. On top of that, stories are planted on purpose so the signals have
// something to find: listings priced well under comps, repeated price cuts, loans maturing
// within a year on half-empty buildings, unused development rights, below-market rents,
// motivated sellers, plus duplicate and invalid feed rows for the ingest report.

import { addDays, addMonths } from './dates.js';
import { MARKET_AS_OF, MARKET_CONFIGS, PROFILE_MIX, type MarketConfig, type SubmarketDef, type Tier } from './marketConfig.js';
import { makeRng } from './marketGeo.js';
import { ingest, type RawFeedRow } from './marketIngest.js';
import type {
  AssetClass,
  BuildingClass,
  Broker,
  BuyerType,
  LenderType,
  Listing,
  ListingStatus,
  Loan,
  MarketId,
  MarketTables,
  Owner,
  OwnerType,
  PriceChange,
  Property,
  Sale,
  Source,
  Submarket,
} from './marketTypes.js';

// ------------------------------------------------------------------ economics (NYC, USD/SF)

/** Market rent at tier 1, USD per SF per year (hotel: revenue-equivalent). */
const BASE_RENT: Record<Exclude<AssetClass, 'development'>, number> = {
  office: 85,
  retail: 120,
  multifamily: 68,
  mixed_use: 78,
  hotel: 120,
  industrial: 38,
};
/** NOI as a share of rent at full occupancy. */
export const NOI_MARGIN: Record<Exclude<AssetClass, 'development'>, number> = {
  office: 0.55,
  retail: 0.68,
  multifamily: 0.55,
  mixed_use: 0.6,
  hotel: 0.32,
  industrial: 0.8,
};
const BASE_CAP: Record<Exclude<AssetClass, 'development'>, number> = {
  office: 0.065,
  retail: 0.06,
  multifamily: 0.05,
  mixed_use: 0.055,
  hotel: 0.0725,
  industrial: 0.0525,
};
const TIER_RENT: Record<Tier, number> = { 1: 1, 2: 0.82, 3: 0.62, 4: 0.48 };
const TIER_CAP: Record<Tier, number> = { 1: -0.004, 2: 0, 3: 0.0045, 4: 0.0085 };
/** Land value per buildable SF, tier 1..4. */
const DEV_VALUE: Record<Tier, number> = { 1: 430, 2: 310, 3: 190, 4: 125 };
const CLASS_RENT: Record<BuildingClass, number> = { A: 1.07, B: 1, C: 0.93 };
/** Annual price trend used to date closed sales. */
export const ANNUAL_TREND: Record<AssetClass, number> = {
  office: -0.04,
  retail: -0.01,
  multifamily: 0.02,
  mixed_use: 0.005,
  hotel: 0.01,
  industrial: 0.03,
  development: 0,
};
/** Median gross area in SF (development: lot area). */
const SIZE_MEDIAN: Record<AssetClass, [number, number]> = {
  office: [210_000, 70_000],
  retail: [16_000, 12_000],
  multifamily: [65_000, 38_000],
  mixed_use: [24_000, 16_000],
  hotel: [130_000, 70_000],
  industrial: [90_000, 70_000],
  development: [14_000, 18_000],
};

// ------------------------------------------------------------------ invented names

const SYL_A = ['Ash', 'Bram', 'Cal', 'Dun', 'Elm', 'Fen', 'Hal', 'Kes', 'Lind', 'Mar', 'Nor', 'Oak', 'Pem', 'Quill', 'Rav', 'Sel', 'Thorn', 'Wyn', 'Corv', 'Hask', 'Brin', 'Tal', 'Vell', 'Strom'];
const SYL_B = ['mere', 'wick', 'ford', 'ley', 'ridge', 'holt', 'stead', 'combe', 'brook', 'field', 'gate', 'more', 'ton', 'vale', 'den', 'well'];
const FIRST = ['Avery', 'Jordan', 'Casey', 'Morgan', 'Riley', 'Quinn', 'Taylor', 'Rowan', 'Emerson', 'Harper', 'Sasha', 'Reese', 'Dana', 'Blair', 'Kendall', 'Parker', 'Logan', 'Jamie'];
const NYC_FIRMS = ['Ashby Crane Advisors', 'Kestrel & Lowe', 'Corbel Street Advisors', 'Halden Investment Sales', 'Pembury Realty Partners', 'Wexley Capital Markets', 'Marrow Lane Brokerage', 'Tessaly Partners', 'Greyfriar Sales Group'];
const LDN_FIRMS = ['Holloway Stone', 'Brannock & Peel', 'Sefton Grey Agency', 'Larkhill Capital Markets'];

function word(r: () => number): string {
  return SYL_A[Math.floor(r() * SYL_A.length)] + SYL_B[Math.floor(r() * SYL_B.length)];
}

// ------------------------------------------------------------------ helpers

function tools(seed: number) {
  const r = makeRng(seed);
  const uni = (a: number, b: number) => a + (b - a) * r();
  const int = (a: number, b: number) => Math.floor(uni(a, b + 1));
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
  const chance = (p: number) => r() < p;
  const weighted = <K extends string>(w: Record<K, number>): K => {
    const entries = Object.entries(w) as [K, number][];
    const total = entries.reduce((s, [, v]) => s + v, 0);
    let x = r() * total;
    for (const [k, v] of entries) {
      if ((x -= v) < 0) return k;
    }
    return entries[entries.length - 1][0];
  };
  /** Log-normal around a median; spread is the log standard deviation. */
  const logn = (median: number, spread: number) => {
    const g = Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
    return median * Math.exp(g * spread);
  };
  return { r, uni, int, pick, chance, weighted, logn };
}

type Tools = ReturnType<typeof tools>;

function roundPrice(p: number): number {
  const step = p >= 20_000_000 ? 100_000 : p >= 2_000_000 ? 25_000 : 5_000;
  return Math.max(step, Math.round(p / step) * step);
}

const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;

function zoningFor(cfg: MarketConfig, cls: AssetClass, sm: SubmarketDef, t: Tools): { zoning: string; far: number } {
  if (cfg.market.id === 'london') {
    const ratio = { 1: 8, 2: 5, 3: 3.5, 4: 2.5 }[sm.tier];
    const use = { office: 'Class E', retail: 'Class E', multifamily: 'C3 residential', mixed_use: 'Mixed E / C3', hotel: 'C1 hotel', industrial: 'B8 storage', development: 'Mixed E / C3' }[cls];
    return { zoning: `${use} (plot ratio ${ratio})`, far: ratio };
  }
  if (cls === 'industrial') return t.pick([{ zoning: 'M1-2', far: 2 }, { zoning: 'M2-1', far: 2 }, { zoning: 'M1-4', far: 2 }]);
  if (sm.tier === 1 && (cls === 'office' || cls === 'hotel')) return t.pick([{ zoning: 'C5-3', far: 15 }, { zoning: 'C6-6', far: 15 }, { zoning: 'C6-4', far: 10 }]);
  if (sm.tier === 1) return t.pick([{ zoning: 'C6-2', far: 6.02 }, { zoning: 'C6-4', far: 10 }, { zoning: 'R8', far: 6.02 }]);
  if (sm.tier === 2) return t.pick([{ zoning: 'R8', far: 6.02 }, { zoning: 'C6-2', far: 6.02 }, { zoning: 'R7A', far: 4 }, { zoning: 'M1-6', far: 10 }]);
  if (sm.profile === 'industrial') return t.pick([{ zoning: 'M1-4/R7A', far: 4.6 }, { zoning: 'M1-2', far: 2 }]);
  return t.pick([{ zoning: 'R6A', far: 3 }, { zoning: 'R7A', far: 4 }, { zoning: 'C4-4', far: 4 }, { zoning: 'R6', far: 2.43 }]);
}

function addressFor(cfg: MarketConfig, t: Tools): string {
  const n = cfg.market.id === 'london' ? t.int(1, 180) : t.int(2, 980);
  return `${n} ${word(t.r)} ${t.pick(cfg.streetSuffixes)}`;
}

function buildingNameFor(cfg: MarketConfig, cls: AssetClass, t: Tools): string | null {
  if (cls === 'development') return null;
  const want = cls === 'office' || cls === 'hotel' ? 0.6 : 0.2;
  if (!t.chance(want)) return null;
  const w = word(t.r);
  if (cls === 'hotel') return `The ${w} Hotel`;
  return cfg.market.id === 'london' ? t.pick([`${w} House`, `${w} Court`, `${w} Exchange`]) : t.pick([`The ${w} Building`, `${w} House`, `${w} Tower`, `The ${w}`]);
}

// ------------------------------------------------------------------ one building

interface Plan {
  underpriced: boolean;
  cuts: number;
  distressedLoan: boolean;
  lowOccupancy: boolean;
  unusedFar: boolean;
  belowMarketRent: boolean;
  heavyRollover: boolean;
  motivated: boolean;
  daysOnMarket: number;
}

interface BuiltBuilding {
  property: Property;
  marketRent: number | null;
  /** Stabilized value per local area unit, today. */
  valuePerArea: number;
  tier: Tier;
}

function buildProperty(
  cfg: MarketConfig,
  t: Tools,
  id: string,
  sm: SubmarketDef,
  smId: string,
  cls: AssetClass,
  ownerId: string,
  sourceId: string,
  unusedFar: boolean,
): BuiltBuilding {
  const [m1, mOther] = SIZE_MEDIAN[cls];
  const sizeSf = t.logn(sm.tier === 1 ? m1 : mOther, 0.45);
  const z = zoningFor(cfg, cls, sm, t);
  const builtFar =
    cls === 'development' ? z.far * t.uni(0.05, 0.3) : unusedFar ? z.far * t.uni(0.3, 0.58) : z.far * t.uni(0.8, 1.06);
  const grossSf = cls === 'development' ? sizeSf * builtFar : sizeSf;
  const lotSf = cls === 'development' ? sizeSf : grossSf / builtFar;
  const yearBuilt = cls === 'development' ? null : t.int(sm.tier === 1 && cls === 'office' ? 1915 : 1900, 2021);
  const renovated = yearBuilt && yearBuilt < 1995 && t.chance(0.42) ? t.int(Math.max(1996, yearBuilt + 20), 2025) : null;
  const effective = Math.max(yearBuilt ?? 0, renovated ?? 0);
  const bclass: BuildingClass | null = cls === 'development' ? null : effective >= 2008 ? 'A' : effective >= 1975 || t.chance(0.35) ? 'B' : 'C';
  const coverage = t.uni(0.55, 0.95);
  const floors = cls === 'development' ? 1 : Math.max(1, Math.round(builtFar / coverage));
  const a = cfg.areaPerSf;
  const jitter = cfg.jitter * (sm.tier >= 3 ? 1.35 : 1);
  const ang = t.uni(0, Math.PI * 2);
  const rad = Math.sqrt(t.r()) * jitter;

  let marketRent: number | null = null;
  let valuePerArea: number;
  if (cls === 'development') {
    valuePerArea = (DEV_VALUE[sm.tier] * cfg.rentFactor * z.far * lotSf * t.uni(0.9, 1.1)) / grossSf / 1; // per built area
  } else {
    const tierRent = cls === 'industrial' ? 0.75 + 0.25 * TIER_RENT[sm.tier] : TIER_RENT[sm.tier];
    marketRent = round(BASE_RENT[cls] * tierRent * CLASS_RENT[bclass!] * cfg.rentFactor * t.uni(0.95, 1.05), 2);
    const cap = BASE_CAP[cls] + TIER_CAP[sm.tier] + cfg.capShift;
    valuePerArea = (marketRent * 0.93 * NOI_MARGIN[cls]) / cap;
  }

  return {
    property: {
      id,
      marketId: cfg.market.id,
      submarketId: smId,
      address: addressFor(cfg, t),
      buildingName: buildingNameFor(cfg, cls, t),
      lat: round(sm.lat + Math.sin(ang) * rad * 0.76, 6),
      lng: round(sm.lng + Math.cos(ang) * rad, 6),
      assetClass: cls,
      buildingClass: bclass,
      yearBuilt,
      yearRenovated: renovated,
      floors,
      grossArea: Math.round(grossSf * a),
      lotArea: Math.round(lotSf * a),
      zoning: z.zoning,
      builtFar: round(builtFar, 2),
      allowedFar: z.far,
      ownerId,
      sourceId,
      updatedAt: MARKET_AS_OF,
    },
    marketRent,
    valuePerArea,
    tier: sm.tier,
  };
}

// ------------------------------------------------------------------ the generator

export interface GeneratedMarket extends MarketTables {
  /** Raw rows received from the feeds, before ingest (for the Data page). */
  rawReceived: number;
}

export function generateMarket(id: MarketId): GeneratedMarket {
  const cfg = MARKET_CONFIGS[id];
  const t = tools(cfg.seed);
  const asOf = MARKET_AS_OF;
  const P = cfg.prefix;
  const isNyc = id === 'nyc';

  const smId = (s: SubmarketDef) => `${id}-sm-${s.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  const submarkets: Submarket[] = cfg.submarkets.map((s) => ({ id: smId(s), marketId: id, name: s.name, district: s.district, lat: s.lat, lng: s.lng }));
  // More listings where there are more buildings: tier 1 and 2 submarkets carry more weight.
  const smWeights = Object.fromEntries(cfg.submarkets.map((s, i) => [String(i), { 1: 1.5, 2: 1.2, 3: 0.9, 4: 0.7 }[s.tier]])) as Record<string, number>;

  // Owners: a broad pool plus a small pool of motivated sellers.
  const owners: Owner[] = [];
  const ownerPool: string[] = [];
  const motivatedPool: string[] = [];
  const nOwners = Math.round((cfg.counts.active + cfg.counts.sales) * 0.45);
  const baseTypes: Record<Exclude<OwnerType, 'lender_reo' | 'estate' | 'fund_end_of_life'>, number> = { private: 50, institutional: 12, reit: 7, family_office: 16 };
  for (let i = 0; i < nOwners; i++) {
    const type = t.weighted(baseTypes);
    const w = word(t.r);
    const name =
      type === 'reit'
        ? `${w} Property Trust`
        : type === 'institutional'
          ? `${w} Pension Real Estate`
          : type === 'family_office'
            ? `${w} Family Office`
            : `${w} ${t.pick(['Holdings LLC', 'Realty Partners', 'Capital LLC', 'Equities', 'Associates LLC'])}`;
    owners.push({ id: `${id}-own-${String(i + 1).padStart(4, '0')}`, name, ownerType: type });
    ownerPool.push(owners[owners.length - 1].id);
  }
  const nMot = Math.max(6, Math.round(cfg.counts.active * 0.035));
  for (let i = 0; i < nMot; i++) {
    const type = t.pick(['lender_reo', 'estate', 'fund_end_of_life'] as const);
    const w = word(t.r);
    const name =
      type === 'lender_reo'
        ? `${w} Bank REO ${t.int(2023, 2026)}-${t.int(1, 4)} LLC`
        : type === 'estate'
          ? `Estate of ${t.pick(FIRST)[0]}. ${word(t.r)}`
          : `${w} Value Fund ${t.pick(['II', 'III', 'IV'])} (${t.int(2013, 2017)} vintage)`;
    owners.push({ id: `${id}-own-m${String(i + 1).padStart(3, '0')}`, name, ownerType: type });
    motivatedPool.push(owners[owners.length - 1].id);
  }

  const firms = isNyc ? NYC_FIRMS : LDN_FIRMS;
  const brokers: Broker[] = Array.from({ length: firms.length * 4 }, (_, i) => ({
    id: `${id}-brk-${String(i + 1).padStart(3, '0')}`,
    name: `${t.pick(FIRST)} ${word(t.r)}`,
    firm: firms[i % firms.length],
  }));

  const feeds = cfg.sources.filter((s) => s.kind !== 'public_record');
  const feedWeights = Object.fromEntries(feeds.map((s, i) => [s.id, s.kind === 'manual' ? 4 : i === 0 ? 68 : 28])) as Record<string, number>;

  // ---- listings
  const totalListings = cfg.counts.active + cfg.counts.inContract + cfg.counts.withdrawn;
  const rows: RawFeedRow[] = [];
  const plans = new Map<string, Plan>();
  const built = new Map<string, BuiltBuilding>();
  const priceHistory: PriceChange[] = [];

  const makeListing = (seq: number, status: ListingStatus, forceNew: boolean, extra = false) => {
    const sm = cfg.submarkets[Number(t.weighted(smWeights))];
    const cls = t.weighted(PROFILE_MIX[sm.profile]);
    const income = cls !== 'development';
    const plan: Plan = {
      underpriced: t.chance(0.085),
      cuts: 0,
      distressedLoan: income && cls !== 'hotel' && t.chance(0.062),
      lowOccupancy: income && t.chance(0.1),
      unusedFar: income && t.chance(0.08),
      belowMarketRent: income && cls !== 'hotel' && t.chance(0.13),
      heavyRollover: ['office', 'retail', 'mixed_use', 'industrial'].includes(cls) && t.chance(0.09),
      motivated: t.chance(0.085),
      daysOnMarket: Math.min(720, Math.round(12 + -Math.log(1 - t.r()) * 80)),
    };
    if (t.chance(0.105)) {
      plan.cuts = t.int(2, 3);
      plan.daysOnMarket = t.int(170, 640);
    } else if (plan.daysOnMarket > 100 && t.chance(0.2)) plan.cuts = 1;
    if (forceNew) {
      Object.assign(plan, { daysOnMarket: t.int(0, 1), cuts: 0 });
    }
    if (plan.distressedLoan) plan.lowOccupancy = true;

    const pid = extra ? `${id}-p-x${String(seq).padStart(4, '0')}` : `${id}-p-${String(seq).padStart(5, '0')}`;
    const lid = extra ? `${P}-X-${String(seq).padStart(4, '0')}` : `${P}-L-${String(seq).padStart(5, '0')}`;
    const ownerId = plan.motivated ? t.pick(motivatedPool) : t.pick(ownerPool);
    const sourceId = t.weighted(feedWeights);
    const b = buildProperty(cfg, t, pid, sm, smId(sm), cls, ownerId, sourceId, plan.unusedFar);
    const p = b.property;

    let occupancy: number | null = null;
    let inPlaceRent: number | null = null;
    let noi: number | null = null;
    let walt: number | null = null;
    let rollover: number | null = null;
    let topTenant: number | null = null;
    if (income) {
      occupancy =
        cls === 'hotel'
          ? plan.lowOccupancy
            ? t.uni(0.5, 0.62)
            : t.uni(0.68, 0.88)
          : plan.lowOccupancy
            ? t.uni(0.46, 0.74)
            : cls === 'multifamily'
              ? t.uni(0.93, 0.995)
              : t.uni(0.84, 0.99);
      occupancy = round(occupancy, 3);
      inPlaceRent = round(b.marketRent! * (plan.belowMarketRent ? t.uni(0.62, 0.79) : t.uni(0.9, 1.07)), 2);
      noi = Math.round(inPlaceRent * p.grossArea * occupancy * NOI_MARGIN[cls]);
      if (cls !== 'multifamily' && cls !== 'hotel') {
        walt = round({ office: t.uni(2.5, 9), retail: t.uni(3, 12), mixed_use: t.uni(2, 7), industrial: t.uni(2, 8) }[cls as 'office']!, 1);
        rollover = round(plan.heavyRollover ? t.uni(0.42, 0.68) : t.uni(0.03, 0.33), 3);
        topTenant = round({ office: t.uni(0.08, 0.45), retail: t.uni(0.15, 0.7), mixed_use: t.uni(0.1, 0.5), industrial: t.uni(0.3, 1) }[cls as 'office']!, 3);
      }
    }
    const occDiscount = occupancy == null ? 1 : 1 - 0.3 * Math.max(0, 0.9 - occupancy);
    const asking = roundPrice(b.valuePerArea * p.grossArea * t.uni(0.97, 1.05) * occDiscount * (plan.underpriced ? t.uni(0.68, 0.8) : 1));
    const listedOn = addDays(asOf, -plan.daysOnMarket);

    // Price cuts, oldest first; the asking price above is the price after them.
    let price = asking;
    const cuts: PriceChange[] = [];
    for (let c = 0; c < plan.cuts; c++) {
      const prev = roundPrice(price / (1 - t.uni(0.03, 0.09)));
      const daysIn = Math.round(plan.daysOnMarket * (1 - (c + 1) / (plan.cuts + 1)) * t.uni(0.85, 1));
      cuts.unshift({ id: `${lid}-h${plan.cuts - c}`, listingId: lid, changedOn: addDays(asOf, -Math.max(1, plan.daysOnMarket - daysIn)), oldPrice: prev, newPrice: price });
      price = prev;
    }
    cuts.forEach((h, i) => (h.id = `${lid}-h${i + 1}`));

    const listing: Listing = {
      id: lid,
      propertyId: pid,
      status,
      askingPrice: asking,
      noiInPlace: noi,
      occupancy,
      waltYears: walt,
      inPlaceRent,
      marketRent: b.marketRent,
      topTenantShare: topTenant,
      rollover24mShare: rollover,
      listedOn,
      brokerId: t.pick(brokers).id,
      sourceId,
      updatedAt: cuts.length ? cuts[cuts.length - 1].changedOn : listedOn,
    };
    return { row: { rawId: `raw-${lid}`, sourceId, property: p, listing }, plan, built: b, cuts };
  };

  // Which active listings are brand new (listed yesterday or today).
  const newSeqs = new Set<number>();
  while (newSeqs.size < cfg.counts.newToday) newSeqs.add(t.int(1, cfg.counts.active));

  for (let i = 1; i <= totalListings; i++) {
    const status: ListingStatus = i <= cfg.counts.active ? 'active' : i <= cfg.counts.active + cfg.counts.inContract ? 'in_contract' : 'withdrawn';
    const g = makeListing(i, status, newSeqs.has(i));
    rows.push(g.row);
    plans.set(g.row.listing.id, g.plan);
    built.set(g.row.listing.id, g.built);
    priceHistory.push(...g.cuts);
  }

  // ---- duplicates: the same building again from a lower-priority feed, slightly different.
  const priority = Object.fromEntries(cfg.sources.map((s, i) => [s.id, s.kind === 'manual' ? 9 : i]));
  const actives = rows.filter((r) => r.listing.status === 'active');
  const dupRows: RawFeedRow[] = [];
  const usedDup = new Set<string>();
  for (let guard = 0; dupRows.length < cfg.counts.duplicates && guard < 10_000; guard++) {
    const o = t.pick(actives);
    if (usedDup.has(o.listing.id)) continue;
    usedDup.add(o.listing.id);
    const lower = feeds.filter((s) => priority[s.id] > priority[o.sourceId]);
    const src = lower.length ? t.pick(lower) : feeds[feeds.length - 1];
    if (src.id === o.sourceId) continue;
    const n = dupRows.length + 1;
    const addr = t.chance(0.5)
      ? o.property.address.replace(/Street$/, 'St.').replace(/Avenue$/, 'Ave').replace(/Place$/, 'Pl').replace(/Road$/, 'Rd').replace(/Lane$/, 'Ln')
      : `${o.property.address.toUpperCase()}${isNyc ? ', NEW YORK, NY' : ', LONDON'}`;
    const shift = t.chance(0.25);
    dupRows.push({
      rawId: `raw-${P}-D-${String(n).padStart(3, '0')}`,
      sourceId: src.id,
      property: {
        ...o.property,
        id: `${id}-p-d${String(n).padStart(3, '0')}`,
        address: shift ? `${Number(o.property.address.split(' ')[0]) + 2} ${o.property.address.split(' ').slice(1).join(' ')}` : addr,
        lat: round(o.property.lat + t.uni(-0.00012, 0.00012), 6),
        lng: round(o.property.lng + t.uni(-0.00012, 0.00012), 6),
        grossArea: Math.round(o.property.grossArea * t.uni(0.985, 1.015)),
        sourceId: src.id,
      },
      listing: {
        ...o.listing,
        id: `${P}-D-${String(n).padStart(3, '0')}`,
        propertyId: `${id}-p-d${String(n).padStart(3, '0')}`,
        askingPrice: roundPrice(o.listing.askingPrice * t.uni(0.985, 1.015)),
        sourceId: src.id,
      },
    });
  }

  // ---- invalid rows: one broken field each, cycling through the rules.
  const badRows: RawFeedRow[] = [];
  const breakers: ((r: RawFeedRow) => void)[] = [
    (r) => (r.listing.askingPrice = 0),
    (r) => (r.property.grossArea = -Math.abs(r.property.grossArea)),
    (r) => ([r.property.lat, r.property.lng] = [r.property.lng, r.property.lat]),
    (r) => (r.listing.occupancy = round((r.listing.occupancy ?? 0.9) * 100, 1)),
    (r) => (r.listing.listedOn = addDays(asOf, t.int(20, 400))),
    (r) => (r.property.submarketId = `${id}-sm-unknown`),
    (r) => (r.listing.askingPrice = Math.max(1, Math.round(r.listing.askingPrice / 1000))),
  ];
  for (let i = 1; i <= cfg.counts.invalid; i++) {
    const g = makeListing(i, 'active', false, true);
    breakers[(i - 1) % breakers.length](g.row);
    g.row.rawId = `raw-${g.row.listing.id}`;
    badRows.push(g.row);
  }

  // Interleave the extra rows into the feed deterministically.
  const feed: RawFeedRow[] = [...rows];
  for (const extra of [...dupRows, ...badRows]) feed.splice(t.int(0, feed.length), 0, extra);

  const sources: Source[] = cfg.sources.map((s) => ({ ...s, rowsReceived: 0 }));
  const ing = ingest(feed, {
    market: cfg.market,
    asOf,
    submarketIds: new Set(submarkets.map((s) => s.id)),
    sourcePriority: priority,
  });
  const listingIds = new Set(ing.listings.map((l) => l.id));
  const properties: Property[] = [...ing.properties];
  const listings = ing.listings;

  // ---- loans: distressed ones first (maturing within 12 months on low-occupancy buildings).
  const loans: Loan[] = [];
  const lenderW: Record<LenderType, number> = { bank: 38, cmbs: 22, debt_fund: 16, life_company: 12, agency: 12 };
  const addLoan = (l: Listing, maturity: string, distressed: boolean) => {
    loans.push({
      id: `${id}-loan-${String(loans.length + 1).padStart(4, '0')}`,
      propertyId: l.propertyId,
      lenderType: built.get(l.id)!.property.assetClass === 'multifamily' && t.chance(0.5) ? 'agency' : t.weighted(lenderW),
      balance: roundPrice(l.askingPrice * (distressed ? t.uni(0.7, 0.88) : t.uni(0.48, 0.68))),
      rate: round(distressed ? t.uni(3.1, 4.6) / 100 : t.uni(3.4, 7.4) / 100, 4),
      maturityDate: maturity,
      sourceId: cfg.recordsSourceId,
    });
  };
  for (const l of listings) {
    if (l.status === 'active' && plans.get(l.id)?.distressedLoan && loans.length < cfg.counts.loans) addLoan(l, addDays(asOf, t.int(20, 355)), true);
  }
  const pool = listings.filter((l) => !plans.get(l.id)?.distressedLoan && l.noiInPlace != null);
  const withLoan = new Set(loans.map((x) => x.propertyId));
  while (loans.length < cfg.counts.loans && pool.length) {
    const l = t.pick(pool);
    if (withLoan.has(l.propertyId)) continue;
    withLoan.add(l.propertyId);
    addLoan(l, addMonths(asOf, t.int(1, 60)), false);
  }

  // ---- closed sales over the last 36 months, on other buildings in the same submarkets.
  const sales: Sale[] = [];
  const buyerW: Record<BuyerType, number> = { private: 40, institutional: 16, reit: 8, family_office: 18, user: 8, foreign: 10 };
  for (let i = 1; i <= cfg.counts.sales; i++) {
    const sm = cfg.submarkets[Number(t.weighted(smWeights))];
    const cls = t.weighted(PROFILE_MIX[sm.profile]);
    const pid = `${id}-p-s${String(i).padStart(4, '0')}`;
    const b = buildProperty(cfg, t, pid, sm, smId(sm), cls, t.pick(ownerPool), cfg.recordsSourceId, false);
    properties.push(b.property);
    const daysAgo = t.int(3, 1095);
    const trend = Math.pow(1 + ANNUAL_TREND[cls], -daysAgo / 365);
    const occ = cls === 'development' ? null : cls === 'hotel' ? t.uni(0.7, 0.86) : t.uni(0.82, 0.985);
    const occDiscount = occ == null ? 1 : 1 - 0.3 * Math.max(0, 0.9 - occ);
    const price = roundPrice(b.valuePerArea * b.property.grossArea * trend * occDiscount * t.uni(0.93, 1.07));
    const noi = b.marketRent == null || occ == null ? null : b.marketRent * t.uni(0.9, 1.04) * b.property.grossArea * occ * NOI_MARGIN[cls as 'office'];
    sales.push({
      id: `${P}-S-${String(i).padStart(5, '0')}`,
      propertyId: pid,
      closedOn: addDays(asOf, -daysAgo),
      price,
      capRate: noi == null ? null : round(noi / price, 4),
      buyerType: t.weighted(buyerW),
      sellerType: t.chance(0.08) ? t.pick(['lender_reo', 'estate', 'fund_end_of_life'] as const) : t.weighted(baseTypes),
      sourceId: cfg.recordsSourceId,
    });
  }

  // Price history only for listings that survived ingest.
  const history = priceHistory.filter((h) => listingIds.has(h.listingId));
  for (const s of sources) s.rowsReceived = feed.filter((r) => r.sourceId === s.id).length;
  const rec = sources.find((s) => s.id === cfg.recordsSourceId)!;
  rec.rowsReceived = sales.length + loans.length;

  return {
    markets: [cfg.market],
    submarkets,
    owners,
    brokers,
    sources,
    properties,
    listings,
    priceHistory: history,
    sales,
    loans,
    ingestIssues: ing.issues,
    rawReceived: ing.received,
  };
}

const cache = new Map<MarketId, GeneratedMarket>();

/** Memoized: the generator runs once per market per process. */
export function getMarketTables(id: MarketId): GeneratedMarket {
  let m = cache.get(id);
  if (!m) {
    m = generateMarket(id);
    cache.set(id, m);
  }
  return m;
}
