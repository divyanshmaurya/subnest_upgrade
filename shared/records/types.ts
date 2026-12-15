/**
 * Public records: the shapes the sync writes (public/data/records/*.json, and the same files on
 * the AWS data address) and the app reads. Every file carries its source and dates; every row
 * is stored as published. Zero means unknown: numeric facts the publisher left at 0 are null here.
 */

export type ParcelScheme = 'nyc_bbl';

/** Asset classes the app uses for public records (PLUTO building class mapped, never guessed). */
export type RecordAssetClass = 'office' | 'retail' | 'mixed_use' | 'hotel' | 'multifamily' | 'industrial' | 'other';

export interface SourceStamp {
  /** Our source id, e.g. 'pluto'. */
  source: string;
  /** Publisher's dataset id, e.g. '64uk-42ks'. */
  dataset: string;
  /** Publisher's last update (ISO), from dataset metadata. */
  publisherUpdated: string | null;
  /** When we fetched the rows (ISO). */
  fetchedAt: string;
  /** The period the rows describe, in words or ISO dates (e.g. 'PLUTO 25v3', 'report years 2022–2024'). */
  period: string | null;
}

/** buildings.json — PLUTO, Manhattan lots with >= 20,000 gross SF, commercial or mixed use. */
export interface Building {
  /** 10-digit BBL string. */
  bbl: string;
  address: string;
  zip: string | null;
  lat: number;
  lng: number;
  assetClass: RecordAssetClass;
  /** e.g. 'loft' for office lofts. */
  subtype: string | null;
  bldgClass: string;
  landUse: string | null;
  /** Nearest app submarket; always approximate. */
  submarket: string | null;
  zoning: string | null;
  overlay: string | null;
  specialDistrict: string | null;
  owner: string | null;
  lotArea: number | null;
  /** Gross SF (city record). */
  grossSf: number | null;
  comSf: number | null;
  officeSf: number | null;
  retailSf: number | null;
  resSf: number | null;
  floors: number | null;
  unitsRes: number | null;
  unitsTotal: number | null;
  lotFront: number | null;
  lotDepth: number | null;
  bldgFront: number | null;
  bldgDepth: number | null;
  /** PLUTO lottype code ('3' corner, '4' through, '1' block assemblage …). */
  lotType: string | null;
  yearBuilt: number | null;
  yearAltered: number | null;
  historicDistrict: string | null;
  landmark: string | null;
  builtFar: number | null;
  residFar: number | null;
  commFar: number | null;
  facilFar: number | null;
  assessedTotal: number | null;
  exemptTotal: number | null;
  condoNo: string | null;
}

export type DocClass = 'deed' | 'mortgage' | 'assignment' | 'satisfaction' | 'other';

/** documents.json — ACRIS deeds and mortgage-class documents, bounded by amount and date. */
export interface RecordedDocument {
  id: string;
  bbl: string;
  docType: string;
  /** Plain-words description from the document control codes. */
  docLabel: string;
  docClass: DocClass;
  documentDate: string | null;
  recordedOn: string | null;
  amount: number | null;
  /** Party 1 names (seller / borrower / assignor), as recorded. */
  party1: string[];
  party2: string[];
  /** What party 1 and party 2 mean for this doc type, e.g. ['Grantor','Grantee']. */
  roles: [string, string];
  goodThrough: string | null;
  /**
   * Company parties only: name as recorded → a fingerprint of its mailing address on this
   * document. The address itself is never stored, and people's addresses are never read.
   * Used to link companies that share an address. Absent in older snapshots.
   */
  partyAddr?: Record<string, string>;
}

/** reports.json — Local Law 84 benchmarking, one row per building and report year. */
export interface BuildingReport {
  bbl: string;
  year: number;
  occupancy: number | null;
  reportedGfa: number | null;
  largestUse: string | null;
  energyStar: number | null;
  siteEui: number | null;
  emissions: number | null;
}

/** storefronts.json — per building, latest reporting year. */
export interface StorefrontSummary {
  bbl: string;
  year: number;
  storefronts: number;
  vacant: number;
  activities: string[];
  soonestLeaseExpiration: string | null;
}

/** liens.json */
export interface LienNotice {
  bbl: string;
  month: string;
  cycle: string;
  buildingClass: string | null;
  waterOnly: boolean;
}

/** charges.json — past-due balances of $50,000 or more. */
export interface PropertyCharge {
  bbl: string;
  pastDue: number;
  extractDate: string | null;
  paymentPlan: boolean;
}

/** sales.json — annualized sales (rolling + ACRIS deeds are separate). */
export interface RecordedSale {
  bbl: string;
  address: string;
  price: number;
  date: string;
  grossSf: number | null;
  buildingClass: string | null;
  /** 'annualized_sales' or 'acris'. */
  source: 'annualized_sales' | 'acris';
  /** When the same sale is also in ACRIS, the document id. */
  acrisMatch: string | null;
}

