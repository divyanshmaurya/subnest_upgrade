import { describe, expect, it } from 'vitest';
import {
  assetFigures,
  assetFromBuilding,
  assetFromDeal,
  debtMaturityLadder,
  debtMetrics,
  emptyAsset,
  isInterestOnly,
  isMissingTableError,
  leaseExpirationsByYear,
  normalizeAsset,
  parseRentRollPaste,
  portfolioRollup,
  topTenants,
  validateRentRollRow,
  type Asset,
} from '../shared/portfolio.js';
import type { RentRollRow } from '../shared/types.js';
import type { Building, BuildingReport, RecordedDocument, SecLoan, StorefrontSummary } from '../shared/records/types.js';
import type { PipelineDeal } from '../shared/pipeline.js';

// Synthetic inputs only.
const NOW = '2026-12-08T12:00:00.000Z';
const AS_OF = '2026-12-08';

function row(id: string, tenant: string, sf: number, rentPsf: number | null, end: string | null, start: string | null = '2020-01-01', floor = '2'): RentRollRow {
  const vacant = tenant === 'Vacant';
  return { id, suite: id, floor, tenant, vacant, sf, rentPsf: vacant ? null : rentPsf, leaseStart: vacant ? null : start, leaseEnd: vacant ? null : end, quote: '', confidence: 'high' };
}

function asset(id: string, patch: Partial<Asset>): Asset {
  return { ...emptyAsset({ id, name: `Asset ${id}`, now: NOW }), ...patch };
}

const A = asset('a', {
  grossSf: 100_000,
  rentableSf: 90_000,
  rentableSfSource: 'user',
  purchasePrice: 50_000_000,
  rentRoll: [row('1', 'Tenant One', 40_000, 50, '2028-06-30'), row('2', 'Tenant Two', 40_000, 40, '2031-12-31'), row('3', 'Vacant', 20_000, null, null)],
  loans: [{ id: 'l1', lender: 'Lender A', balance: 30_000_000, rate: 0.05, maturity: '2028-01-01', amortYears: 0, ioMonths: null }],
});
const B = asset('b', {
  grossSf: 50_000,
  rentRoll: [row('4', 'Tenant One', 10_000, 60, '2027-03-31'), row('5', 'Tenant Three', 30_000, 30, '2026-06-30')],
  loans: [{ id: 'l2', lender: 'Lender B', balance: 10_000_000, rate: 0.07, maturity: '2032-05-01', amortYears: 30, ioMonths: null }],
  periods: [
    { id: 'p1', label: 'Q2 2026', date: '2026-06-30', noi: 300_000, collections: 320_000, distributions: 100_000 },
    { id: 'p2', label: 'Q3 2026', date: '2026-09-30', noi: 400_000, collections: 410_000, distributions: 150_000 },
  ],
});

describe('asset figures', () => {
  it('occupancy by SF, rent-roll NOI when no period', () => {
    const f = assetFigures(A, AS_OF);
    expect(f.occupancy).toBeCloseTo(0.8, 10);
    expect(f.noi).toBe(40_000 * 50 + 40_000 * 40);
    expect(f.noiSource).toBe('rentRoll');
    expect(f.debt).toBe(30_000_000);
    expect(f.annualDebtService).toBeCloseTo(1_500_000, 6);
    const m = debtMetrics(f);
    expect(m.ltv).toBeCloseTo(0.6, 10);
    expect(m.debtYield).toBeCloseTo(3_600_000 / 30_000_000, 10);
    expect(m.dscr).toBeCloseTo(3_600_000 / 1_500_000, 10);
  });
  it('latest period NOI annualized', () => {
    const f = assetFigures(B, AS_OF);
    expect(f.noi).toBe(1_600_000);
    expect(f.noiSource).toBe('period');
  });
  it('interest-only window', () => {
    const l = { id: 'x', lender: '', balance: 1, rate: 0.05, maturity: null, amortYears: 30, ioMonths: 24, originated: '2026-01-01' };
    expect(isInterestOnly(l, '2027-06-01')).toBe(true);
    expect(isInterestOnly(l, '2028-01-02')).toBe(false);
  });
});

