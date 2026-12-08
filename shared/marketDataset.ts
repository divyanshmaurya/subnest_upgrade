// The in-memory side of the data-access layer: the generated tables joined into one fact row
// per listing (the same columns as the `listing_facts` view in db/schema.sql), with lookup
// indexes. Cap rate, price per area and days on market are computed here, never stored.

import { daysBetween } from './dates.js';
import { MARKET_AS_OF, MARKET_CONFIGS } from './marketConfig.js';
import { getMarketTables, type GeneratedMarket } from './marketData.js';
import type { Listing, Loan, Market, MarketId, Owner, PriceChange, Property, Sale, Submarket } from './marketTypes.js';

export interface ListingFact {
  id: string;
  listing: Listing;
  property: Property;
  submarket: Submarket;
  owner: Owner;
  /** NOI ÷ asking price; null for development sites. */
  capRate: number | null;
  /** Asking ÷ gross area (development: ÷ buildable area = allowed FAR × lot). */
  pricePerArea: number;
  /** Area the price is spread over (gross, or buildable for development sites). */
  valueArea: number;
  daysOnMarket: number;
  priceCuts: PriceChange[];
  /** Earliest maturing loan on the property, if any. */
  loan: Loan | null;
  /** Allowed minus built floor area, in the market's area unit. */
  unusedBuildable: number;
}

export interface SaleFact {
  sale: Sale;
  property: Property;
  submarket: Submarket;
  pricePerArea: number;
  valueArea: number;
}

export interface MarketDataset {
  id: MarketId;
  market: Market;
  asOf: string;
  tables: GeneratedMarket;
  facts: ListingFact[];
  /** Active listings only. */
  active: ListingFact[];
  factById: Map<string, ListingFact>;
  sales: SaleFact[];
  submarketById: Map<string, Submarket>;
  propertyById: Map<string, Property>;
}

export function valueAreaOf(p: Property): number {
  return p.assetClass === 'development' ? Math.max(1, p.allowedFar * p.lotArea) : p.grossArea;
}

export function buildDataset(id: MarketId, tables: GeneratedMarket = getMarketTables(id)): MarketDataset {
  const asOf = MARKET_AS_OF;
  const propertyById = new Map(tables.properties.map((p) => [p.id, p]));
  const submarketById = new Map(tables.submarkets.map((s) => [s.id, s]));
  const ownerById = new Map(tables.owners.map((o) => [o.id, o]));
  const cuts = new Map<string, PriceChange[]>();
  for (const h of tables.priceHistory) if (h.newPrice < h.oldPrice) cuts.set(h.listingId, [...(cuts.get(h.listingId) ?? []), h]);
  const loanByProperty = new Map<string, Loan>();
  for (const l of tables.loans) {
    const cur = loanByProperty.get(l.propertyId);
    if (!cur || l.maturityDate < cur.maturityDate) loanByProperty.set(l.propertyId, l);
  }

  const facts: ListingFact[] = tables.listings.map((l) => {
    const p = propertyById.get(l.propertyId)!;
    const va = valueAreaOf(p);
    return {
      id: l.id,
      listing: l,
      property: p,
      submarket: submarketById.get(p.submarketId)!,
      owner: ownerById.get(p.ownerId)!,
      capRate: l.noiInPlace != null ? l.noiInPlace / l.askingPrice : null,
      pricePerArea: l.askingPrice / va,
      valueArea: va,
      daysOnMarket: daysBetween(l.listedOn, asOf),
      priceCuts: (cuts.get(l.id) ?? []).sort((a, b) => a.changedOn.localeCompare(b.changedOn)),
      loan: loanByProperty.get(p.id) ?? null,
      unusedBuildable: Math.max(0, (p.allowedFar - p.builtFar) * p.lotArea),
    };
  });

  const sales: SaleFact[] = tables.sales.map((s) => {
    const p = propertyById.get(s.propertyId)!;
    const va = valueAreaOf(p);
    return { sale: s, property: p, submarket: submarketById.get(p.submarketId)!, pricePerArea: s.price / va, valueArea: va };
  });

  return {
    id,
    market: MARKET_CONFIGS[id].market,
    asOf,
    tables,
    facts,
    active: facts.filter((f) => f.listing.status === 'active'),
    factById: new Map(facts.map((f) => [f.id, f])),
    sales,
    submarketById,
    propertyById,
  };
}

const cache = new Map<MarketId, MarketDataset>();

export function getDataset(id: MarketId): MarketDataset {
  let d = cache.get(id);
  if (!d) {
    d = buildDataset(id);
    cache.set(id, d);
  }
  return d;
}
