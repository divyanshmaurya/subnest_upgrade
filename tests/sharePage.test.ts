import { describe, expect, it } from 'vitest';
import { inquiryFromShare, shareTokenFromPath, suitesKey, toSharedSuites, validateShareForm, type ShareForm } from '../shared/sharePage';
import type { Availability } from '../shared/availabilities';

const T = 'a'.repeat(64);
const suite = (over: Partial<Availability>): Availability => ({
  id: 's', buildingId: 'b1', suite: '1200', floor: 12, sf: 5200, askingRent: 78, availableDate: '2027-03-01', features: 'Corner',
  assetId: 'a1', rowId: 'r1', status: 'coming', published: true, tenant: 'Outgoing Tenant LLC', ...over,
});
const buildings = [{ id: 'b1', name: '1 Main St', address: '1 Main St, New York, NY', submarket: 'Midtown', totalSf: 100000, floors: 20 }];

describe('share page helpers', () => {
  it('reads the token from /app/share/<token> only', () => {
    expect(shareTokenFromPath(`/app/share/${T}`)).toBe(T);
    expect(shareTokenFromPath(`/app/share/${T}/`)).toBe(T);
    expect(shareTokenFromPath('/app/leasing')).toBeNull();
    expect(shareTokenFromPath(`/share/${T}`)).toBeNull();
  });

  it('publishes only published suites, without tenants', () => {
    const out = toSharedSuites([suite({}), suite({ id: 'x', suite: '300', published: false }), suite({ id: 'v', suite: '500', status: 'vacant', askingRent: null })], buildings);
    expect(out.map((s) => s.suite)).toEqual(['500', '1200']);
    expect(out[0]).toMatchObject({ available: '', askingRent: null });
    expect(out[1]).toMatchObject({ building: '1 Main St', floor: '12', sf: 5200, available: '2027-03-01', askingRent: 78 });
    expect(JSON.stringify(out)).not.toMatch(/Outgoing Tenant/);
  });

  it('fingerprints suites regardless of key order', () => {
    const [s] = toSharedSuites([suite({})], buildings);
    const reordered = Object.fromEntries(Object.entries(s).reverse()) as typeof s;
    expect(suitesKey([reordered])).toBe(suitesKey([s]));
  });

  it('validates the inquiry form like the database does', () => {
    const ok: ShareForm = { name: 'Pat', company: '', email: 'pat@acme.test', size: '', timing: '', suite: '', message: '', website: '' };
    expect(validateShareForm(ok)).toBeNull();
    expect(validateShareForm({ ...ok, name: ' ' })).toMatch(/name/);
    expect(validateShareForm({ ...ok, email: 'nope' })).toMatch(/email/);
    expect(validateShareForm({ ...ok, message: 'x'.repeat(2001) })).toMatch(/too long/);
  });

  it('turns a stored inquiry into an inbox item', () => {
    const q = inquiryFromShare({ id: 'u1', created_at: '2026-12-08T15:00:00Z', name: 'Pat Q', company: 'Acme', email: 'pat@acme.test', size: '5,000 SF', timing: 'Q2 2027', suite: '1 Main St, suite 1200', message: 'Can we tour Tuesday?' });
    expect(q).toMatchObject({ id: 'share-u1', channel: 'Share page', from: 'Pat Q <pat@acme.test>', subject: 'Inquiry about 1 Main St, suite 1200' });
    expect(q.body).toContain('Can we tour Tuesday?');
    expect(q.body).toContain('Size: 5,000 SF');
  });
});
