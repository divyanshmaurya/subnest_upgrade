// SEC ABS-EE CMBS adapter on a synthetic Exhibit 102 file built from the EDGAR ABS XML
// Technical Specification's element names (no real trust, loan or tenant).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildAddressIndex } from '../shared/addressMatch.js';
import { normalizePluto } from '../shared/records/pluto.js';
import {
  enqueue,
  isCmbsXml,
  isNycProperty,
  looksLikeCmbsTrust,
  parseAtom,
  parseCmbsExhibit,
  parseFormIndex,
  pickExhibit102,
  secAdapter,
  toFraction,
  type SecCursor,
} from '../shared/records/sec.js';

const xml = readFileSync('tests/fixtures/records/sec_ex102_synthetic.xml', 'utf8');
const buildings = normalizePluto(JSON.parse(readFileSync('tests/fixtures/records/pluto.json', 'utf8')), 'Manhattan');
const index = buildAddressIndex(buildings.map((b) => ({ bbl: b.bbl, address: b.address })));
const filing = { cik: '9999999', company: 'Example Commercial Mortgage Trust 2099-X1', accession: '0009999999-99-000001', url: 'https://www.sec.gov/Archives/edgar/data/9999999/000999999999000001/ex102.xml' };

describe('Exhibit 102 parsing', () => {
  const parsed = parseCmbsExhibit(xml, filing, index);

  it('confirms CMBS by namespace and skips other asset classes', () => {
    expect(isCmbsXml(xml)).toBe(true);
    expect(isCmbsXml(xml.replace('/cmbs/assetdata', '/autoloan/assetdata'))).toBe(false);
    expect(parseCmbsExhibit(xml.replace('/cmbs/assetdata', '/autoloan/assetdata'), filing, index).loans).toEqual([]);
  });

  it('keeps New York City loans only, with spec fields mapped', () => {
    expect(parsed.loans.map((l) => l.assetNumber)).toEqual(['1', '2']);
    const l = parsed.loans[0];
    expect(l).toMatchObject({
      id: '9999999-1',
      cik: '9999999',
      balance: 95_100_000,
      originalAmount: 100_000_000,
      rate: 0.0425,
      maturity: '2105-02-01',
      paymentStatus: '3',
      paymentStatusLabel: '90+ days delinquent',
      servicer: 'Test Servicer',
      specialServicingDate: '2099-08-15',
      periodEnd: '2099-10-31',
    });
    const p = l.properties[0];
    expect(p).toMatchObject({
      name: 'Test Office Building',
      typeCode: 'OF',
      rentableSf: 60000,
      occupancy: 0.62,
      noi: 5_400_000,
      dscr: 0.94,
      valuation: 120_000_000,
      valuationDate: '2099-06-30',
      financialsDate: '2099-06-30',
    });
    expect(p.tenants).toEqual([
      { name: 'Tenant A', sf: 12000, leaseEnd: '2101-12-31' },
      { name: 'Tenant B', sf: 8000, leaseEnd: '2100-06-30' },
    ]);
  });

  it('matches Manhattan properties to buildings by address; unmatched ones are reported', () => {
    expect(parsed.loans[0].properties[0].bbl).toBe('1008350056');
    expect(parsed.loans[1].properties[0].bbl).toBeNull();
    expect(parsed.unmatched).toEqual([{ id: '9999999-2', address: '100 Example Avenue, Brooklyn, 11201' }]);
  });

  it('normalizes percent fields to fractions', () => {
    expect(parsed.loans[1].properties[0].occupancy).toBe(0.975);
    expect(toFraction('0.62')).toBe(0.62);
    expect(toFraction('88.5')).toBe(0.885);
  });
});

