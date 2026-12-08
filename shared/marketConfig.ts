// Market definitions for the synthetic database: submarkets with approximate real centroids,
// a price tier, a property-mix profile, and the source feeds. Adding a market is one entry
// here (and, in a real deployment, one row in `markets` plus a feed in `sources`).

import type { AssetClass, Market, MarketId, Source } from './marketTypes.js';

/** Fixed "as of" date for every generated row, so the data and tests never drift. */
export const MARKET_AS_OF = '2026-12-07';

export type Profile = 'core' | 'resi' | 'mixed' | 'outer' | 'industrial';
export type Tier = 1 | 2 | 3 | 4;

export interface SubmarketDef {
  name: string;
  district: string;
  lat: number;
  lng: number;
  tier: Tier;
  profile: Profile;
}

export interface MarketConfig {
  market: Market;
  seed: number;
  /** Listing ids look like `${prefix}-L-00042`. */
  prefix: string;
  submarkets: SubmarketDef[];
  counts: { active: number; inContract: number; withdrawn: number; sales: number; loans: number; duplicates: number; invalid: number; newToday: number };
  /** Multiplies the base (New York, USD per SF) rent to get local rent per local area unit. */
  rentFactor: number;
  /** Added to every base cap rate. */
  capShift: number;
  /** Local area units per square foot (1 for SF, 1/10.7639 for square metres). */
  areaPerSf: number;
  /** Point scatter around a submarket centroid, in degrees. */
  jitter: number;
  streetSuffixes: string[];
  sources: Omit<Source, 'rowsReceived'>[];
  /** Feed that carries closed sales and loans. */
  recordsSourceId: string;
}

export const PROFILE_MIX: Record<Profile, Record<AssetClass, number>> = {
  core: { office: 36, retail: 14, multifamily: 14, mixed_use: 16, hotel: 9, industrial: 0, development: 6 },
  resi: { office: 5, retail: 15, multifamily: 46, mixed_use: 24, hotel: 2, industrial: 0, development: 8 },
  mixed: { office: 16, retail: 15, multifamily: 28, mixed_use: 20, hotel: 4, industrial: 7, development: 10 },
  outer: { office: 4, retail: 16, multifamily: 44, mixed_use: 24, hotel: 1, industrial: 2, development: 9 },
  industrial: { office: 5, retail: 9, multifamily: 14, mixed_use: 10, hotel: 1, industrial: 41, development: 20 },
};

