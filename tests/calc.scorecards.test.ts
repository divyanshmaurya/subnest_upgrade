import { describe, expect, it } from 'vitest';
import { buildAddressIndex } from '../shared/addressMatch';
import { DEFAULT_APPRAISAL, appraisalContext, type Appraisal } from '../shared/appraisal';
import { isEntityName, isLenderName, KNOWN_LENDERS } from '../shared/entityName';
import { normalizeSetup, parseSetups, splitLine } from '../shared/firmSetups';
import { ownerOf, resolveOwners, type OwnerLink } from '../shared/ownerGroups';
import { recentSellers } from '../shared/recentSellers';
import { addressFingerprint, buildDocuments, type ControlCode } from '../shared/records/acris';
import type { Building, BuildingReport, RecordedDocument, SecLoan, SecLoanProperty } from '../shared/records/types';
import {
  alertsFor,
  backtestAgainstSales,
  basisOf,
  buildingFinance,
  callList,
  debtOf,
  equityInvestedOf,
  financeContext,
  lenderParent,
  lenderScorecards,
  ownerScorecard,
  trackRecord,
  type BuildingFinance,
  type DebtFact,
  type FinanceContext,
} from '../shared/scorecards';
import { ownershipHistory } from '../shared/transactionHistory';

const NOW = '2026-12-14';
const B = (bbl: string, over: Partial<Building> = {}): Building =>
  ({ bbl, address: `${Number(bbl.slice(-3))} TEST STREET`, lat: 40.75, lng: -73.98, assetClass: 'office', grossSf: 100_000, assessedTotal: 20_000_000, owner: null, yearBuilt: 1990, lotArea: 10_000, builtFar: 10, commFar: 10, ...over }) as Building;
let n = 0;
const doc = (bbl: string, docClass: RecordedDocument['docClass'], date: string, amount: number | null, over: Partial<RecordedDocument> = {}): RecordedDocument => ({
  id: over.id ?? `DOC${++n}`,
  bbl,
  docType: docClass === 'deed' ? 'DEED' : docClass === 'mortgage' ? 'MTGE' : 'SAT',
  docLabel: docClass,
  docClass,
  documentDate: date,
  recordedOn: date,
  amount,
  party1: docClass === 'deed' ? ['OLD OWNER EXAMPLE LLC'] : ['BUYER EXAMPLE LLC'],
  party2: docClass === 'deed' ? ['BUYER EXAMPLE LLC'] : ['EXAMPLE BANK, N.A.'],
  roles: ['Party 1', 'Party 2'],
  goodThrough: null,
  ...over,
});
const prop = (bbl: string, over: Partial<SecLoanProperty> = {}): SecLoanProperty => ({ name: 'Example', address: '', city: '', zip: '', typeCode: 'OF', bbl, rentableSf: null, occupancy: null, noi: null, dscr: null, valuation: null, valuationDate: null, financialsDate: null, tenants: [], ...over }) as SecLoanProperty;
const loan = (id: string, properties: SecLoanProperty[], over: Partial<SecLoan> = {}): SecLoan => ({ id, trust: 'EXAMPLE TRUST 2020-C1', assetNumber: id, filingUrl: '', balance: 40_000_000, originalAmount: 40_000_000, rate: 0.05, maturity: '2030-01-01', paymentStatus: null, servicer: null, specialServicingDate: null, periodEnd: '2026-11-01', properties, ...over }) as SecLoan;
const group = <T,>(rows: T[], k: (r: T) => string) => {
  const m = new Map<string, T[]>();
  for (const r of rows) m.set(k(r), [...(m.get(k(r)) ?? []), r]);
  return m;
};

