// Data dictionary for the Data page: what each table holds and what each column means.

export interface ColumnDoc {
  name: string;
  type: string;
  note: string;
  key?: 'PK' | 'FK';
}

export interface TableDoc {
  name: string;
  group: 'Reference' | 'Facts' | 'Quality' | 'Derived';
  about: string;
  columns: ColumnDoc[];
}

export const DICTIONARY: TableDoc[] = [
  {
    name: 'markets',
    group: 'Reference',
    about: 'One row per city. Currency and area unit live here, so every amount in the database is in local terms.',
    columns: [
      { name: 'id', type: 'text', note: 'nyc, london', key: 'PK' },
      { name: 'country', type: 'text', note: 'ISO 3166-1 code' },
      { name: 'currency', type: 'text', note: 'ISO 4217 code (USD, GBP)' },
      { name: 'area_unit', type: 'text', note: 'sf or sqm' },
    ],
  },
  {
    name: 'submarkets',
    group: 'Reference',
    about: 'Neighborhoods within a market, with a borough or district and a centroid (an optional boundary polygon).',
    columns: [
      { name: 'id', type: 'text', note: 'Stable slug', key: 'PK' },
      { name: 'market_id', type: 'text', note: 'markets.id', key: 'FK' },
      { name: 'district', type: 'text', note: 'Borough in New York, borough or district elsewhere' },
      { name: 'centroid_lat, centroid_lng', type: 'double', note: 'Approximate center' },
    ],
  },
  {
    name: 'properties',
    group: 'Facts',
    about: 'One row per physical building or site, whether or not it is for sale. Listings, sales and loans all point here.',
    columns: [
      { name: 'id', type: 'text', note: 'Building id', key: 'PK' },
      { name: 'submarket_id', type: 'text', note: 'submarkets.id', key: 'FK' },
      { name: 'asset_class', type: 'text', note: 'office, retail, multifamily, mixed_use, hotel, industrial, development' },
      { name: 'building_class', type: 'text', note: 'A, B or C' },
      { name: 'gross_area, lot_area', type: 'numeric', note: 'In the market’s area unit' },
      { name: 'built_far, allowed_far', type: 'numeric', note: 'Floor area ratio built today and allowed by zoning' },
      { name: 'owner_id', type: 'text', note: 'owners.id', key: 'FK' },
      { name: 'source_id, updated_at', type: 'text, date', note: 'Which feed the row came from and when' },
    ],
  },
  {
    name: 'listings',
    group: 'Facts',
    about: 'A property offered for sale. Cap rate, price per area and days on market are computed, never stored.',
    columns: [
      { name: 'id', type: 'text', note: 'Listing id', key: 'PK' },
      { name: 'property_id', type: 'text', note: 'properties.id', key: 'FK' },
      { name: 'status', type: 'text', note: 'active, in_contract, sold, withdrawn' },
      { name: 'asking_price', type: 'numeric', note: 'Local currency' },
      { name: 'noi_in_place', type: 'numeric', note: 'Net operating income today; null for development sites' },
      { name: 'occupancy, walt_years', type: 'numeric', note: 'Leased share; weighted average lease term' },
      { name: 'in_place_rent, market_rent', type: 'numeric', note: 'Per area unit per year' },
      { name: 'top_tenant_share, rollover_24m_share', type: 'numeric', note: 'Concentration; share of rent expiring within 24 months' },
      { name: 'listed_on', type: 'date', note: 'First day on the market' },
      { name: 'broker_id, source_id', type: 'text', note: 'brokers.id, sources.id', key: 'FK' },
    ],
  },
  {
    name: 'price_history',
    group: 'Facts',
    about: 'Every asking-price change on a listing, oldest first.',
    columns: [
      { name: 'listing_id', type: 'text', note: 'listings.id', key: 'FK' },
      { name: 'changed_on', type: 'date', note: 'Date of the change' },
      { name: 'old_price, new_price', type: 'numeric', note: 'A cut when new_price < old_price' },
    ],
  },
  {
    name: 'sales',
    group: 'Facts',
    about: 'Closed transactions from public records: the comps.',
    columns: [
      { name: 'property_id', type: 'text', note: 'properties.id', key: 'FK' },
      { name: 'closed_on, price', type: 'date, numeric', note: 'Recorded closing' },
      { name: 'cap_rate', type: 'numeric', note: 'NOI at sale ÷ price; null for sites' },
      { name: 'buyer_type, seller_type', type: 'text', note: 'Who bought and who sold' },
    ],
  },
  {
    name: 'loans',
    group: 'Facts',
    about: 'Mortgages recorded against a property.',
    columns: [
      { name: 'property_id', type: 'text', note: 'properties.id', key: 'FK' },
      { name: 'lender_type', type: 'text', note: 'bank, cmbs, debt_fund, life_company, agency' },
      { name: 'balance, rate', type: 'numeric', note: 'Outstanding balance and coupon' },
      { name: 'maturity_date', type: 'date', note: 'When it must be repaid or refinanced' },
    ],
  },
  {
    name: 'owners, brokers',
    group: 'Reference',
    about: 'Who owns each building (with an owner type) and who is marketing each listing.',
    columns: [
      { name: 'owners.owner_type', type: 'text', note: 'private, reit, institutional, family_office, lender_reo, estate, fund_end_of_life' },
      { name: 'brokers.firm', type: 'text', note: 'Brokerage' },
    ],
  },
  {
    name: 'sources',
    group: 'Quality',
    about: 'Each feed: broker feed, public record or manual entry, with its last refresh and how many rows it sent.',
    columns: [
      { name: 'kind', type: 'text', note: 'broker_feed, public_record, manual' },
      { name: 'last_refreshed', type: 'date', note: 'Freshness' },
      { name: 'rows_received', type: 'integer', note: 'Raw rows on the last refresh, before ingest' },
    ],
  },
  {
    name: 'ingest_issues',
    group: 'Quality',
    about: 'Every raw row the ingest did not load as-is: duplicates merged and rows quarantined, with the rule and the raw row.',
    columns: [
      { name: 'action', type: 'text', note: 'merged_duplicate or quarantined' },
      { name: 'rule', type: 'text', note: 'The check that decided it' },
      { name: 'listing_id', type: 'text', note: 'For merges: the listing it was folded into', key: 'FK' },
      { name: 'raw', type: 'jsonb', note: 'The row as received' },
    ],
  },
  {
    name: 'listing_scores',
    group: 'Derived',
    about: 'Written by the scoring code (fit score, buy-box match, signals, comps). Rebuilt when the buy box changes; never typed in.',
    columns: [
      { name: 'listing_id', type: 'text', note: 'listings.id', key: 'PK' },
      { name: 'fit_score', type: 'integer', note: '0–100' },
      { name: 'signals', type: 'text[]', note: 'Signals that fired' },
      { name: 'gap_to_comps', type: 'numeric', note: 'Asking per area ÷ comps − 1' },
    ],
  },
];
