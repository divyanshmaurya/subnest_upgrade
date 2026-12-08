// Source adapters on fixtures: a few real rows per source saved from the live APIs
// (tests/fixtures/records/*.json). Small synthetic inputs only where noted.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildDocuments, classifyControlCodes, type ControlCode } from '../shared/records/acris.js';
import { isoDate, num, pos } from '../shared/records/adapter.js';
import { benchmarkColumns, normalizeBenchmarking, splitBbls } from '../shared/records/benchmarking.js';
import {
  CHARGES_BATCH,
  ChargesIncomplete,
  chargesBatchQuery,
  fetchChargeBatches,
  lotBatches,
  normalizeCharges,
  resumeFrom,
  type ChargeGroup,
} from '../shared/records/charges.js';
import { normalizeFacades, normalizeViolations, type EcbGroup } from '../shared/records/facades.js';
import { isResidentialOccupancy, normalizeBis, normalizeDobNow, onePerJob } from '../shared/records/filings.js';
import { normalizeHousing } from '../shared/records/housing.js';
import { normalizeLiens } from '../shared/records/liens.js';
import { nearestSubmarket, normalizePluto, submarketCentroids, validateBuildings } from '../shared/records/pluto.js';
import { mapBuildingClass } from '../shared/records/plutoClasses.js';
import { parseSofr, parseTreasuryCsv } from '../shared/records/rates.js';
import { matchAcris, normalizeSales } from '../shared/records/sales.js';
import { socrataUrl } from '../shared/records/socrata.js';
import { normalizeStorefronts } from '../shared/records/storefronts.js';
import type { Building, IngestIssue, RecordedDocument } from '../shared/records/types.js';

const fx = <T = Record<string, string>>(name: string): T => JSON.parse(readFileSync(`tests/fixtures/records/${name}`, 'utf8')) as T;
type Row = Record<string, string | undefined>;

function collect() {
  const issues: IngestIssue[] = [];
  return { issues, issue: (rule: string, ref: string, detail: string) => issues.push({ source: 't', ref, rule, detail }) };
}

describe('value helpers', () => {
  it('zero means unknown, and dates normalize to ISO', () => {
    expect(pos('0')).toBeNull();
    expect(pos('12')).toBe(12);
    expect(num('Not Available')).toBeNull();
    expect(num('3,096')).toBe(3096);
    expect(isoDate('2026-10-30T00:00:00.000')).toBe('2026-10-30');
    expect(isoDate('06/28/2019')).toBe('2019-06-28');
    expect(isoDate('10-31-2099')).toBe('2099-10-31');
    expect(isoDate('20261202')).toBe('2026-12-02');
  });
});