function ctxOf(buildings: Building[], documents: RecordedDocument[], loans: SecLoan[] = [], reports: BuildingReport[] = []): FinanceContext {
  const byBbl = new Map(buildings.map((b) => [b.bbl, b]));
  const loansByBbl = new Map<string, SecLoan[]>();
  for (const l of loans) for (const p of l.properties) if (p.bbl) loansByBbl.set(p.bbl, [...(loansByBbl.get(p.bbl) ?? []), l]);
  return financeContext({ byBbl, documents, docsByBbl: group(documents, (d) => d.bbl), loansByBbl, reportsByBbl: group(reports, (r) => r.bbl), appraisal: appraisalContext({ buildings, byBbl, documents, sales: [], loans, now: NOW }) });
}
const appraisalOf = (value: number | null, low = value, high = value) => ({ value, low, high }) as Appraisal;

describe('debt, basis and equity', () => {
  const a = B('1000000001');
  const b = B('1000000002', { grossSf: 300_000 });

  it('prefers the SEC balance; adds notes in different trusts, counts one loan once within a trust', () => {
    const loans = [
      loan('L1', [prop(a.bbl)], { balance: 30_000_000, trust: 'TRUST A' }),
      loan('L2', [prop(a.bbl)], { balance: 20_000_000, trust: 'TRUST B' }),
      loan('L2b', [prop(a.bbl)], { balance: 25_000_000, trust: 'TRUST B' }),
    ];
    const d = debtOf(a.bbl, ctxOf([a], [doc(a.bbl, 'mortgage', '2020-01-01', 99_000_000)], loans))!;
    expect(d.source).toBe('sec');
    expect(d.amount).toBe(55_000_000);
  });

  it('splits an SEC loan on several properties by their reported values', () => {
    const l = loan('L', [prop(a.bbl, { valuation: 100 }), prop(b.bbl, { valuation: 300 })], { balance: 80_000_000 });
    expect(debtOf(a.bbl, ctxOf([a, b], [], [l]))!).toMatchObject({ amount: 20_000_000, shared: true });
  });

  it('else adds the latest same-day mortgages, a consolidation replacing the rest, split by SF across lots', () => {
    const docs = [
      doc(a.bbl, 'mortgage', '2019-01-01', 10_000_000),
      doc(a.bbl, 'mortgage', '2024-03-01', 30_000_000, { id: 'M1' }),
      doc(a.bbl, 'mortgage', '2024-03-01', 20_000_000, { id: 'M2' }),
    ];
    expect(debtOf(a.bbl, ctxOf([a], docs))!).toMatchObject({ amount: 50_000_000, source: 'recorded', lenders: ['EXAMPLE BANK, N.A.'] });
    const cons = [...docs, doc(a.bbl, 'mortgage', '2024-03-01', 45_000_000, { id: 'M3', docType: 'M&CON', docLabel: 'Mortgage and consolidation' })];
    expect(debtOf(a.bbl, ctxOf([a], cons))!.amount).toBe(45_000_000);
    const multi = [doc(a.bbl, 'mortgage', '2024-03-01', 40_000_000, { id: 'X' }), doc(b.bbl, 'mortgage', '2024-03-01', 40_000_000, { id: 'X' })];
    expect(debtOf(a.bbl, ctxOf([a, b], multi))!).toMatchObject({ amount: 10_000_000, shared: true });
  });

  it("does not count the previous owner's mortgage after a sale", () => {
    const docs = [doc(a.bbl, 'mortgage', '2018-01-01', 30_000_000), doc(a.bbl, 'deed', '2024-01-01', 60_000_000)];
    expect(debtOf(a.bbl, ctxOf([a], docs))).toBeNull();
  });

  it('basis is the latest deed; equity invested is the price less the purchase mortgages', () => {
    const docs = [doc(a.bbl, 'deed', '2015-01-01', 40_000_000), doc(a.bbl, 'deed', '2024-01-10', 60_000_000), doc(a.bbl, 'mortgage', '2024-01-12', 36_000_000), doc(a.bbl, 'mortgage', '2025-06-01', 5_000_000)];
    const ctx = ctxOf([a], docs);
    const basis = basisOf(a.bbl, ctx)!;
    expect(basis).toMatchObject({ amount: 60_000_000, date: '2024-01-10' });
    expect(equityInvestedOf(a.bbl, basis, ctx)!.amount).toBe(24_000_000);
    expect(equityInvestedOf(a.bbl, basisOf(a.bbl, ctxOf([a], docs.slice(0, 2)))!, ctxOf([a], docs.slice(0, 2)))!.amount).toBeNull();
  });
});