describe('portfolio rollup', () => {
  const r = portfolioRollup([A, B], AS_OF);
  it('counts and sums', () => {
    expect(r.buildings).toBe(2);
    expect(r.grossSf).toBe(150_000);
    expect(r.rentableSf).toBe(90_000);
    expect(r.debt).toBe(40_000_000);
  });
  it('occupancy weighted by SF across rent rolls', () => {
    expect(r.occupancy).toBeCloseTo((80_000 + 40_000) / 140_000, 10);
    expect(r.occupancyAssets).toBe(2);
  });
  it('NOI across assets', () => {
    expect(r.noi).toBe(3_600_000 + 1_600_000);
    expect(r.noiAssets).toBe(2);
  });
  it('weighted rate and 24-month maturities', () => {
    expect(r.weightedRate).toBeCloseTo((30 * 0.05 + 10 * 0.07) / 40, 10);
    expect(r.maturing24).toBe(30_000_000);
    expect(r.maturing24Loans).toBe(1);
  });
  it('WALT is rent-weighted, expired leases count as zero', () => {
    expect(r.walt).toBeGreaterThan(0);
    expect(r.walt).toBeLessThan(5.1);
  });
  it('empty portfolio', () => {
    const e = portfolioRollup([], AS_OF);
    expect(e.buildings).toBe(0);
    expect(e.occupancy).toBeNull();
    expect(e.noi).toBeNull();
    expect(e.walt).toBeNull();
    expect(e.weightedRate).toBeNull();
  });
});

describe('expirations, ladder, tenants', () => {
  it('expirations by year start at the as-of year and fold past expiries into it', () => {
    const e = leaseExpirationsByYear([A, B], AS_OF);
    expect(e[0].year).toBe(2026);
    expect(e[0].sf).toBe(30_000);
    expect(e.find((x) => x.year === 2027)?.sf).toBe(10_000);
    expect(e.find((x) => x.year === 2029)?.sf).toBe(0);
    expect(e[e.length - 1].year).toBe(2031);
    expect(e.reduce((s, x) => s + x.sf, 0)).toBe(120_000);
  });
  it('maturity ladder', () => {
    const l = debtMaturityLadder([A, B], AS_OF);
    expect(l.map((x) => x.year)).toEqual([2028, 2032]);
    expect(l[0].loans[0].assetName).toBe('Asset a');
  });
  it('top tenants combine the same name across buildings', () => {
    const t = topTenants([A, B]);
    expect(t[0].tenant).toBe('Tenant One');
    expect(t[0].rent).toBe(2_000_000 + 600_000);
    expect(t[0].assets).toEqual(['Asset a', 'Asset b']);
    expect(t.reduce((s, x) => s + x.share, 0)).toBeCloseTo(1, 10);
  });
});

