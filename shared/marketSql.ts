// Turns the generated tables into SQL INSERT statements, so the browser (PGlite) and a hosted
// Postgres (db/seed.ts) load exactly the same rows.

import type { ScoredListing } from './marketAnalytics.js';
import type { GeneratedMarket } from './marketData.js';

export type Val = string | number | boolean | null | string[] | { json: string };

export function lit(v: Val): string {
  if (v == null) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (Array.isArray(v)) return v.length ? `ARRAY[${v.map((x) => lit(x)).join(',')}]::text[]` : `'{}'::text[]`;
  if (typeof v === 'object') return `${lit(v.json)}::jsonb`;
  return `'${v.replace(/'/g, "''")}'`;
}

export function insert(table: string, cols: string[], rows: Val[][], batch = 500): string {
  const out: string[] = [];
  for (let i = 0; i < rows.length; i += batch) {
    const chunk = rows.slice(i, i + batch).map((r) => `(${r.map(lit).join(',')})`);
    out.push(`INSERT INTO ${table} (${cols.join(',')}) VALUES\n${chunk.join(',\n')};`);
  }
  return out.join('\n');
}

export function tablesToSql(t: GeneratedMarket): string {
  return [
    insert('markets', ['id', 'name', 'country', 'metro', 'currency', 'area_unit'], t.markets.map((m) => [m.id, m.name, m.country, m.metro, m.currency, m.areaUnit])),
    insert('submarkets', ['id', 'market_id', 'name', 'district', 'centroid_lat', 'centroid_lng'], t.submarkets.map((s) => [s.id, s.marketId, s.name, s.district, s.lat, s.lng])),
    insert('sources', ['id', 'market_id', 'name', 'kind', 'last_refreshed', 'rows_received'], t.sources.map((s) => [s.id, s.marketId, s.name, s.kind, s.lastRefreshed, s.rowsReceived])),
    insert('owners', ['id', 'name', 'owner_type'], t.owners.map((o) => [o.id, o.name, o.ownerType])),
    insert('brokers', ['id', 'name', 'firm'], t.brokers.map((b) => [b.id, b.name, b.firm])),
    insert(
      'properties',
      ['id', 'market_id', 'submarket_id', 'address', 'building_name', 'lat', 'lng', 'asset_class', 'building_class', 'year_built', 'year_renovated', 'floors', 'gross_area', 'lot_area', 'zoning', 'built_far', 'allowed_far', 'owner_id', 'source_id', 'updated_at'],
      t.properties.map((p) => [p.id, p.marketId, p.submarketId, p.address, p.buildingName, p.lat, p.lng, p.assetClass, p.buildingClass, p.yearBuilt, p.yearRenovated, p.floors, p.grossArea, p.lotArea, p.zoning, p.builtFar, p.allowedFar, p.ownerId, p.sourceId, p.updatedAt]),
    ),
    insert(
      'listings',
      ['id', 'property_id', 'status', 'asking_price', 'noi_in_place', 'occupancy', 'walt_years', 'in_place_rent', 'market_rent', 'top_tenant_share', 'rollover_24m_share', 'listed_on', 'broker_id', 'source_id', 'updated_at'],
      t.listings.map((l) => [l.id, l.propertyId, l.status, l.askingPrice, l.noiInPlace, l.occupancy, l.waltYears, l.inPlaceRent, l.marketRent, l.topTenantShare, l.rollover24mShare, l.listedOn, l.brokerId, l.sourceId, l.updatedAt]),
    ),
    insert('price_history', ['id', 'listing_id', 'changed_on', 'old_price', 'new_price'], t.priceHistory.map((h) => [h.id, h.listingId, h.changedOn, h.oldPrice, h.newPrice])),
    insert('sales', ['id', 'property_id', 'closed_on', 'price', 'cap_rate', 'buyer_type', 'seller_type', 'source_id'], t.sales.map((s) => [s.id, s.propertyId, s.closedOn, s.price, s.capRate, s.buyerType, s.sellerType, s.sourceId])),
    insert('loans', ['id', 'property_id', 'lender_type', 'balance', 'rate', 'maturity_date', 'source_id'], t.loans.map((n) => [n.id, n.propertyId, n.lenderType, n.balance, n.rate, n.maturityDate, n.sourceId])),
    insert(
      'ingest_issues',
      ['id', 'source_id', 'raw_id', 'action', 'rule', 'detail', 'listing_id', 'raw'],
      t.ingestIssues.map((i) => [i.id, i.sourceId, i.rawId, i.action, i.rule, i.detail, i.listingId, { json: i.raw }]),
    ),
  ].join('\n');
}

/** The derived listing_scores rows for one market (replaces that market's rows). */
export function scoresToSql(marketId: string, scored: ScoredListing[]): string {
  const del = `DELETE FROM listing_scores WHERE listing_id IN (SELECT l.id FROM listings l JOIN properties p ON p.id = l.property_id WHERE p.market_id = ${lit(marketId)});`;
  return [
    del,
    insert(
      'listing_scores',
      ['listing_id', 'fit_score', 'in_buy_box', 'signals', 'comps_value_per_area', 'gap_to_comps'],
      scored.map((s) => [s.fact.id, s.fit.score, s.fit.inBuyBox, s.signals.map((h) => h.key), s.comps?.weightedPricePerArea ?? null, s.comps?.gap ?? null]),
    ),
  ].join('\n');
}