describe('alerts and the call list', () => {
  const debt = (amount: number): DebtFact => ({ amount, source: 'recorded', asOf: null, lenders: [], refs: [], shared: false, maturity: null, label: '' });
  const basis = (amount: number) => ({ amount, date: '2023-01-01', ref: 'D', buyers: [], sellers: [], shared: false });

  it('flags vacancy at 75% occupancy or less, below basis, and below debt counting double', () => {
    const al = alertsFor({ appraisal: appraisalOf(50, 40, 70), debt: debt(60), basis: basis(80), vacancy: { pct: 25, year: 2025 } }, NOW);
    expect(al.map((x) => [x.key, x.severity, x.clear])).toEqual([
      ['highVacancy', 1, true],
      ['belowBasis', 1, true],
      ['belowDebt', 2, false],
    ]);
    expect(alertsFor({ appraisal: appraisalOf(null), debt: debt(60), basis: basis(80), vacancy: { pct: 24, year: 2025 } }, NOW)).toEqual([]);
  });

  it('raises no appraisal alert for a building sold in the last 12 months (its price is better evidence)', () => {
    const recent = { ...basis(80), date: '2026-03-01' };
    expect(alertsFor({ appraisal: appraisalOf(10, 5, 15), debt: debt(60), basis: recent, vacancy: { pct: 40, year: 2025 } }, NOW).map((x) => x.key)).toEqual(['highVacancy']);
  });

  it('ranks by severity, then whether the whole range is below, then the shortfall', () => {
    const row = (bbl: string, value: number, high: number, d: number) => {
      const f = { bbl, building: B(bbl), appraisal: appraisalOf(value, value, high), debt: debt(d), basis: null, vacancy: null } as unknown as BuildingFinance;
      f.alerts = alertsFor(f, NOW);
      f.severity = f.alerts.reduce((s, x) => s + x.severity, 0);
      return f;
    };
    const list = callList([row('1000000001', 90, 120, 100), row('1000000002', 50, 60, 100), row('1000000003', 80, 90, 100), row('1000000004', 200, 220, 100)]);
    expect(list.map((f) => f.bbl)).toEqual(['1000000002', '1000000003', '1000000001']);
  });

  it('runs end to end on one building', () => {
    const a = B('1000000001');
    const f = buildingFinance(a, ctxOf([a], [doc(a.bbl, 'deed', '2024-01-01', 90_000_000)], [], [{ bbl: a.bbl, year: 2025, occupancy: 70 } as BuildingReport]));
    expect(f.vacancy).toEqual({ pct: 30, year: 2025 });
    expect(f.recentSale).toBe(false);
    expect(f.alerts.map((x) => x.key)).toContain('highVacancy');
    expect(f.appraisal.replacement.value).not.toBeNull();
  });
});

