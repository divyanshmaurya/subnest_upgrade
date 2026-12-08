// Row types for the Market database. They mirror db/schema.sql column for column (snake_case
// there, camelCase here). Areas and rents are in the market's own unit and currency
// (markets.area_unit, markets.currency): square feet and USD in New York, square metres and
// GBP in London. Normalizing for comparison happens at display time (see marketUnits.ts).

export type MarketId = 'nyc' | 'london';
export type AreaUnit = 'sf' | 'sqm';
export type Currency = 'USD' | 'GBP';

export const ASSET_CLASSES = ['office', 'retail', 'multifamily', 'mixed_use', 'hotel', 'industrial', 'development'] as const;
export type AssetClass = (typeof ASSET_CLASSES)[number];

export const ASSET_LABEL: Record<AssetClass, string> = {
  office: 'Office',
  retail: 'Retail',
  multifamily: 'Multifamily',
  mixed_use: 'Mixed-use',
  hotel: 'Hotel',
  industrial: 'Industrial',
  development: 'Development site',
};

export type BuildingClass = 'A' | 'B' | 'C';
export type ListingStatus = 'active' | 'in_contract' | 'sold' | 'withdrawn';
export type SourceKind = 'broker_feed' | 'public_record' | 'manual';
export type OwnerType = 'private' | 'reit' | 'institutional' | 'family_office' | 'lender_reo' | 'estate' | 'fund_end_of_life';
export type LenderType = 'bank' | 'cmbs' | 'debt_fund' | 'life_company' | 'agency';
export type BuyerType = 'private' | 'reit' | 'institutional' | 'family_office' | 'user' | 'foreign';

export const OWNER_LABEL: Record<OwnerType, string> = {
  private: 'Private investor',
  reit: 'REIT',
  institutional: 'Institutional',
  family_office: 'Family office',
  lender_reo: 'Lender-owned (REO)',
  estate: 'Estate',
  fund_end_of_life: 'Fund at end of life',
};

export interface Market {
  id: MarketId;
  name: string;
  country: string;
  metro: string;
  currency: Currency;
  areaUnit: AreaUnit;
  /** Map view: center and zoom. */
  center: [number, number];
  zoom: number;
  /** Rough bounding box [south, west, north, east] used by the ingest rules. */
  bbox: [number, number, number, number];
}

export interface Submarket {
  id: string;
  marketId: MarketId;
  name: string;
  /** Borough in New York, district or borough in London. */
  district: string;
  lat: number;
  lng: number;
}

export interface Owner {
  id: string;
  name: string;
  ownerType: OwnerType;
}

export interface Broker {
  id: string;
  name: string;
  firm: string;
}

export interface Source {
  id: string;
  marketId: MarketId;
  name: string;
  kind: SourceKind;
  lastRefreshed: string;
  /** Rows received on the last refresh, before de-duplication and validation. */
  rowsReceived: number;
}

export interface Property {
  id: string;
  marketId: MarketId;
  submarketId: string;
  address: string;
  buildingName: string | null;
  lat: number;
  lng: number;
  assetClass: AssetClass;
  buildingClass: BuildingClass | null;
  yearBuilt: number | null;
  yearRenovated: number | null;
  floors: number | null;
  grossArea: number;
  lotArea: number;
  zoning: string;
  builtFar: number;
  allowedFar: number;
  ownerId: string;
  sourceId: string;
  updatedAt: string;
}

export interface Listing {
  id: string;
  propertyId: string;
  status: ListingStatus;
  askingPrice: number;
  /** Null for development sites (no operating income). */
  noiInPlace: number | null;
  occupancy: number | null;
  waltYears: number | null;
  inPlaceRent: number | null;
  marketRent: number | null;
  topTenantShare: number | null;
  rollover24mShare: number | null;
  listedOn: string;
  brokerId: string;
  sourceId: string;
  updatedAt: string;
}

export interface PriceChange {
  id: string;
  listingId: string;
  changedOn: string;
  oldPrice: number;
  newPrice: number;
}

export interface Sale {
  id: string;
  propertyId: string;
  closedOn: string;
  price: number;
  /** Null for development sites. */
  capRate: number | null;
  buyerType: BuyerType;
  sellerType: OwnerType;
  sourceId: string;
}

export interface Loan {
  id: string;
  propertyId: string;
  lenderType: LenderType;
  balance: number;
  rate: number;
  maturityDate: string;
  sourceId: string;
}

export type IngestAction = 'merged_duplicate' | 'quarantined';

export interface IngestIssue {
  id: string;
  sourceId: string;
  /** The raw feed row's own id. */
  rawId: string;
  action: IngestAction;
  rule: string;
  detail: string;
  /** For merges: the listing the duplicate was folded into. */
  listingId: string | null;
  /** The raw row as received (JSON), so the report can show before and after. */
  raw: string;
}

export interface MarketTables {
  markets: Market[];
  submarkets: Submarket[];
  owners: Owner[];
  brokers: Broker[];
  sources: Source[];
  properties: Property[];
  listings: Listing[];
  priceHistory: PriceChange[];
  sales: Sale[];
  loans: Loan[];
  ingestIssues: IngestIssue[];
}