describe('indexes, feed and queue (synthetic lines)', () => {
  const idx = [
    'Form Type   Company Name                                                  CIK         Date Filed  File Name',
    '---------------------------------------------------------------------------------------------------------',
    'ABS-EE           Example Commercial Mortgage Trust 2099-X1                  9999999     2099-11-14  edgar/data/9999999/0009999999-99-000001.txt',
    'ABS-EE           Example Commercial Mortgage Trust 2099-X1                  9999999     2099-10-14  edgar/data/9999999/0009999999-99-000000.txt',
    'ABS-EE           Example Auto Receivables Trust 2099-A                      8888888     2099-11-14  edgar/data/8888888/0008888888-99-000001.txt',
    '10-D             Example Commercial Mortgage Trust 2099-X1                  9999999     2099-11-14  edgar/data/9999999/0009999999-99-000002.txt',
  ].join('\n');

  it('parses form.idx and keeps the latest CMBS-looking ABS-EE per trust', () => {
    const rows = parseFormIndex(idx);
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatchObject({ form: 'ABS-EE', cik: '9999999', date: '2099-11-14', accession: '0009999999-99-000001' });
    const cursor: SecCursor = { phase: 'initial', queue: [], done: {}, lastIndexDay: null };
    enqueue(cursor, rows, 500);
    expect(cursor.queue.map((f) => f.accession)).toEqual(['0009999999-99-000001']);
    cursor.done['9999999'] = '2099-11-14|0009999999-99-000001';
    cursor.queue = [];
    enqueue(cursor, rows);
    expect(cursor.queue).toEqual([]);
  });

  it('reads a full quarterly index (hundreds of thousands of rows) without overflowing the stack', async () => {
    const big = Array.from({ length: 300_000 }, (_, i) => `10-D             Example Company ${i}  ${1_000_000 + i}     2099-11-14  edgar/data/1/0009999999-99-000002.txt`).join('\n');
    const raw = await secAdapter.fetch(
      { sec: { getText: async () => big, getJson: async () => ({}) }, cursor: null, now: () => new Date('2099-11-20T12:00:00Z'), deadline: Date.now() + 600_000, buildings: async () => [], log: () => {} } as never,
      {} as never,
    );
    expect(raw.cursor.phase).toBe('daily');
  });

  it('recognizes trust names and NYC properties', () => {
    expect(looksLikeCmbsTrust('Example Commercial Mortgage Trust 2099-X1')).toBe(true);
    expect(looksLikeCmbsTrust('Example Auto Receivables Trust 2099-A')).toBe(false);
    expect(isNycProperty({ state: 'NY', city: 'New York', zip: '10001' })).toBe(true);
    expect(isNycProperty({ state: 'NY', city: 'Albany', zip: '12207' })).toBe(false);
    expect(isNycProperty({ state: 'NJ', city: 'Newark', zip: '07102' })).toBe(false);
  });

  it('parses the latest-filings Atom feed and picks the Exhibit 102 file', () => {
    const atom = `<feed><entry><title>ABS-EE - Example Commercial Mortgage Trust 2099-X1 (0009999999) (Filer)</title>
      <link rel="alternate" type="text/html" href="https://www.sec.gov/Archives/edgar/data/9999999/000999999999000003/0009999999-99-000003-index.htm"/>
      <updated>2099-12-01T16:05:00-05:00</updated></entry>
      <entry><title>10-D - Something Else (0001111111) (Filer)</title><link href="https://www.sec.gov/Archives/edgar/data/1111111/000111111199000001/x-index.htm"/></entry></feed>`;
    expect(parseAtom(atom)).toEqual([{ cik: '9999999', company: 'Example Commercial Mortgage Trust 2099-X1', date: '2099-12-01', accession: '0009999999-99-000003' }]);
    expect(pickExhibit102({ directory: { item: [{ name: 'primary_doc.xml' }, { name: 'exh_102.xml' }, { name: 'exh_103.htm' }] } })).toBe('exh_102.xml');
    expect(pickExhibit102({ directory: { item: [{ name: 'abs-ee_ex102.xml' }] } })).toBe('abs-ee_ex102.xml');
  });
});

describe('SEC_USER_AGENT', () => {
  it('skips the source when it is missing', async () => {
    const check = await secAdapter.check({ sec: null, now: () => new Date('2099-01-01') } as never);
    expect(check.skip).toEqual({ state: 'skipped', note: 'SEC_USER_AGENT not set; loads on AWS' });
  });
});

describe('SEC first run', () => {
  it('says why when EDGAR refuses both quarterly indexes, instead of coming back empty', async () => {
    const { secAdapter } = await import('../shared/records/sec');
    const ctx = {
      sec: { getText: async () => { throw new Error('HTTP 403: Undeclared Automated Tool'); }, getJson: async () => ({}) },
      cursor: null,
      now: () => new Date('2026-12-08T09:00:00Z'),
      deadline: Date.now() + 600_000,
      buildings: async () => [],
      log: () => {},
    } as never;
    await expect(secAdapter.fetch(ctx, {} as never)).rejects.toThrow(/EDGAR quarterly index not readable \(2026 Q3: HTTP 403.*2026 Q4: HTTP 403/);
  });
});