describe('owner resolution', () => {
  const bs = [
    B('1000000001', { owner: 'ALPHA EXAMPLE OWNER LLC' }),
    B('1000000002', { owner: 'ALPHA EXAMPLE OWNER L.L.C.' }),
    B('1000000003', { owner: 'BETA EXAMPLE PROPERTIES LLC' }),
    B('1000000004', { owner: 'GAMMA EXAMPLE HOLDINGS INC' }),
    B('1000000005', { owner: 'JANE EXAMPLE' }),
  ];
  const docsByBbl = new Map<string, RecordedDocument[]>();

  it('uses the latest deed grantee, else the owner of record, and never a person', () => {
    expect(ownerOf(bs[0], [])).toMatchObject({ names: ['ALPHA EXAMPLE OWNER LLC'], via: 'owner of record' });
    const d = [doc(bs[0].bbl, 'deed', '2020-01-01', 1, { party2: ['OLD EXAMPLE LLC'] }), doc(bs[0].bbl, 'deed', '2024-01-01', 1, { party2: ['NEW EXAMPLE LLC'] })];
    expect(ownerOf(bs[0], d)).toMatchObject({ display: ['NEW EXAMPLE LLC'], via: 'deed grantee' });
    expect(ownerOf(bs[4], [])).toBeNull();
    expect(ownerOf(bs[0], [doc(bs[0].bbl, 'deed', '2024-01-01', 1, { party2: ['JOHN EXAMPLE'] })])).toBeNull();
    expect(isEntityName('JOHN EXAMPLE')).toBe(false);
  });

  it('treats a person acting as trustee or executor, and a personal trust, as a person', () => {
    for (const person of [
      'JANE EXAMPLE, AS CO-TRUSTEE',
      'JANE EXAMPLE AS TRUSTEE',
      'JOHN EXAMPLE CO-EXECUTOR',
      'JANE EXAMPLE, AS SUCCESSOR TRUSTEE OF THE EXAMPLE FAMILY TRUST',
      'JOHN EXAMPLE AS TRUSTEE OF EXAMPLE OWNER LLC',
      'JANE EXAMPLE, INDIVIDUALLY AND AS EXECUTRIX',
      'THE JANE EXAMPLE REVOCABLE TRUST',
      'THE EXAMPLE FAMILY TRUST',
      'JANE EXAMPLE TRUST DATED 1/2/2003',
      'MARY-CO EXAMPLE',
      'THE JANE Q. EXAMPLE RESTATED TRUST AGREEMENT',
      'THE JANE Q. EXAMPLE TRUST',
      'EXAMPLE TRUST U/W/O JOHN EXAMPLE',
      'EXAMPLE MARITAL TRUST',
      'EXAMPLE GRANTOR RETAINED ANNUITY TRUST, DATED DECEMBER 1, 2010',
      'THE 1998 JANE EXAMPLE ANNUITY TRUST',
      'THE JANE EXAMPLE IRREVOCABLE 2021 TRUST',
      'THE JANE EXAMPLE & JOHN EXAMPLE IRR GRAT TRUST',
    ]) expect(isEntityName(person), person).toBe(false);
    for (const company of [
      'EXAMPLE BANK, N.A., AS TRUSTEE',
      'EXAMPLE TRUST COMPANY, AS TRUSTEE FOR THE HOLDERS',
      'TRUSTEES OF EXAMPLE UNIVERSITY',
      'THE TRUSTEES OF EXAMPLE UNIVERSITY IN THE CITY OF NEW YORK',
      'EXAMPLE NOMINEE CORP',
      'EXAMPLE FAMILY TRUST LLC',
      'EXAMPLE REALTY CO',
      'EXAMPLE & CO.',
      'EXAMPLE HOUSING CO-OP',
      'THE EXAMPLE TRUST',
      'U.S. EXAMPLE BANK TRUST, N.A., AS TRUSTEE',
      'EXAMPLE REALTY TRUST AGREEMENT LLC',
      'EXAMPLE INVESTMENT TRUST',
      '202 EXAMPLE STREET TRUST',
    ]) expect(isEntityName(company), company).toBe(true);
  });

  it('groups the same name, companies sharing an address, and user merges; never a person', () => {
    const addr = [doc('1000000003', 'mortgage', '2024-01-01', 1, { partyAddr: { 'BETA EXAMPLE PROPERTIES LLC': 'fp1' } }), doc('1000000004', 'mortgage', '2024-01-01', 1, { partyAddr: { 'GAMMA EXAMPLE HOLDINGS INC': 'fp1' } })];
    const r = resolveOwners(bs, docsByBbl, addr);
    expect(r.addressData).toBe(true);
    expect(r.groups).toHaveLength(2);
    const alpha = r.groups.find((g) => g.bbls.includes('1000000001'))!;
    expect(alpha.bbls).toEqual(['1000000001', '1000000002']);
    const beta = r.groups.find((g) => g.bbls.includes('1000000003'))!;
    expect(beta.bbls).toEqual(['1000000003', '1000000004']);
    expect(beta.basis).toContain('shared mailing address');
    expect(r.byBbl.has('1000000005')).toBe(false);
    const link: OwnerLink = { id: 'l1', kind: 'merge', a: 'ALPHA EXAMPLE OWNER LLC', b: 'BETA EXAMPLE PROPERTIES LLC', note: '', by: 'analyst', at: NOW };
    const sep: OwnerLink = { id: 'l2', kind: 'separate', a: 'GAMMA EXAMPLE HOLDINGS INC', b: null, note: '', by: 'analyst', at: NOW };
    const r2 = resolveOwners(bs, docsByBbl, addr, [link, sep]);
    expect(r2.groups.map((g) => g.bbls.length).sort()).toEqual([1, 3]);
    expect(r2.groups.find((g) => g.bbls.length === 3)!.basis).toContain('linked by a user');
  });

  it('ignores an address shared by more than 12 companies (a registered agent)', () => {
    const many = Array.from({ length: 13 }, (_, i) => B(`10000001${String(i).padStart(2, '0')}`, { owner: `EXAMPLE ${String.fromCharCode(65 + i)} LLC` }));
    const docs = many.map((b) => doc(b.bbl, 'mortgage', '2024-01-01', 1, { partyAddr: { [b.owner!]: 'agent' } }));
    const r = resolveOwners(many, new Map(), docs);
    expect(r.groups).toHaveLength(13);
    expect(r.agentAddresses).toBe(1);
  });
});