/** housing.json — DCP Housing Database: non-residential to 20+ homes since 2015. */
export interface HousingJob {
  job: string;
  bbl: string;
  address: string;
  jobType: string;
  status: string;
  occInitial: string | null;
  occProposed: string | null;
  unitsInitial: number | null;
  unitsProposed: number | null;
  filed: string | null;
  completed: string | null;
}

/** filings.json — DOB NOW and older job filings, last 24 months. */
export interface JobFiling {
  job: string;
  bbl: string;
  system: 'dob_now' | 'bis';
  jobType: string;
  status: string | null;
  filed: string | null;
  description: string | null;
  proposedUse: string | null;
  /** Turns a non-residential building into homes. */
  conversion: boolean;
}

/** facades.json — latest facade filing per building. */
export interface FacadeFiling {
  bbl: string;
  cycle: string | null;
  filed: string | null;
  status: string;
}

/** violations.json — open ECB violations per building. */
export interface ViolationSummary {
  bbl: string;
  open: number;
  openClass1: number;
  balanceDue: number;
  latest: string | null;
}

/** loans.json — CMBS loans on New York City properties (SEC Form ABS-EE, Exhibit 102). */
export interface SecLoanProperty {
  name: string | null;
  address: string | null;
  city: string | null;
  zip: string | null;
  typeCode: string | null;
  bbl: string | null;
  rentableSf: number | null;
  occupancy: number | null;
  noi: number | null;
  dscr: number | null;
  valuation: number | null;
  valuationDate: string | null;
  financialsDate: string | null;
  /** Start of the period the NOI covers (a quarter or half year is common). Absent in older snapshots. */
  financialsStart?: string | null;
  tenants: { name: string; sf: number | null; leaseEnd: string | null }[];
}

export interface SecLoan {
  /** trust CIK + asset number. */
  id: string;
  trust: string;
  cik: string;
  filingUrl: string;
  assetNumber: string;
  balance: number | null;
  originalAmount: number | null;
  rate: number | null;
  maturity: string | null;
  paymentStatus: string | null;
  paymentStatusLabel: string | null;
  servicer: string | null;
  specialServicingDate: string | null;
  periodEnd: string | null;
  properties: SecLoanProperty[];
}

/** rates.json */
export interface MarketRates {
  sofr: { rate: number; date: string } | null;
  t5: { rate: number; date: string } | null;
  t10: { rate: number; date: string } | null;
}

export type SourceState = 'loaded' | 'not_loaded' | 'failed' | 'skipped';

export interface ManifestSource {
  id: string;
  name: string;
  publisher: string;
  dataset: string;
  url: string;
  /** File name under records/ (content-hashed on AWS). */
  file: string | null;
  state: SourceState;
  note: string | null;
  publisherUpdated: string | null;
  lastCheck: string | null;
  lastFetch: string | null;
  period: string | null;
  rows: number;
  thresholds: string | null;
  changes: string;
}

export interface Manifest {
  version: 1;
  generatedAt: string;
  borough: 'MN';
  /** 'bundled' when committed in the repo; 'aws' when written by the hourly job. */
  origin: 'bundled' | 'aws';
  sources: ManifestSource[];
}

export interface ChangeItem {
  kind: 'document' | 'loan' | 'lien' | 'filing' | 'facade';
  bbl: string | null;
  date: string | null;
  label: string;
  ref: string | null;
}

export interface Changes {
  since: string | null;
  generatedAt: string;
  items: ChangeItem[];
}

/** Where each source's file lives in records/. */
export const RECORD_FILES = {
  pluto: 'buildings',
  acris: 'documents',
  benchmarking: 'reports',
  housing: 'housing',
  filings: 'filings',
  rates: 'rates',
  sec: 'loans',
  liens: 'liens',
  charges: 'charges',
  facades: 'facades',
  violations: 'violations',
  storefronts: 'storefronts',
  sales: 'sales',
} as const;

export type RecordSourceId = keyof typeof RECORD_FILES;

/** Each data file: { stamp, rows }. */
export interface RecordFile<T> {
  stamp: SourceStamp;
  rows: T[];
}

// ------------------------------------------------------------------ sync bookkeeping (appended)

/** issues.json — rows the sync left out or corrected, with the rule that failed. */
export interface IngestIssue {
  source: string;
  /** Row reference: BBL, document id, filing number … */
  ref: string;
  rule: string;
  detail: string;
}

export interface IngestIssues {
  generatedAt: string;
  rows: IngestIssue[];
}

/** One entry of runs.json (the last 200 runs). */
export interface SyncRunSource {
  id: string;
  state: SourceState | 'unchanged' | 'deferred';
  rows: number;
  ms: number;
  requests: number;
  note: string | null;
}

export interface SyncRun {
  startedAt: string;
  finishedAt: string;
  origin: 'bundled' | 'aws';
  ok: boolean;
  requests: { city: number; other: number };
  sources: SyncRunSource[];
}

export interface SyncRuns {
  runs: SyncRun[];
}