const NYC_SUBMARKETS: SubmarketDef[] = [
  // Manhattan
  { name: 'Financial District', district: 'Manhattan', lat: 40.7075, lng: -74.011, tier: 1, profile: 'core' },
  { name: 'Tribeca', district: 'Manhattan', lat: 40.7175, lng: -74.0085, tier: 1, profile: 'resi' },
  { name: 'SoHo', district: 'Manhattan', lat: 40.7233, lng: -74.0005, tier: 1, profile: 'core' },
  { name: 'Greenwich Village', district: 'Manhattan', lat: 40.7336, lng: -73.9995, tier: 1, profile: 'resi' },
  { name: 'Lower East Side', district: 'Manhattan', lat: 40.716, lng: -73.986, tier: 2, profile: 'resi' },
  { name: 'Chelsea', district: 'Manhattan', lat: 40.7445, lng: -73.9985, tier: 1, profile: 'core' },
  { name: 'Midtown South', district: 'Manhattan', lat: 40.7425, lng: -73.988, tier: 1, profile: 'core' },
  { name: 'Murray Hill', district: 'Manhattan', lat: 40.7479, lng: -73.9775, tier: 2, profile: 'resi' },
  { name: 'Midtown', district: 'Manhattan', lat: 40.7565, lng: -73.985, tier: 1, profile: 'core' },
  { name: 'Midtown East', district: 'Manhattan', lat: 40.7555, lng: -73.9715, tier: 1, profile: 'core' },
  { name: 'Hudson Yards', district: 'Manhattan', lat: 40.7536, lng: -73.998, tier: 1, profile: 'core' },
  { name: 'Upper West Side', district: 'Manhattan', lat: 40.787, lng: -73.9754, tier: 1, profile: 'resi' },
  { name: 'Upper East Side', district: 'Manhattan', lat: 40.7736, lng: -73.9566, tier: 1, profile: 'resi' },
  { name: 'Harlem', district: 'Manhattan', lat: 40.8116, lng: -73.9465, tier: 2, profile: 'resi' },
  { name: 'Washington Heights', district: 'Manhattan', lat: 40.8417, lng: -73.9394, tier: 3, profile: 'resi' },
  // Brooklyn
  { name: 'Downtown Brooklyn', district: 'Brooklyn', lat: 40.693, lng: -73.987, tier: 2, profile: 'mixed' },
  { name: 'DUMBO', district: 'Brooklyn', lat: 40.7025, lng: -73.9875, tier: 2, profile: 'mixed' },
  { name: 'Williamsburg', district: 'Brooklyn', lat: 40.7135, lng: -73.9565, tier: 2, profile: 'mixed' },
  { name: 'Greenpoint', district: 'Brooklyn', lat: 40.7295, lng: -73.951, tier: 2, profile: 'mixed' },
  { name: 'Bushwick', district: 'Brooklyn', lat: 40.6944, lng: -73.9213, tier: 3, profile: 'mixed' },
  { name: 'Park Slope', district: 'Brooklyn', lat: 40.671, lng: -73.9794, tier: 2, profile: 'outer' },
  { name: 'Sunset Park', district: 'Brooklyn', lat: 40.6475, lng: -74.0055, tier: 3, profile: 'industrial' },
  { name: 'Red Hook', district: 'Brooklyn', lat: 40.677, lng: -74.0075, tier: 3, profile: 'industrial' },
  { name: 'Bedford-Stuyvesant', district: 'Brooklyn', lat: 40.6872, lng: -73.9418, tier: 3, profile: 'outer' },
  { name: 'Crown Heights', district: 'Brooklyn', lat: 40.6694, lng: -73.9422, tier: 3, profile: 'outer' },
  // Queens
  { name: 'Long Island City', district: 'Queens', lat: 40.7447, lng: -73.9455, tier: 2, profile: 'mixed' },
  { name: 'Astoria', district: 'Queens', lat: 40.7644, lng: -73.9235, tier: 3, profile: 'outer' },
  { name: 'Flushing', district: 'Queens', lat: 40.7605, lng: -73.8305, tier: 3, profile: 'mixed' },
  { name: 'Jamaica', district: 'Queens', lat: 40.7027, lng: -73.799, tier: 4, profile: 'mixed' },
  { name: 'Maspeth', district: 'Queens', lat: 40.7294, lng: -73.9066, tier: 3, profile: 'industrial' },
  { name: 'Jackson Heights', district: 'Queens', lat: 40.7557, lng: -73.8831, tier: 3, profile: 'outer' },
  { name: 'Forest Hills', district: 'Queens', lat: 40.7181, lng: -73.8448, tier: 3, profile: 'outer' },
  { name: 'Ridgewood', district: 'Queens', lat: 40.7043, lng: -73.9018, tier: 3, profile: 'outer' },
  // Bronx
  { name: 'Mott Haven', district: 'Bronx', lat: 40.8091, lng: -73.9229, tier: 3, profile: 'mixed' },
  { name: 'Hunts Point', district: 'Bronx', lat: 40.8125, lng: -73.884, tier: 4, profile: 'industrial' },
  { name: 'Fordham', district: 'Bronx', lat: 40.8615, lng: -73.89, tier: 4, profile: 'outer' },
  { name: 'Riverdale', district: 'Bronx', lat: 40.8995, lng: -73.9065, tier: 3, profile: 'outer' },
  { name: 'Parkchester', district: 'Bronx', lat: 40.837, lng: -73.8607, tier: 4, profile: 'outer' },
  // Staten Island
  { name: 'St. George', district: 'Staten Island', lat: 40.6415, lng: -74.0805, tier: 4, profile: 'outer' },
  { name: 'Stapleton', district: 'Staten Island', lat: 40.627, lng: -74.0795, tier: 4, profile: 'outer' },
  { name: 'Bloomfield', district: 'Staten Island', lat: 40.6115, lng: -74.1745, tier: 4, profile: 'industrial' },
];

const LONDON_SUBMARKETS: SubmarketDef[] = [
  { name: 'City of London', district: 'City of London', lat: 51.5155, lng: -0.0922, tier: 1, profile: 'core' },
  { name: 'Canary Wharf', district: 'Tower Hamlets', lat: 51.5045, lng: -0.0195, tier: 1, profile: 'core' },
  { name: 'West End', district: 'Westminster', lat: 51.5117, lng: -0.141, tier: 1, profile: 'core' },
  { name: 'Shoreditch', district: 'Hackney', lat: 51.5265, lng: -0.0786, tier: 2, profile: 'mixed' },
  { name: "King's Cross", district: 'Camden', lat: 51.5321, lng: -0.124, tier: 2, profile: 'mixed' },
  { name: 'Southwark', district: 'Southwark', lat: 51.502, lng: -0.096, tier: 2, profile: 'mixed' },
  { name: 'Paddington', district: 'Westminster', lat: 51.517, lng: -0.177, tier: 2, profile: 'resi' },
  { name: 'Stratford', district: 'Newham', lat: 51.543, lng: -0.003, tier: 3, profile: 'mixed' },
  { name: 'Battersea', district: 'Wandsworth', lat: 51.474, lng: -0.155, tier: 3, profile: 'resi' },
  { name: 'Hammersmith', district: 'Hammersmith and Fulham', lat: 51.4927, lng: -0.224, tier: 3, profile: 'outer' },
  { name: 'Croydon', district: 'Croydon', lat: 51.3762, lng: -0.0982, tier: 4, profile: 'outer' },
  { name: 'Park Royal', district: 'Ealing', lat: 51.529, lng: -0.277, tier: 4, profile: 'industrial' },
];