describe('ACRIS address fingerprints', () => {
  it('normalizes the address, keeps it one-way, and is null without a street', () => {
    const a = addressFingerprint({ address_1: '100 Example Ave., Suite 5', city: 'New York', state: 'NY', zip: '10001-1234' });
    expect(a).toBe(addressFingerprint({ address_1: '100 EXAMPLE AVE  SUITE 5', city: 'NEW YORK', state: 'ny', zip: '10001' }));
    expect(a).not.toMatch(/EXAMPLE/i);
    expect(addressFingerprint({ city: 'New York' })).toBeNull();
  });

  it('stores a fingerprint for company parties only, never an address', () => {
    const codes: ControlCode[] = [{ doc__type: 'DEED', doc__type_description: 'DEED', class_code_description: 'DEEDS AND OTHER CONVEYANCES', party1_type: 'GRANTOR/SELLER', party2_type: 'GRANTEE/BUYER' }] as unknown as ControlCode[];
    const docs = buildDocuments(
      {
        codes,
        master: [{ document_id: 'T1', doc_type: 'DEED', document_amt: '20000000', document_date: '2026-01-01T00:00:00.000', recorded_datetime: '2026-01-05T00:00:00.000', good_through_date: '2026-11-30T00:00:00.000' }],
        legals: [{ document_id: 'T1', borough: '1', block: '1', lot: '1' }],
        parties: [
          { document_id: 'T1', party_type: '1', name: 'SELLER EXAMPLE LLC', address_1: '1 EXAMPLE PLAZA', city: 'NEW YORK', state: 'NY', zip: '10001' },
          { document_id: 'T1', party_type: '2', name: 'PAT EXAMPLE', address_1: '2 EXAMPLE PLACE', city: 'NEW YORK', state: 'NY', zip: '10002' },
        ],
      },
      new Set(['1000010001']),
      1,
    );
    expect(docs).toHaveLength(1);
    expect(Object.keys(docs[0].partyAddr ?? {})).toEqual(['SELLER EXAMPLE LLC']);
    expect(JSON.stringify(docs[0])).not.toMatch(/PLAZA|PLACE|10002/);
  });
});

