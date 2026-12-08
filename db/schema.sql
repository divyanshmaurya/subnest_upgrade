-- SubNest Market database. Postgres 15+ (also runs in the browser on PGlite).
--
-- Global from day one: every area and rent is in the market's own unit and currency
-- (markets.area_unit, markets.currency). Adding a city is one row in `markets`, its
-- `submarkets`, and a feed in `sources`. Every fact row carries source_id + updated_at, so the
-- app can say where each number came from and how fresh it is.

CREATE TABLE markets (
  id          text PRIMARY KEY,               -- 'nyc', 'london'
  name        text NOT NULL,
  country     text NOT NULL,                  -- ISO 3166-1 alpha-2
  metro       text NOT NULL,
  currency    text NOT NULL,                  -- ISO 4217
  area_unit   text NOT NULL CHECK (area_unit IN ('sf', 'sqm'))
);

CREATE TABLE submarkets (
  id          text PRIMARY KEY,
  market_id   text NOT NULL REFERENCES markets(id),
  name        text NOT NULL,
  district    text NOT NULL,                  -- borough in New York, borough or district elsewhere
  centroid_lat double precision NOT NULL,
  centroid_lng double precision NOT NULL,
  polygon     jsonb                           -- optional GeoJSON boundary
);

CREATE TABLE sources (
  id              text PRIMARY KEY,
  market_id       text NOT NULL REFERENCES markets(id),
  name            text NOT NULL,
  kind            text NOT NULL CHECK (kind IN ('broker_feed', 'public_record', 'manual')),
  last_refreshed  date NOT NULL,
  rows_received   integer NOT NULL DEFAULT 0
);

CREATE TABLE owners (
  id          text PRIMARY KEY,
  name        text NOT NULL,
  owner_type  text NOT NULL CHECK (owner_type IN
    ('private', 'reit', 'institutional', 'family_office', 'lender_reo', 'estate', 'fund_end_of_life', 'unclassified'))
);

CREATE TABLE brokers (
  id    text PRIMARY KEY,
  name  text NOT NULL,
  firm  text NOT NULL
);

