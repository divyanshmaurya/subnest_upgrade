import { describe, expect, it } from 'vitest';
import { pickManifest } from '../shared/records/pickManifest';
import type { Manifest, ManifestSource } from '../shared/records/types';

const src = (id: string, over: Partial<ManifestSource> = {}): ManifestSource => ({
  id, name: id, publisher: '', dataset: '', url: '', file: `${id}.json`, state: 'loaded', note: null,
  publisherUpdated: null, lastCheck: null, lastFetch: '2026-12-08T06:00:00Z', period: null, rows: 10, thresholds: null, changes: '', ...over,
});
const man = (generatedAt: string, sources: ManifestSource[], origin: 'aws' | 'bundled'): Manifest => ({ version: 1, generatedAt, borough: 'MN', origin, sources });

describe('pickManifest', () => {
  const bundled = man('2026-12-08T07:36:00Z', [src('pluto'), src('acris'), src('charges', { lastFetch: '2026-12-08T07:36:00Z' })], 'bundled');

  it('never lets a partial AWS run hide sources the bundled copy has', () => {
    const aws = man('2026-12-08T08:15:00Z', [src('pluto', { lastFetch: '2026-12-08T08:05:00Z', file: 'pluto.abc.json' }), src('acris', { state: 'not_loaded', file: null, rows: 0 }), src('charges', { state: 'not_loaded', file: null, rows: 0 })], 'aws');
    const p = pickManifest(bundled, aws);
    expect(p.from).toEqual({ pluto: 'aws', acris: 'bundled', charges: 'bundled' });
    expect(p.origin).toBe('mixed');
    expect(p.manifest!.sources.map((s) => s.rows)).toEqual([10, 10, 10]);
    expect(p.manifest!.sources[0].file).toBe('pluto.abc.json');
  });

  it('keeps the bundled copy when it is fresher, and uses AWS when it is complete and newer', () => {
    const older = man('2026-12-08T07:15:00Z', [src('pluto', { lastFetch: '2026-12-08T05:00:00Z' })], 'aws');
    expect(pickManifest(bundled, older).origin).toBe('bundled');
    const newer = man('2026-12-08T09:00:00Z', ['pluto', 'acris', 'charges'].map((id) => src(id, { lastFetch: '2026-12-08T08:50:00Z' })), 'aws');
    expect(pickManifest(bundled, newer).origin).toBe('aws');
  });

  it('falls back to whichever copy exists', () => {
    expect(pickManifest(bundled, null).origin).toBe('bundled');
    expect(pickManifest(null, null).manifest).toBeNull();
  });
});