describe('owner and bank scorecards', () => {
  const a = B('1000000001', { owner: 'ALPHA EXAMPLE OWNER LLC' });
  const b = B('1000000002', { owner: 'ALPHA EXAMPLE OWNER LLC', grossSf: 50_000 });
  const docs = [
    doc(a.bbl, 'deed', '2016-01-01', 30_000_000, { party2: ['ALPHA EXAMPLE OWNER LLC'], party1: ['SELLER EXAMPLE LLC'] }),
    doc(a.bbl, 'mortgage', '2016-01-02', 20_000_000, { party1: ['ALPHA EXAMPLE OWNER LLC'], party2: ['EXAMPLE BANK, NATIONAL ASSOCIATION, AS ADMINISTRATIVE AGENT'] }),
    doc(b.bbl, 'deed', '2018-01-01', 10_000_000, { party1: ['ALPHA EXAMPLE OWNER LLC'], party2: ['BUYER EXAMPLE LLC'] }),
    doc(b.bbl, 'deed', '2012-01-01', 6_000_000, { party2: ['ALPHA EXAMPLE OWNER LLC'] }),
  ];
  const ctx = ctxOf([a, b], docs);
  const rows = [a, b].map((x) => buildingFinance(x, ctx));
  const fin = new Map(rows.map((r) => [r.bbl, r]));

  it('rolls lender names up to a parent', () => {
    expect(lenderParent('EXAMPLE BANK, NATIONAL ASSOCIATION, AS ADMINISTRATIVE AGENT')).toBe('EXAMPLE BANK');
    expect(lenderParent('EXAMPLE BANK, N.A.')).toBe('EXAMPLE BANK');
    expect(lenderParent('THE EXAMPLE BANK OF NEW YORK, ISAOA/ATIMA')).toBe('EXAMPLE BANK OF NEW YORK');
  });

  it('totals the owner and keeps a track record of buys and sales with years held', () => {
    const owners = resolveOwners([a], new Map([[a.bbl, docs.filter((d) => d.bbl === a.bbl)]]), docs);
    const s = ownerScorecard(owners.groups[0], (x) => fin.get(x) ?? null, docs);
    expect(s.buildings).toBe(1);
    expect(s.debt).toEqual({ total: 20_000_000, known: 1 });
    expect(s.basis.total).toBe(30_000_000);
    expect(s.equityInvested.total).toBe(10_000_000);
    const t = trackRecord({ companies: [{ name: 'ALPHA EXAMPLE OWNER LLC', display: '', bbls: [] }] }, docs);
    expect(t.map((r) => [r.role, r.date])).toEqual([
      ['sold', '2018-01-01'],
      ['bought', '2016-01-01'],
      ['bought', '2012-01-01'],
    ]);
    expect(t[0]).toMatchObject({ heldYears: 6, gain: 4_000_000 });
  });

  it("puts each building's recorded debt under its lender's parent, with alerts", () => {
    const cards = lenderScorecards(docs, rows);
    expect(cards[0]).toMatchObject({ key: 'EXAMPLE BANK', exposure: 20_000_000 });
    expect(cards[0].rows.map((r) => r.bbl)).toEqual([a.bbl]);
    expect(cards[0].originated).toEqual({ total: 20_000_000, known: 1 });
  });

  it('recognizes lenders recorded without a company suffix, and never a person', () => {
    for (const lender of [
      'EXAMPLEBANK, N.A.',
      'EXAMPLE PFANDBRIEFBANK AG',
      'EXAMPLE GIROZENTRALE',
      'EXAMPLE FEDERAL CREDIT UNION',
      'EXAMPLE CAPITAL',
      'EXAMPLE HOME LOAN MORTGAGE CORPORTION',
      'EXAMPLE EMPLOYEES RETIREMENT SYSTEM',
      'EXAMPLE ANNUITY AND LIFE COMANY',
      'EXAMPLE INTERNATIONAL S.A.',
      'EXAMPLE OWNER LLC',
    ]) expect(isLenderName(lender), lender).toBe(true);
    for (const person of ['PAT EXAMPLE', 'JANE FAIRBANKS', 'JANE EXAMPLE, AS TRUSTEE', 'THE JANE EXAMPLE REVOCABLE TRUST', 'JOHN EXAMPLE AS TRUSTEE OF THE EXAMPLE PENSION PLAN'])
      expect(isLenderName(person), person).toBe(false);
  });

  it('recognizes a lender recorded only by its short brand, however it is spelled out', () => {
    expect(KNOWN_LENDERS.length).toBeGreaterThan(0);
    for (const brand of KNOWN_LENDERS) {
      for (const n of [brand, brand.toLowerCase(), `${brand}.`, `${brand.replace(' ', '  ')}, AS TRUSTEE`]) expect(isLenderName(n), n).toBe(true);
      expect(isLenderName(`${brand} EXAMPLE`)).toBe(false);
    }
  });

  it('never makes a lender row for a person who lent money', () => {
    const c = B('1000000009', { owner: 'GAMMA EXAMPLE OWNER LLC' });
    const own = [doc(c.bbl, 'mortgage', '2020-01-01', 5_000_000, { party1: ['GAMMA EXAMPLE OWNER LLC'], party2: ['PAT EXAMPLE', 'JANE EXAMPLE, AS TRUSTEE'] })];
    const r = buildingFinance(c, ctxOf([c], own));
    expect(lenderScorecards(own, [r])).toEqual([]);
    const bank = [doc(c.bbl, 'mortgage', '2020-01-01', 5_000_000, { party1: ['GAMMA EXAMPLE OWNER LLC'], party2: ['EXAMPLEBANK, N.A.', 'PAT EXAMPLE'] })];
    const cards = lenderScorecards(bank, [buildingFinance(c, ctxOf([c], bank))]);
    expect(cards.map((x) => [x.key, x.names, x.exposure])).toEqual([['EXAMPLEBANK', ['EXAMPLEBANK, N.A.'], 5_000_000]]);
  });

  it('tests every method against real sales', () => {
    const bt = backtestAgainstSales(rows, '2010-01-01');
    expect(bt.map((r) => r.method)).toEqual(['comps', 'income', 'replacement', 'blend']);
    expect(bt.find((r) => r.method === 'replacement')!.n).toBe(2);
  });
});