describe('PLUTO buildings', () => {
  const rows = [...fx<Row[]>('pluto.json'), ...fx<Row[]>('pluto_more.json')];
  const { issues, issue } = collect();
  const buildings = normalizePluto(rows, 'Manhattan', issue);

  it('keeps 10-digit BBLs and maps building classes from the dictionary', () => {
    expect(buildings.every((b) => /^\d{10}$/.test(b.bbl))).toBe(true);
    const office = buildings.find((b) => b.bbl === '1008350041')!;
    expect(office.assetClass).toBe('office');
    expect(office.grossSf).toBeGreaterThan(2_000_000);
    expect(buildings.find((b) => b.bbl === '1008350015')!.assetClass).toBe('multifamily');
    const condo = buildings.find((b) => b.bbl === '1008357501')!;
    expect(condo.assetClass).toBe('mixed_use');
    expect(condo.subtype).toBe('condo');
    expect(issues).toHaveLength(0);
  });

  it('leaves out public facilities and institutions (land use 8, classes Y and P)', () => {
    expect(rows.some((r) => r.landuse === '8')).toBe(true);
    expect(buildings.some((b) => b.landUse === '8')).toBe(false);
    expect(buildings).toHaveLength(5);
  });

  it('maps lofts to office with a subtype, and excludes the right families', () => {
    expect(mapBuildingClass('L1', '5')).toEqual({ assetClass: 'office', subtype: 'loft' });
    expect(mapBuildingClass('H1', '5')?.assetClass).toBe('hotel');
    expect(mapBuildingClass('K4', '5')?.assetClass).toBe('retail');
    expect(mapBuildingClass('S9', '4')?.assetClass).toBe('mixed_use');
    expect(mapBuildingClass('E1', '6')?.assetClass).toBe('industrial');
    expect(mapBuildingClass('W1', '8')).toBeNull();
    expect(mapBuildingClass('I1', '5')).toBeNull();
    expect(mapBuildingClass('O4', '7')).toBeNull();
    expect(mapBuildingClass('H8', '3')).toBeNull();
  });

  it('nulls zero year built and assigns the nearest submarket', () => {
    const zero = normalizePluto([{ ...rows[0], yearbuilt: '0', numfloors: '0' }], 'Manhattan');
    expect(zero[0].yearBuilt).toBeNull();
    expect(zero[0].floors).toBeNull();
    const c = submarketCentroids('Manhattan');
    expect(c.length).toBeGreaterThan(10);
    expect(buildings[0].submarket).toBe(nearestSubmarket(buildings[0].lat, buildings[0].lng, c));
    expect(buildings[0].submarket).toBeTruthy();
  });

  it('sends rows without coordinates or with impossible values to ingest issues', () => {
    const { issues: iss, issue: add } = collect();
    const bad = normalizePluto([{ ...rows[0], latitude: undefined, longitude: undefined }, { ...rows[1], yearbuilt: '2999' }], 'Manhattan');
    const kept = validateBuildings(bad, 2026, add);
    expect(kept).toHaveLength(1);
    expect(kept[0].yearBuilt).toBeNull();
    expect(iss.map((i) => i.rule).sort()).toEqual(['impossible_year_built', 'no_coordinates']);
  });
});

describe('ACRIS documents', () => {
  const codes = fx<ControlCode[]>('acris_codes.json');
  const types = classifyControlCodes(codes);

  it('classifies document types from the control-code table', () => {
    expect(types.get('DEED')?.docClass).toBe('deed');
    expect(types.get('DEED')?.roles).toEqual(['Grantor/Seller', 'Grantee/Buyer']);
    expect(types.get('MTGE')?.docClass).toBe('mortgage');
    expect(types.get('M&CON')?.docClass).toBe('mortgage');
    expect(types.get('ASPM')?.docClass).toBe('mortgage');
    expect(types.get('ASST')?.docClass).toBe('assignment');
    expect(types.get('SAT')?.docClass).toBe('satisfaction');
    expect(types.get('AGMT')?.docClass).toBe('other');
    expect(types.get('AL&R')?.docClass).toBe('other');
    expect(types.get('MLEA')?.docClass).toBe('other');
  });

  it('joins Master, Legals and Parties on snapshot lots, one row per document and lot, no addresses', () => {
    const legals = fx<Row[]>('acris_legals.json');
    const snapshot = new Set(['1002120045', '1007000055', '1007000056']);
    const docs = buildDocuments({ codes, master: fx('acris_master.json'), legals, parties: fx('acris_parties.json') }, snapshot, 1);
    expect(docs.map((d) => `${d.id}|${d.bbl}`).sort()).toEqual([
      '2026081000455002|1002120045',
      '2026082800374001|1007000055',
      '2026082800374001|1007000056',
    ]);
    const deed = docs.find((d) => d.id === '2026082800374001')!;
    expect(deed.docClass).toBe('deed');
    expect(deed.amount).toBe(33_500_000);
    expect(deed.recordedOn).toBe('2026-09-03');
    expect(deed.goodThrough).toBe('2026-09-30');
    expect(deed.party1.length + deed.party2.length).toBeGreaterThan(0);
    for (const d of docs) expect(Object.keys(d)).not.toContain('address');
  });
});