-- One row per physical building (or site).
CREATE TABLE properties (
  id              text PRIMARY KEY,
  market_id       text NOT NULL REFERENCES markets(id),
  -- Public records: nearest submarket, approximate. Null when none is near.
  submarket_id    text REFERENCES submarkets(id),
  -- 'public_record' rows are stored as published; 'sample' rows are the fictional feed.
  record_kind     text NOT NULL DEFAULT 'sample' CHECK (record_kind IN ('public_record', 'sample')),
  parcel_id       text,                       -- NYC: 10-digit BBL
  parcel_scheme   text CHECK (parcel_scheme IN ('nyc_bbl')),
  address         text NOT NULL,
  building_name   text,
  lat             double precision NOT NULL,
  lng             double precision NOT NULL,
  asset_class     text NOT NULL CHECK (asset_class IN
    ('office', 'retail', 'multifamily', 'mixed_use', 'hotel', 'industrial', 'development', 'other')),
  asset_subtype   text,                       -- e.g. 'loft'
  building_class  text CHECK (building_class IN ('A', 'B', 'C')),   -- never set for public records
  city_building_class text,                   -- PLUTO bldgclass, as published
  year_built      integer,                    -- null = unknown (the city's 0)
  year_renovated  integer,
  year_altered    integer,
  floors          integer,
  -- Gross floor area (city record). Never overwritten by a rentable figure.
  gross_area      numeric CHECK (gross_area > 0),
  rentable_area   numeric,
  rentable_area_source text,                  -- e.g. 'SEC ABS-EE 2026-09', 'entered by user'
  lot_area        numeric CHECK (lot_area > 0),
  office_area     numeric,
  retail_area     numeric,
  res_area        numeric,
  units_res       integer,
  units_total     integer,
  lot_frontage    numeric,
  lot_depth       numeric,
  bldg_frontage   numeric,
  bldg_depth      numeric,
  lot_type        text,
  landmark        text,
  historic_district text,
  special_district text,
  zoning          text,
  built_far       numeric,
  allowed_far     numeric,
  resid_far       numeric,
  comm_far        numeric,
  facil_far       numeric,
  assessed_total  numeric,
  owner_name_recorded text,                   -- as recorded; never a mailing address
  owner_id        text REFERENCES owners(id),
  source_id       text NOT NULL REFERENCES sources(id),
  updated_at      date NOT NULL,
  fetched_at      timestamptz,
  -- Sample rows keep their old guarantees; public records may lack what the publisher lacks.
  CHECK (record_kind = 'public_record' OR (submarket_id IS NOT NULL AND gross_area IS NOT NULL AND lot_area IS NOT NULL AND zoning IS NOT NULL AND built_far IS NOT NULL AND allowed_far IS NOT NULL AND owner_id IS NOT NULL))
);

CREATE TABLE listings (
  id                  text PRIMARY KEY,
  property_id         text NOT NULL REFERENCES properties(id),
  status              text NOT NULL CHECK (status IN ('active', 'in_contract', 'sold', 'withdrawn')),
  asking_price        numeric NOT NULL CHECK (asking_price > 0),  -- markets.currency
  noi_in_place        numeric,                                   -- null for development sites
  occupancy           numeric CHECK (occupancy BETWEEN 0 AND 1),
  walt_years          numeric,
  in_place_rent       numeric,                                   -- per area unit per year
  market_rent         numeric,
  top_tenant_share    numeric CHECK (top_tenant_share BETWEEN 0 AND 1),
  rollover_24m_share  numeric CHECK (rollover_24m_share BETWEEN 0 AND 1),
  listed_on           date NOT NULL,
  broker_id           text NOT NULL REFERENCES brokers(id),
  source_id           text NOT NULL REFERENCES sources(id),
  updated_at          date NOT NULL
);

CREATE TABLE price_history (
  id          text PRIMARY KEY,
  listing_id  text NOT NULL REFERENCES listings(id),
  changed_on  date NOT NULL,
  old_price   numeric NOT NULL,
  new_price   numeric NOT NULL
);

-- Closed sales: the comps.
CREATE TABLE sales (
  id           text PRIMARY KEY,
  property_id  text NOT NULL REFERENCES properties(id),
  closed_on    date NOT NULL,
  price        numeric NOT NULL CHECK (price > 0),
  cap_rate     numeric,
  buyer_type   text NOT NULL,
  seller_type  text NOT NULL,
  source_id    text NOT NULL REFERENCES sources(id)
);

CREATE TABLE loans (
  id             text PRIMARY KEY,
  property_id    text NOT NULL REFERENCES properties(id),
  lender_type    text NOT NULL CHECK (lender_type IN ('bank', 'cmbs', 'debt_fund', 'life_company', 'agency')),
  balance        numeric NOT NULL,
  rate           numeric NOT NULL,
  maturity_date  date NOT NULL,
  source_id      text NOT NULL REFERENCES sources(id)
);

-- What the ingest pipeline did to each raw feed row it did not load as-is.
CREATE TABLE ingest_issues (
  id          text PRIMARY KEY,
  source_id   text NOT NULL REFERENCES sources(id),
  raw_id      text NOT NULL,
  action      text NOT NULL CHECK (action IN ('merged_duplicate', 'quarantined')),
  rule        text NOT NULL,
  detail      text NOT NULL,
  listing_id  text REFERENCES listings(id),
  raw         jsonb NOT NULL
);

-- Derived, never typed in: written by the scoring code in shared/marketScore.ts so SQL can
-- filter and sort on it. Rebuilt whenever the data or the buy box changes.
CREATE TABLE listing_scores (
  listing_id       text PRIMARY KEY REFERENCES listings(id),
  fit_score        integer NOT NULL,
  in_buy_box       boolean NOT NULL,
  signals          text[] NOT NULL,
  comps_value_per_area numeric,
  gap_to_comps     numeric                     -- asking per area ÷ comps per area − 1
);

CREATE INDEX listings_property_idx ON listings (property_id);
CREATE INDEX listings_status_idx ON listings (status);
CREATE INDEX properties_submarket_idx ON properties (submarket_id, asset_class);
CREATE INDEX sales_property_idx ON sales (property_id, closed_on);
CREATE INDEX loans_property_idx ON loans (property_id, maturity_date);
CREATE INDEX price_history_listing_idx ON price_history (listing_id, changed_on);

-- One row per listing with the facts most screens need. Cap rate, price per area and days on
-- market are computed here, never stored.
CREATE VIEW listing_facts AS
SELECT
  l.id, l.status, l.property_id, p.market_id, s.district AS borough, s.name AS submarket, p.submarket_id,
  p.address, p.building_name, p.lat, p.lng, p.asset_class, p.building_class,
  p.year_built, p.gross_area, p.lot_area, p.built_far, p.allowed_far, p.owner_id,
  o.owner_type, l.asking_price, l.noi_in_place, l.occupancy, l.walt_years,
  l.in_place_rent, l.market_rent, l.rollover_24m_share, l.listed_on,
  l.noi_in_place / l.asking_price AS cap_rate,
  -- Development sites are priced per buildable area (allowed FAR × lot area).
  l.asking_price / CASE WHEN p.asset_class = 'development' THEN GREATEST(1, p.allowed_far * p.lot_area) ELSE p.gross_area END AS price_per_area,
  (DATE '2026-12-07' - l.listed_on) AS days_on_market,
  (SELECT count(*) FROM price_history h WHERE h.listing_id = l.id AND h.new_price < h.old_price) AS price_cuts,
  (SELECT min(maturity_date) FROM loans n WHERE n.property_id = p.id) AS loan_maturity
FROM listings l
JOIN properties p ON p.id = l.property_id
JOIN submarkets s ON s.id = p.submarket_id
JOIN owners o ON o.id = p.owner_id;

-- ---------------------------------------------------------------- Public records
-- Stored as published. Every row carries its source and when SubNest fetched it; the period a
-- row describes (report year, reporting period, good-through date) is kept beside it.

CREATE TABLE recorded_documents (
  id            text PRIMARY KEY,              -- the city's document id (ACRIS)
  property_id   text REFERENCES properties(id),
  parcel_id     text NOT NULL,
  doc_type      text NOT NULL,
  doc_class     text NOT NULL CHECK (doc_class IN ('deed', 'mortgage', 'assignment', 'satisfaction', 'other')),
  document_date date,
  recorded_on   date,
  amount        numeric,
  party1        text[] NOT NULL DEFAULT '{}',
  party2        text[] NOT NULL DEFAULT '{}',
  good_through  date,
  source_id     text NOT NULL REFERENCES sources(id),
  fetched_at    timestamptz NOT NULL
);

CREATE TABLE building_reports (
  property_id   text NOT NULL REFERENCES properties(id),
  report_year   integer NOT NULL,
  occupancy     numeric,                       -- percent of floor area, self-reported
  reported_gfa  numeric,
  largest_use   text,
  energy_star   integer,
  site_eui      numeric,
  emissions     numeric,
  source_id     text NOT NULL REFERENCES sources(id),
  fetched_at    timestamptz NOT NULL,
  PRIMARY KEY (property_id, report_year)
);

CREATE TABLE storefronts (
  property_id   text PRIMARY KEY REFERENCES properties(id),
  reporting_year integer NOT NULL,
  storefronts   integer NOT NULL,
  vacant        integer NOT NULL,
  activities    text[] NOT NULL DEFAULT '{}',
  soonest_lease_expiration date,
  source_id     text NOT NULL REFERENCES sources(id),
  fetched_at    timestamptz NOT NULL
);

CREATE TABLE lien_notices (
  parcel_id     text NOT NULL,
  property_id   text REFERENCES properties(id),
  list_month    date NOT NULL,
  cycle         text NOT NULL,
  building_class text,
  water_debt_only boolean NOT NULL,
  source_id     text NOT NULL REFERENCES sources(id),
  fetched_at    timestamptz NOT NULL
);

CREATE TABLE property_charges (
  property_id   text PRIMARY KEY REFERENCES properties(id),
  past_due      numeric NOT NULL,
  extract_date  date,
  payment_plan  boolean NOT NULL,
  source_id     text NOT NULL REFERENCES sources(id),
  fetched_at    timestamptz NOT NULL
);

CREATE TABLE recorded_sales (
  parcel_id     text NOT NULL,
  property_id   text REFERENCES properties(id),
  address       text NOT NULL,
  sale_date     date NOT NULL,
  price         numeric NOT NULL CHECK (price > 0),
  gross_area    numeric,
  building_class text,
  acris_document_id text,                      -- the same sale in ACRIS, when matched
  source_id     text NOT NULL REFERENCES sources(id),
  fetched_at    timestamptz NOT NULL
);

CREATE TABLE housing_jobs (
  job           text PRIMARY KEY,
  parcel_id     text NOT NULL,
  property_id   text REFERENCES properties(id),
  job_type      text NOT NULL,
  status        text NOT NULL,
  occ_initial   text,
  occ_proposed  text,
  units_initial integer,
  units_proposed integer,
  filed_on      date,
  completed_on  date,
  source_id     text NOT NULL REFERENCES sources(id),
  fetched_at    timestamptz NOT NULL
);

CREATE TABLE job_filings (
  job           text NOT NULL,
  parcel_id     text NOT NULL,
  property_id   text REFERENCES properties(id),
  system        text NOT NULL CHECK (system IN ('dob_now', 'bis')),
  job_type      text NOT NULL,
  status        text,
  filed_on      date,
  description   text,
  proposed_use  text,
  is_conversion boolean NOT NULL,
  source_id     text NOT NULL REFERENCES sources(id),
  fetched_at    timestamptz NOT NULL,
  PRIMARY KEY (job, system)
);

CREATE TABLE facade_filings (
  property_id   text PRIMARY KEY REFERENCES properties(id),
  cycle         text,
  filed_on      date,
  status        text NOT NULL,                 -- Safe, SWARMP or Unsafe, as filed
  source_id     text NOT NULL REFERENCES sources(id),
  fetched_at    timestamptz NOT NULL
);

CREATE TABLE code_violations (
  property_id   text PRIMARY KEY REFERENCES properties(id),
  open_count    integer NOT NULL,
  open_most_serious integer NOT NULL,
  balance_due   numeric NOT NULL,
  latest_on     date,
  source_id     text NOT NULL REFERENCES sources(id),
  fetched_at    timestamptz NOT NULL
);

-- Loans in public CMBS trusts (SEC Form ABS-EE, Exhibit 102). One loan is often split across
-- trusts; each piece is a row.
CREATE TABLE securitized_loans (
  id            text PRIMARY KEY,              -- trust CIK + asset number
  trust         text NOT NULL,
  loan_number   text NOT NULL,
  filing_url    text NOT NULL,
  balance       numeric,
  original_amount numeric,
  rate          numeric,
  maturity_date date,
  payment_status text,
  servicer      text,
  special_servicing_date date,
  reporting_period_end date,
  source_id     text NOT NULL REFERENCES sources(id),
  fetched_at    timestamptz NOT NULL
);

CREATE TABLE securitized_loan_properties (
  loan_id       text NOT NULL REFERENCES securitized_loans(id),
  seq           integer NOT NULL,
  property_id   text REFERENCES properties(id),   -- null: not matched to a building
  name_reported text,
  address_reported text,
  city          text,
  zip           text,
  property_type text,
  rentable_area numeric,
  occupancy     numeric,
  noi           numeric,
  dscr          numeric,
  valuation     numeric,
  valuation_date date,
  financials_date date,
  tenant1       text, tenant1_sf numeric, tenant1_lease_end date,
  tenant2       text, tenant2_sf numeric, tenant2_lease_end date,
  tenant3       text, tenant3_sf numeric, tenant3_lease_end date,
  PRIMARY KEY (loan_id, seq)
);

CREATE TABLE market_rates (
  series        text NOT NULL,                 -- 'SOFR', 'UST5', 'UST10'
  as_of         date NOT NULL,
  rate          numeric NOT NULL,
  source_id     text NOT NULL REFERENCES sources(id),
  fetched_at    timestamptz NOT NULL,
  PRIMARY KEY (series, as_of)
);

CREATE TABLE sync_runs (
  id            text PRIMARY KEY,
  started_at    timestamptz NOT NULL,
  finished_at   timestamptz,
  ok            boolean NOT NULL,
  sources       jsonb NOT NULL                 -- per source: state, rows, note
);

CREATE INDEX properties_parcel_idx ON properties (parcel_id);
CREATE INDEX recorded_documents_property_idx ON recorded_documents (property_id, recorded_on);
CREATE INDEX recorded_sales_property_idx ON recorded_sales (property_id, sale_date);
CREATE INDEX slp_property_idx ON securitized_loan_properties (property_id);