describe('recent sellers', () => {
  it('lists company sellers in the last 180 days with the 45- and 180-day dates; people are only counted', () => {
    const a = B('1000000001');
    const docs = [
      doc(a.bbl, 'deed', '2026-11-01', 50_000_000, { party1: ['SELLER EXAMPLE LLC'] }),
      doc(a.bbl, 'deed', '2026-08-01', 10_000_000, { party1: ['PAT EXAMPLE'] }),
      doc(a.bbl, 'deed', '2026-01-01', 10_000_000, { party1: ['OLDER EXAMPLE LLC'] }),
    ];
    const r = recentSellers(docs, new Map([[a.bbl, a]]), { byCompany: new Map(), byId: new Map() }, NOW);
    expect(r.byPeople).toBe(1);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ date: '2026-11-01', identifyBy: '2026-12-16', closeBy: '2027-04-30', daysSince: 43, daysToIdentify: 2, sellers: ['SELLER EXAMPLE LLC'] });
  });
});

describe('firm setups', () => {
  const bs = [B('1000000001', { address: '100 EXAMPLE AVENUE' }), B('1000000002', { address: '200 EXAMPLE STREET' })];
  const byBbl = new Map(bs.map((b) => [b.bbl, b]));
  const index = buildAddressIndex(bs);

  it('parses pasted rows by header, matches addresses, and reports the rows it cannot use', () => {
    const text = 'Address\tYear\tRevenue\tExpenses\tOccupancy\n100 Example Ave\t2025\t$12,000,000\t5m\t92%\n999 Nowhere St\t2025\t1\t1\t\n1000000002\t2024\t3000000\t1000000\t0.8\n200 EXAMPLE STREET\tsoon\t1\t1\t';
    const r = parseSetups(text, index, byBbl);
    expect(r.rows).toEqual([
      { id: '1000000001-2025', bbl: '1000000001', address: '100 EXAMPLE AVENUE', year: 2025, revenue: 12_000_000, expenses: 5_000_000, occupancy: 92, note: '' },
      { id: '1000000002-2024', bbl: '1000000002', address: '200 EXAMPLE STREET', year: 2024, revenue: 3_000_000, expenses: 1_000_000, occupancy: 80, note: '' },
    ]);
    expect(r.errors.map((e) => e.line)).toEqual([3, 5]);
    expect(parseSetups('name,year\nx,2025', index, byBbl).errors[0].message).toMatch(/address or bbl/);
  });

  it('splits quoted CSV and reads stored rows back safely', () => {
    expect(splitLine('"100 Example Ave, Floor 2",2025,"1,000"', ',')).toEqual(['100 Example Ave, Floor 2', '2025', '1,000']);
    expect(normalizeSetup({ bbl: '1000000001', year: 2025, revenue: 1, expenses: 0 })).toMatchObject({ id: '1000000001-2025', occupancy: null });
    expect(normalizeSetup({ bbl: 'x', year: 2025, revenue: 1, expenses: 0 })).toBeNull();
  });
});