describe('benchmarking', () => {
  it('reads column names from metadata and splits multi-lot BBLs', () => {
    expect(benchmarkColumns(['nyc_borough_block_and_lot', 'property_gfa_self_reported', 'total_location_based_ghg'])).toEqual({
      bbl: 'nyc_borough_block_and_lot',
      gfa: 'property_gfa_self_reported',
      emissions: 'total_location_based_ghg',
    });
    expect(splitBbls('1000220017;1000220020')).toEqual(['1000220017', '1000220020']);
    expect(splitBbls('Not Available')).toEqual([]);
  });

  it('keeps snapshot lots; "Not Available" is unknown; occupancy stays a 0–100 percent', () => {
    const rows = fx<Row[]>('benchmarking.json');
    const cols = benchmarkColumns(['nyc_borough_block_and_lot', 'property_gfa_self_reported', 'total_location_based_ghg']);
    const out = normalizeBenchmarking(rows, cols, new Set(['1000220020', '1000270009']));
    expect(out.map((r) => r.bbl)).toEqual(['1000220020', '1000270009']);
    expect(out[0]).toMatchObject({ year: 2025, occupancy: 100, energyStar: null, reportedGfa: 550738, emissions: 1224.86, largestUse: 'Office' });
    expect(out[1].energyStar).toBe(87);
  });
});

describe('housing, filings', () => {
  it('normalizes Housing Database jobs', () => {
    const out = normalizeHousing(fx<Row[]>('housing.json'));
    expect(out.length).toBe(3);
    for (const j of out) {
      expect(j.bbl).toMatch(/^1\d{9}$/);
      expect(j.occInitial).not.toMatch(/^Residential/);
    }
  });

  it('keeps one DOB NOW row per job and flags conversions on non-residential buildings', () => {
    const rows = fx<Row[]>('dobnow.json');
    const bbls = rows.map((r) => r.bbl!).filter(Boolean);
    const office = { assetClass: 'office' } as Building;
    const byBbl = new Map(bbls.map((b) => [b, { ...office, bbl: b }]));
    const out = normalizeDobNow(rows, byBbl, '2026-01-01');
    expect(out.length).toBe(onePerJob(rows).filter((r) => byBbl.has(r.bbl!)).length);
    for (const f of out) {
      const r = rows.find((x) => x.job_filing_number === f.job)!;
      const conv = (num(r.proposed_dwelling_units) ?? 0) > 0 && (num(r.existing_dwelling_units) ?? 0) === 0;
      expect(f.conversion).toBe(conv);
    }
    // Synthetic: -I1 wins over a later document of the same job.
    expect(onePerJob([{ job_filing_number: 'M1-P1', filing_date: '2026-01-02' }, { job_filing_number: 'M1-I1', filing_date: '2026-01-05' }])[0].job_filing_number).toBe('M1-I1');
  });

  it('reads BIS occupancy codes', () => {
    expect(isResidentialOccupancy('RES')).toBe(true);
    expect(isResidentialOccupancy('R-2')).toBe(true);
    expect(isResidentialOccupancy('J-1')).toBe(false);
    expect(isResidentialOccupancy('COM')).toBe(false);
    const rows = fx<Row[]>('bis.json');
    const byBbl = new Map(rows.map((r) => [r.bbl!, { bbl: r.bbl!, assetClass: 'office' } as Building]));
    const out = normalizeBis(rows, byBbl, '2025-01-01');
    expect(out.every((f) => f.system === 'bis' && f.jobType === 'A1')).toBe(true);
  });
});

