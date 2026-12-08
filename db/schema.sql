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
    ('private', 'reit', 'institutional', 'family_office', 'lender_reo', 'estate', 'fund_end_of_life'))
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
  submarket_id    text NOT NULL REFERENCES submarkets(id),
  address         text NOT NULL,
  building_name   text,
  lat             double precision NOT NULL,
  lng             double precision NOT NULL,
  asset_class     text NOT NULL CHECK (asset_class IN
    ('office', 'retail', 'multifamily', 'mixed_use', 'hotel', 'industrial', 'development')),
  building_class  text CHECK (building_class IN ('A', 'B', 'C')),
  year_built      integer,
  year_renovated  integer,
  floors          integer,
  gross_area      numeric NOT NULL CHECK (gross_area > 0),   -- in markets.area_unit
  lot_area        numeric NOT NULL CHECK (lot_area > 0),
  zoning          text NOT NULL,
  built_far       numeric NOT NULL,
  allowed_far     numeric NOT NULL,
  owner_id        text NOT NULL REFERENCES owners(id),
  source_id       text NOT NULL REFERENCES sources(id),
  updated_at      date NOT NULL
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