describe('ownership history', () => {
  it('turns deeds into ownership periods with prices, years held, yearly change and financing', () => {
    const bbl = '1000000001';
    const docs = [
      doc(bbl, 'deed', '2000-01-01', 10_000_000, { id: 'D1', party1: ['FIRST EXAMPLE LLC'], party2: ['SECOND EXAMPLE LLC'] }),
      doc(bbl, 'mortgage', '2001-01-01', 7_000_000),
      doc(bbl, 'deed', '2010-01-01', 20_000_000, { id: 'D2', party1: ['SECOND EXAMPLE LLC'], party2: ['THIRD EXAMPLE LLC'] }),
      doc(bbl, 'deed', '2015-01-01', 10, { id: 'D3', party1: ['THIRD EXAMPLE LLC'], party2: ['FOURTH EXAMPLE LLC'] }),
      doc(bbl, 'mortgage', '1995-01-01', 1_000_000),
    ];
    const h = ownershipHistory([...docs, docs[0]], NOW);
    expect(h.firstRecord).toBe('1995-01-01');
    expect(h.sales).toBe(2);
    expect(h.periods.map((p) => p.owners[0])).toEqual(['FOURTH EXAMPLE LLC', 'THIRD EXAMPLE LLC', 'SECOND EXAMPLE LLC', 'FIRST EXAMPLE LLC']);
    const second = h.periods[2];
    expect(second).toMatchObject({ years: 10, change: 1 });
    expect(second.annual!).toBeCloseTo(Math.pow(2, 0.1) - 1);
    expect(second.financing).toHaveLength(1);
    expect(h.periods[1].to!.price).toBeNull(); // a $10 deed has no real price
    expect(h.periods[0].to).toBeNull();
    expect(h.periods[3].from).toBeNull();
  });
});

it('keeps default assumptions sane', () => {
  expect(Object.values(DEFAULT_APPRAISAL.weights).reduce((s, w) => s + w, 0)).toBeCloseTo(1);
});