describe('assetFromBuilding', () => {
  const b = {
    bbl: '1000010001',
    address: '1 Example Street',
    assetClass: 'office',
    submarket: 'Midtown',
    grossSf: 250_000,
    bldgClass: 'O4',
    zoning: 'C5-3',
    yearBuilt: 0 as unknown as number,
    floors: 20,
  } as unknown as Building;
  const report: BuildingReport = { bbl: b.bbl, year: 2024, occupancy: 62, reportedGfa: 240_000, largestUse: 'Office', energyStar: 70, siteEui: 80, emissions: 1000 };
  const older: BuildingReport = { ...report, year: 2023, occupancy: 70 };
  const loan: SecLoan = {
    id: 'L1',
    trust: 'Example Trust 2020-X',
    cik: '1',
    filingUrl: 'https://example.invalid/f',
    assetNumber: '7',
    balance: 80_000_000,
    originalAmount: 90_000_000,
    rate: 0.04,
    maturity: '2030-01-01',
    paymentStatus: '0',
    paymentStatusLabel: 'Current',
    servicer: null,
    specialServicingDate: null,
    periodEnd: '2026-09-30',
    properties: [{ name: null, address: null, city: null, zip: null, typeCode: 'OF', bbl: b.bbl, rentableSf: 230_000, occupancy: 0.81, noi: 9_000_000, dscr: 1.4, valuation: 150_000_000, valuationDate: '2020-01-01', financialsDate: '2026-06-30', tenants: [] }],
  };
  const deed: RecordedDocument = { id: 'D1', bbl: b.bbl, docType: 'DEED', docLabel: 'Deed', docClass: 'deed', documentDate: '2019-05-01', recordedOn: '2019-05-10', amount: 120_000_000, party1: [], party2: [], roles: ['Grantor', 'Grantee'], goodThrough: null };
  const store: StorefrontSummary = { bbl: b.bbl, year: 2024, storefronts: 4, vacant: 1, activities: [], soonestLeaseExpiration: null };
  const a = assetFromBuilding(
    b,
    { reportsByBbl: new Map([[b.bbl, [older, report]]]), loansByBbl: new Map([[b.bbl, [loan]]]), docsByBbl: new Map([[b.bbl, [deed]]]), storefrontsByBbl: new Map([[b.bbl, store]]) },
    { id: 'x', now: NOW },
  );
  it('fills public facts and leaves financials blank', () => {
    expect(a.bbl).toBe(b.bbl);
    expect(a.grossSf).toBe(250_000);
    expect(a.assetClass).toBe('Office');
    expect(a.purchasePrice).toBeNull();
    expect(a.rentRoll).toEqual([]);
    expect(a.periods).toEqual([]);
    expect(a.publicRecord?.yearBuilt).toBeNull(); // zero means unknown
    expect(a.publicRecord?.floors).toBe(20);
  });
  it('reported occupancy is the latest year, as a ratio, attributed', () => {
    expect(a.publicRecord?.reportedOccupancy?.value).toBeCloseTo(0.62, 10);
    expect(a.publicRecord?.reportedOccupancy?.year).toBe(2024);
    expect(a.publicRecord?.reportedOccupancy?.source).toMatch(/benchmarking/i);
  });
  it('securitized loan is a reference, not debt', () => {
    expect(a.loans).toEqual([]);
    expect(a.publicRecord?.securitizedLoans[0].balance).toBe(80_000_000);
    expect(a.publicRecord?.securitizedLoans[0].reportedOccupancy).toBe(0.81);
  });
  it('rentable SF from the SEC filing, kept apart from gross SF', () => {
    expect(a.rentableSf).toBe(230_000);
    expect(a.rentableSfSource).toBe('sec');
  });
  it('deed and storefronts', () => {
    expect(a.publicRecord?.lastDeed?.amount).toBe(120_000_000);
    expect(a.publicRecord?.lastMortgage).toBeNull();
    expect(a.publicRecord?.storefronts?.vacant).toBe(1);
  });
  it('works without records', () => {
    const bare = assetFromBuilding(b, null, { id: 'y', now: NOW });
    expect(bare.publicRecord?.securitizedLoans).toEqual([]);
    expect(bare.rentableSf).toBeNull();
  });
});

describe('assetFromDeal', () => {
  const d: PipelineDeal = {
    id: 'deal-x',
    name: 'Example Deal',
    submarket: 'Midtown',
    assetType: 'Office',
    stage: 'Closed',
    owner: 'u',
    price: 40_000_000,
    noi: 2_400_000,
    rsf: 80_000,
    occupancy: 0.9,
    leveredIrr: null,
    holdYears: null,
    source: 'deal-desk',
    updatedAt: NOW,
    bbl: '1000020002',
    grossSf: 95_000,
  };
  it('carries the underwriting as baseline', () => {
    const a = assetFromDeal(d, { id: 'z', now: NOW });
    expect(a.baseline).toEqual({ fromDealId: 'deal-x', occupancy: 0.9, noi: 2_400_000, price: 40_000_000 });
    expect(a.purchasePrice).toBe(40_000_000);
    expect(a.grossSf).toBe(95_000);
    expect(a.rentableSf).toBe(80_000);
    expect(a.rentableSfSource).toBe('pipeline');
    expect(a.bbl).toBe('1000020002');
  });
});