export const MARKET_CONFIGS: Record<MarketId, MarketConfig> = {
  nyc: {
    market: {
      id: 'nyc',
      name: 'New York City',
      country: 'US',
      metro: 'New York',
      currency: 'USD',
      areaUnit: 'sf',
      center: [40.735, -73.945],
      zoom: 11,
      bbox: [40.49, -74.27, 40.93, -73.68],
    },
    seed: 20261207,
    prefix: 'NYC',
    submarkets: NYC_SUBMARKETS,
    counts: { active: 2500, inContract: 60, withdrawn: 40, sales: 1500, loans: 400, duplicates: 60, invalid: 40, newToday: 14 },
    rentFactor: 1,
    capShift: 0,
    areaPerSf: 1,
    jitter: 0.0065,
    streetSuffixes: ['Street', 'Street', 'Street', 'Avenue', 'Avenue', 'Place', 'Lane'],
    sources: [
      { id: 'src-nyc-listwell', marketId: 'nyc', name: 'Listwell broker feed', kind: 'broker_feed', lastRefreshed: '2026-12-07' },
      { id: 'src-nyc-brickline', marketId: 'nyc', name: 'Brickline listing exchange', kind: 'broker_feed', lastRefreshed: '2026-12-06' },
      { id: 'src-nyc-records', marketId: 'nyc', name: 'City deed and mortgage filings (sample)', kind: 'public_record', lastRefreshed: '2026-12-01' },
      { id: 'src-nyc-analyst', marketId: 'nyc', name: 'Analyst entries', kind: 'manual', lastRefreshed: '2026-12-05' },
    ],
    recordsSourceId: 'src-nyc-records',
  },
  london: {
    market: {
      id: 'london',
      name: 'London',
      country: 'GB',
      metro: 'London',
      currency: 'GBP',
      areaUnit: 'sqm',
      center: [51.505, -0.12],
      zoom: 11,
      bbox: [51.28, -0.52, 51.7, 0.34],
    },
    seed: 51507,
    prefix: 'LDN',
    submarkets: LONDON_SUBMARKETS,
    counts: { active: 300, inContract: 10, withdrawn: 6, sales: 180, loans: 50, duplicates: 8, invalid: 6, newToday: 3 },
    // USD/SF rents → GBP/sqm: × 10.7639 SF per sqm ÷ 1.27 USD per GBP × 0.85 local level.
    rentFactor: (10.7639 / 1.27) * 0.85,
    capShift: -0.004,
    areaPerSf: 1 / 10.7639,
    jitter: 0.008,
    streetSuffixes: ['Street', 'Road', 'Lane', 'Yard', 'Row', 'Square', 'Place'],
    sources: [
      { id: 'src-ldn-thameside', marketId: 'london', name: 'Thameside agents feed', kind: 'broker_feed', lastRefreshed: '2026-12-07' },
      { id: 'src-ldn-records', marketId: 'london', name: 'Title register extracts (sample)', kind: 'public_record', lastRefreshed: '2026-11-30' },
      { id: 'src-ldn-analyst', marketId: 'london', name: 'Analyst entries', kind: 'manual', lastRefreshed: '2026-12-04' },
    ],
    recordsSourceId: 'src-ldn-records',
  },
};

export const MARKET_IDS: MarketId[] = ['nyc', 'london'];

/** Sample exchange rate used only to compare markets side by side. Labeled as a sample in the UI. */
export const SAMPLE_FX_TO_USD: Record<string, number> = { USD: 1, GBP: 1.27 };
export const SF_PER_SQM = 10.7639;

/** The New York funnel under the default buy box, quoted on the landing page (a test keeps it true). */
export const NYC_SAMPLE_FUNNEL = { active: 2499, inBuyBox: 724, topMatches: 12 } as const;
