import { describe, expect, it } from 'vitest';
import { latestDeedGrantees, normalizeOwnerName, sameOwnerBuildings } from '../shared/sameOwner';
import type { Building, RecordedDocument } from '../shared/records/types';

const B = (bbl: string, owner: string | null, grossSf = 100_000) => ({ bbl, address: `${bbl} TEST STREET`, owner, grossSf, assetClass: 'office', subtype: null }) as unknown as Building;
const D = (bbl: string, docClass: RecordedDocument['docClass'], recordedOn: string, party2: string[], amount: number | null = 1e7) =>
  ({ id: `${bbl}-${recordedOn}`, bbl, docClass, recordedOn, documentDate: null, party1: [], party2, amount, docLabel: docClass, roles: ['', ''] }) as unknown as RecordedDocument;

describe('normalizeOwnerName', () => {
  it('folds case, punctuation and entity suffixes', () => {
    expect(normalizeOwnerName('125 Park Owner, L.L.C.')).toBe('125 PARK OWNER LLC');
    expect(normalizeOwnerName('125 PARK OWNER LLC')).toBe('125 PARK OWNER LLC');
    expect(normalizeOwnerName('Example Holdings, Incorporated')).toBe('EXAMPLE HOLDINGS INC');
    expect(normalizeOwnerName('Example Holdings Inc.')).toBe('EXAMPLE HOLDINGS INC');
    expect(normalizeOwnerName('A & B Realty Co.')).toBe('A AND B REALTY CO');
    expect(normalizeOwnerName('Sample Owner Limited Liability Company')).toBe('SAMPLE OWNER LLC');
  });
  it('keeps LLC and INC apart, and drops blanks and placeholders', () => {
    expect(normalizeOwnerName('X LLC')).not.toBe(normalizeOwnerName('X INC'));
    expect(normalizeOwnerName('')).toBeNull();
    expect(normalizeOwnerName('UNAVAILABLE OWNER'.split(' ')[0])).toBeNull();
    expect(normalizeOwnerName(null)).toBeNull();
    // The two placeholders the city record uses.
    expect(normalizeOwnerName('UNAVAILABLE OWNER')).toBeNull();
    expect(normalizeOwnerName('NAME NOT ON FILE')).toBeNull();
  });
});

describe('sameOwnerBuildings', () => {
  const subject = B('1000000001', 'Sample Tower Owner L.L.C.');
  const buildings = [subject, B('1000000002', 'SAMPLE TOWER OWNER LLC', 300_000), B('1000000003', 'Other Owner LLC'), B('1000000004', 'Someone Else', 50_000), B('1000000005', null)];
  const docs = new Map<string, RecordedDocument[]>([
    // Building 4's latest deed went to the subject's name: a match on the grantee.
    ['1000000004', [D('1000000004', 'deed', '2020-01-01', ['Old Buyer']), D('1000000004', 'deed', '2024-05-01', ['Sample Tower Owner, LLC']), D('1000000004', 'mortgage', '2024-05-02', ['Lender'], 25e6)]],
    // Building 3's older deed matches, but not its latest: no match.
    ['1000000003', [D('1000000003', 'deed', '2015-01-01', ['SAMPLE TOWER OWNER LLC']), D('1000000003', 'deed', '2022-01-01', ['Other Owner LLC'])]],
  ]);

  it('matches the owner of record or the latest deed grantee, largest first, with the latest mortgage', () => {
    const rows = sameOwnerBuildings(subject, buildings, docs);
    expect(rows.map((r) => [r.building.bbl, r.matchedOn])).toEqual([
      ['1000000002', 'owner of record'],
      ['1000000004', 'deed grantee'],
    ]);
    expect(rows[1].latestMortgage).toMatchObject({ date: '2024-05-02', amount: 25e6 });
    expect(rows[0].latestMortgage).toBeNull();
  });

  it('never groups buildings whose owner the city does not know', () => {
    const u = [B('1000000011', 'UNAVAILABLE OWNER'), B('1000000012', 'UNAVAILABLE OWNER')];
    expect(sameOwnerBuildings(u[0], u, new Map())).toEqual([]);
  });

  it('uses the subject deed grantee too, and returns nothing for an unnamed owner', () => {
    expect(latestDeedGrantees(docs.get('1000000004'))).toEqual(['Sample Tower Owner, LLC']);
    expect(sameOwnerBuildings(B('1000000009', null), buildings, docs)).toEqual([]);
  });
});