describe('rent-roll paste', () => {
  it('tab-separated from Excel', () => {
    const text = ['Suite\tFloor\tTenant\tSF\tRent per SF\tStart\tEnd', '200\t2\tTenant One\t12,500\t$65.00\t1/1/2022\t12/31/2031', '300\t3\tVacant\t8,000\t\t\t', 'Total\t\t\t20,500\t\t\t'].join('\n');
    const p = parseRentRollPaste(text);
    expect(p.delimiter).toBe('tab');
    expect(p.errors).toEqual([]);
    expect(p.rows).toHaveLength(2);
    expect(p.rows[0]).toMatchObject({ suite: '200', floor: '2', tenant: 'Tenant One', sf: 12_500, rentPsf: 65, leaseStart: '2022-01-01', leaseEnd: '2031-12-31', vacant: false });
    expect(p.rows[1]).toMatchObject({ tenant: 'Vacant', vacant: true, sf: 8000, rentPsf: null });
  });
  it('comma-separated with quotes', () => {
    const text = 'Unit,Floor,Tenant Name,RSF,Rent PSF,Commencement,Expiration\r\n5A,5,"Tenant, Two",4000,"$1,200.00",2023-02-01,2028-01-31\r\n';
    const p = parseRentRollPaste(text);
    expect(p.delimiter).toBe('comma');
    expect(p.rows[0]).toMatchObject({ tenant: 'Tenant, Two', sf: 4000, rentPsf: 1200 });
  });
  it('reports every bad row with its line number', () => {
    const text = ['Suite,Floor,Tenant,SF,Rent per SF,Start,End', '1,1,A,abc,50,2022-01-01,2030-01-01', '2,1,B,1000,,2022-01-01,2030-01-01', '3,1,C,1000,50,2025-01-01,2024-01-01', '4,1,D,1000,50,2022-01-01,someday', '5,1,E,1000,50,2022-01-01,2030-01-01'].join('\n');
    const p = parseRentRollPaste(text);
    expect(p.rows.map((r) => r.tenant)).toEqual(['E']);
    expect(p.errors.map((e) => e.line)).toEqual([2, 3, 4, 5]);
    expect(p.errors[0].message).toMatch(/SF/);
    expect(p.errors[1].message).toMatch(/Rent per SF/);
    expect(p.errors[2].message).toMatch(/not after/);
    expect(p.errors[3].message).toMatch(/not a date/);
  });
  it('refuses a paste without the needed header columns', () => {
    const p = parseRentRollPaste('a,b,c\n1,2,3');
    expect(p.rows).toEqual([]);
    expect(p.errors[0].message).toMatch(/header row needs/);
  });
  it('empty paste', () => {
    expect(parseRentRollPaste('  \n ').errors[0].message).toMatch(/Nothing/);
  });
  it('validateRentRollRow accepts numbers from the AI path', () => {
    const c = validateRentRollRow({ suite: '1', floor: '1', tenant: 'X', sf: 1000, rentPsf: 50, leaseStart: '2022-01-01', leaseEnd: '2030-01-01' }, 'id', 'q');
    expect(c.errors).toEqual([]);
    expect(c.row?.sf).toBe(1000);
  });
});

describe('supabase helpers', () => {
  it('recognizes a missing table', () => {
    expect(isMissingTableError({ code: '42P01', message: 'x' })).toBe(true);
    expect(isMissingTableError({ code: 'PGRST205', message: "Could not find the table 'public.assets' in the schema cache" })).toBe(true);
    expect(isMissingTableError({ message: 'relation "public.assets" does not exist' })).toBe(true);
    expect(isMissingTableError({ code: '42501', message: 'permission denied' })).toBe(false);
    expect(isMissingTableError(null)).toBe(false);
  });
  it('normalizes stored rows', () => {
    expect(normalizeAsset(null)).toBeNull();
    const a = normalizeAsset({ id: 'q', name: 'Q', partners: [{ id: 'p', name: 'P', role: 'LP' }] });
    expect(a?.rentRoll).toEqual([]);
    expect(a?.partners[0].contributions).toEqual([]);
    expect(a?.waterfall).toEqual({ prefRate: 0, tiers: [] });
  });
});