describe('liens, facades, violations, storefronts, charges, sales', () => {
  it('liens: snapshot lots only, water-only flag', () => {
    const rows = fx<Row[]>('liens.json');
    const first = rows[0];
    const bbl = `1${first.block!.padStart(5, '0')}${first.lot!.padStart(4, '0')}`;
    const out = normalizeLiens(rows, new Set([bbl]));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ bbl, month: '2025-06-01' });
    expect(typeof out[0].waterOnly).toBe('boolean');
  });

  it('facades: latest filing per building', () => {
    const rows = fx<Row[]>('facades.json');
    const bbls = new Set(rows.map((r) => `1${r.block!.padStart(5, '0')}${r.lot!.padStart(4, '0')}`));
    const out = normalizeFacades(rows, bbls);
    expect(out.length).toBe(bbls.size);
    expect(out.every((f) => ['SAFE', 'SWARMP', 'UNSAFE', 'No Report Filed'].includes(f.status))).toBe(true);
  });

  it('violations: open counts, most-serious class and balance per lot (synthetic class-1 groups)', () => {
    const all = fx<EcbGroup[]>('ecb.json');
    const bbls = new Set(all.map((g) => `1${String(Number(g.block)).padStart(5, '0')}${String(Number(g.lot)).padStart(4, '0')}`));
    const out = normalizeViolations(all, [{ block: all[0].block, lot: all[0].lot, n: '1' }], 1, bbls);
    expect(out.length).toBe(bbls.size);
    expect(out.find((v) => v.openClass1 === 1)).toBeTruthy();
    expect(out.every((v) => v.open > 0 && v.balanceDue >= 0)).toBe(true);
  });

  it('storefronts: latest filing per building, vacancy and activities', () => {
    const rows = fx<Row[]>('storefronts.json');
    const out = normalizeStorefronts(rows, 2025, new Set(['1000050010']), '2026-12-08');
    expect(out).toHaveLength(1);
    expect(out[0].storefronts).toBeGreaterThan(0);
    expect(out[0].vacant).toBeLessThanOrEqual(out[0].storefronts);
  });

  it('charges: each lot keeps its latest extract; only the newest extract counts', () => {
    // Real grouped rows from the live query, plus one synthetic older extract for the same lot.
    const groups: ChargeGroup[] = [...fx<ChargeGroup[]>('charges.json'), { parid: '1000020001', extractdt: '2025-02-15T00:00:00.000', bal: '99999', plan: 'Y' }];
    const { rows, extract } = normalizeCharges(groups, new Set(['1000020001', '1000041002']));
    expect(extract).toBe('2026-11-15');
    expect(rows).toEqual([{ bbl: '1000020001', pastDue: 147695.53, extractDate: '2026-11-15', paymentPlan: false }]);
  });

  it('charges: the newest extract from max(extractdt) wins even when no lot qualifies in it', () => {
    const { rows, extract } = normalizeCharges(fx<ChargeGroup[]>('charges.json'), new Set(['1000041002']), '2027-02-15T00:00:00.000');
    expect(extract).toBe('2027-02-15');
    expect(rows).toEqual([]);
  });

  it('charges: exact parid IN batches, no extractdt literal (it forces a scan), threshold in having', () => {
    const q = chargesBatchQuery(['1000020001', "1000041001'"]);
    expect(q.where).toBe("parid IN ('1000020001','1000041001''') AND due_date < extractdt AND sum_bal > 0");
    expect(q.group).toBe('parid, extractdt');
    expect(q.having).toBe('sum(sum_bal) >= 50000');
    expect(q.limit).toBe(200);
    const url = decodeURIComponent(socrataUrl('https://x.test', 'scjx-j6np', q));
    expect(url).not.toMatch(/starts_with|extractdt\s*(=|>|<)\s*'/);
    // A full batch of 10-digit lots stays at the URL length that worked live (800 lots); 1,000 was refused.
    const full = chargesBatchQuery(Array.from({ length: CHARGES_BATCH }, (_, i) => String(1000000000 + i)));
    expect(CHARGES_BATCH).toBeLessThanOrEqual(800);
    expect(socrataUrl('https://data.cityofnewyork.us', 'scjx-j6np', full).length).toBeLessThan(16_000);
    const batches = lotBatches(['3', '1', '2', '1', '5', '4'], 2);
    expect(batches).toEqual([['1', '2'], ['3', '4'], ['5']]);
  });

  it('charges: batches run one at a time and merge; a timed-out batch is split; deadline and failures keep progress', async () => {
    const real = fx<ChargeGroup[]>('charges.json');
    const lots = ['1000020001', '1000041001', '1000041002', '1000050001'];
    const calls: number[] = [];
    let inFlight = 0;
    let maxInFlight = 0;
    const run = async (b: string[]) => {
      calls.push(b.length);
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 1));
      inFlight--;
      if (b.length > 2) throw Object.assign(new Error('The operation was aborted'), { name: 'AbortError' });
      return real.filter((g) => b.includes(g.parid));
    };
    const later = Date.now() + 60_000;
    const groups = await fetchChargeBatches(lotBatches(lots, 4), run, { stopAt: later, minBatch: 1 });
    expect(calls).toEqual([4, 2, 2]);
    expect(maxInFlight).toBe(1);
    expect(groups.map((g) => g.parid).sort()).toEqual(['1000020001', '1000041001', '1000041002']);
    const { rows } = normalizeCharges(groups, new Set(lots), '2026-11-15T00:00:00.000');
    expect(rows.map((r) => r.bbl)).toEqual(['1000020001']);

    // At the minimum batch size a timeout is an error (with progress), not an endless split.
    const twoBatches = [lots.slice(0, 2), lots.slice(0, 4)];
    const failed = await fetchChargeBatches(twoBatches, run, { stopAt: later, minBatch: 4 }).catch((e: unknown) => e);
    expect(failed).toBeInstanceOf(ChargesIncomplete);
    expect((failed as ChargesIncomplete).done).toBe(1);
    expect((failed as ChargesIncomplete).groups.map((g) => g.parid)).toEqual(['1000020001', '1000041001']);
    const late = await fetchChargeBatches(twoBatches, run, { stopAt: Date.now() - 1 }).catch((e: unknown) => e);
    expect((late as ChargesIncomplete).done).toBe(0);
    expect((late as Error).message).toMatch(/Paused/);

    // The next run continues after the finished batches.
    calls.length = 0;
    const resumed = await fetchChargeBatches(lotBatches(lots, 2), run, { stopAt: later, resume: { done: 1, groups: [real[0]] } });
    expect(calls).toEqual([2]);
    expect(resumed.map((g) => g.parid).sort()).toEqual(['1000020001', '1000041002']);
  });

  it('charges: resume progress only for the same data version and extract', () => {
    const progress = { version: 'v1|snap', extract: '2026-11-15T00:00:00.000', done: 3, groups: [] };
    expect(resumeFrom({ progress }, 'v1|snap', '2026-11-15T00:00:00.000')).toEqual(progress);
    expect(resumeFrom({ progress }, 'v2|snap', '2026-11-15T00:00:00.000')).toBeNull();
    expect(resumeFrom({ progress }, 'v1|snap', '2027-02-15T00:00:00.000')).toBeNull();
    expect(resumeFrom({ timedOutVersion: 'v1|snap' }, 'v1|snap', '2026-11-15T00:00:00.000')).toBeNull();
    expect(resumeFrom(null, 'v1|snap', '2026-11-15T00:00:00.000')).toBeNull();
  });

  it('sales: snapshot lots, $1M+, ACRIS match by lot, date and amount', () => {
    const rows = fx<Row[]>('sales.json');
    const bbls = new Set(rows.map((r) => r.bbl!));
    const first = rows[0];
    const deed = {
      id: 'TESTDOC1', bbl: first.bbl!, docType: 'DEED', docLabel: 'Deed', docClass: 'deed', documentDate: first.sale_date!.slice(0, 10),
      recordedOn: null, amount: Number(first.sale_price), party1: [], party2: [], roles: ['Grantor', 'Grantee'], goodThrough: null,
    } satisfies RecordedDocument;
    const out = normalizeSales(rows, bbls, [deed]);
    expect(out.length).toBe(rows.length);
    expect(out.find((s) => s.bbl === first.bbl && s.date === first.sale_date!.slice(0, 10))!.acrisMatch).toBe('TESTDOC1');
    expect(matchAcris({ bbl: first.bbl!, price: Number(first.sale_price) * 2, date: first.sale_date!.slice(0, 10) }, new Map([[first.bbl!, [deed]]]))).toBeNull();
  });
});

describe('rates', () => {
  it('parses SOFR and the Treasury par yield curve with dates', () => {
    const sofr = parseSofr(fx('sofr.json'));
    expect(sofr?.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(sofr!.rate).toBeGreaterThan(0);
    const t = parseTreasuryCsv(readFileSync('tests/fixtures/records/treasury.csv', 'utf8'));
    expect(t.t5?.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(t.t10!.rate).toBeGreaterThan(0);
    expect(t.t10!.date >= t.t5!.date).toBe(true);
  });
});
