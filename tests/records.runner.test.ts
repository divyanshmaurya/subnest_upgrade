// The sync runner end to end on fixtures, with an in-memory store and a fake fetch.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hash8, MemoryStorage } from '../shared/records/storage.js';
import { runOrder, runSync, SOURCES } from '../shared/records/runner.js';
import { socrataUrl } from '../shared/records/socrata.js';
import type { Manifest, RecordFile, SyncRuns } from '../shared/records/types.js';

const read = (n: string) => readFileSync(`tests/fixtures/records/${n}`, 'utf8');
const plutoRows = read('pluto.json');

function fakeFetch(opts: { plutoUpdated?: number; plutoBody?: string } = {}) {
  const calls: string[] = [];
  const fn = async (url: string) => {
    calls.push(url);
    let body: string | null = null;
    if (url.includes('/api/views/64uk-42ks.json')) body = JSON.stringify({ id: '64uk-42ks', name: 'PLUTO', rowsUpdatedAt: opts.plutoUpdated ?? 1795476446, columns: [] });
    else if (url.includes('/resource/64uk-42ks.json')) body = opts.plutoBody ?? plutoRows;
    else if (url.includes('newyorkfed.org')) body = read('sofr.json');
    else if (url.includes('home.treasury.gov')) body = read('treasury.csv');
    else if (url.startsWith('https://seed.test/')) body = seed.get(url.slice('https://seed.test/'.length)) ?? null;
    return {
      ok: body != null,
      status: body != null ? 200 : 404,
      headers: { get: () => null },
      text: async () => body ?? 'not found',
    };
  };
  return { fn, calls };
}
const seed = new Map<string, string>();
const now = () => new Date('2026-12-08T06:00:00Z');
const base = { budgetMs: 15 * 60_000, env: {}, now, backoffMs: 0, only: ['pluto', 'rates', 'sec'] as never };

describe('runSync', () => {
  it('bundled mode: plain names, data first, manifest last, issues and SEC entries', async () => {
    const storage = new MemoryStorage();
    const order: string[] = [];
    const put = storage.put.bind(storage);
    storage.put = async (k, b, o) => {
      order.push(k);
      return put(k, b, o);
    };
    const res = await runSync({ ...base, storage, mode: 'bundled', fetchImpl: fakeFetch().fn });
    expect(res.ok).toBe(true);
    expect(res.ran).toEqual(['pluto', 'rates']);
    expect(order[order.length - 1]).toBe('records/manifest.json');
    expect(order.indexOf('records/buildings.json')).toBeLessThan(order.indexOf('records/manifest.json'));
    const m = JSON.parse((await storage.get('records/manifest.json'))!) as Manifest;
    expect(m.origin).toBe('bundled');
    const pluto = m.sources.find((s) => s.id === 'pluto')!;
    expect(pluto).toMatchObject({ file: 'buildings.json', state: 'loaded', rows: 5, period: 'PLUTO 26v3' });
    expect(pluto.publisherUpdated).toBe(new Date(1795476446 * 1000).toISOString());
    expect(m.sources.find((s) => s.id === 'sec')).toMatchObject({ state: 'skipped', note: 'SEC_USER_AGENT not set; loads on AWS' });
    expect(m.sources.find((s) => s.id === 'issues')).toMatchObject({ file: 'issues.json', state: 'loaded' });
    const rates = JSON.parse((await storage.get('records/rates.json'))!) as RecordFile<unknown>;
    expect(rates.rows).toHaveLength(1);
    expect(rates.stamp.source).toBe('rates');
    // Bundled mode keeps no cursors or lock in the output folder.
    expect([...storage.files.keys()].some((k) => k.startsWith('state/'))).toBe(false);
  });

  it('hashed mode: content-hashed names, cache headers, cursors, lock released, unchanged on re-run', async () => {
    const storage = new MemoryStorage();
    const f = fakeFetch();
    await runSync({ ...base, storage, mode: 'hashed', fetchImpl: f.fn });
    const m = JSON.parse((await storage.get('records/manifest.json'))!) as Manifest;
    const file = m.sources.find((s) => s.id === 'pluto')!.file!;
    expect(file).toMatch(/^buildings\.[0-9a-f]{8}\.json$/);
    const body = (await storage.get(`records/${file}`))!;
    expect(file).toBe(`buildings.${hash8(body)}.json`);
    expect(storage.files.get(`records/${file}`)!.cacheControl).toContain('max-age=31536000');
    expect(storage.files.get('records/manifest.json')!.cacheControl).toBe('public, max-age=300');
    expect(m.sources.find((s) => s.id === 'issues')!.file).toMatch(/^issues\.[0-9a-f]{8}\.json$/);
    expect(await storage.get('state/pluto.json')).toContain('version');
    expect(await storage.get('state/lock.json')).toBeNull();

    const before = f.calls.filter((u) => u.includes('/resource/64uk-42ks')).length;
    const res2 = await runSync({ ...base, storage, mode: 'hashed', fetchImpl: f.fn });
    expect(res2.skipped).toContain('pluto');
    expect(f.calls.filter((u) => u.includes('/resource/64uk-42ks')).length).toBe(before);
    const runs = JSON.parse((await storage.get('records/runs.json'))!) as SyncRuns;
    expect(runs.runs).toHaveLength(2);
    expect(runs.runs[0].sources.find((s) => s.id === 'pluto')!.state).toBe('unchanged');
  });

  it('a lock held by another run skips this one', async () => {
    const storage = new MemoryStorage();
    await storage.put('state/lock.json', JSON.stringify({ expires: '2026-12-08T06:10:00Z' }), { contentType: 'application/json' });
    const res = await runSync({ ...base, storage, mode: 'hashed', fetchImpl: fakeFetch().fn });
    expect(res.ok).toBe(false);
    expect(res.ran).toEqual([]);
  });

  it('a row count more than 20% away fails the source and keeps the previous file', async () => {
    const storage = new MemoryStorage();
    await runSync({ ...base, storage, mode: 'bundled', fetchImpl: fakeFetch().fn });
    const oneRow = JSON.stringify(JSON.parse(plutoRows).slice(0, 1));
    const res = await runSync({ ...base, storage, mode: 'bundled', fetchImpl: fakeFetch({ plutoUpdated: 1800000000, plutoBody: oneRow }).fn });
    expect(res.ok).toBe(false);
    const m = JSON.parse((await storage.get('records/manifest.json'))!) as Manifest;
    const pluto = m.sources.find((s) => s.id === 'pluto')!;
    expect(pluto.rows).toBe(5);
    expect(pluto.note).toMatch(/more than 20% away/);
    expect((JSON.parse((await storage.get('records/buildings.json'))!) as RecordFile<unknown>).rows).toHaveLength(5);
    const runs = JSON.parse((await storage.get('records/runs.json'))!) as SyncRuns;
    expect(runs.runs[0].sources.find((s) => s.id === 'pluto')!.state).toBe('failed');
  });

  it('starts no source with under 3 minutes left', async () => {
    const storage = new MemoryStorage();
    const res = await runSync({ ...base, budgetMs: 60_000, storage, mode: 'bundled', fetchImpl: fakeFetch().fn });
    expect(res.ran).toEqual([]);
    expect(res.skipped).toEqual(['pluto', 'rates', 'sec']);
  });

  it('seeds an empty store from the bundled copy, then syncs', async () => {
    const bundled = new MemoryStorage();
    await runSync({ ...base, storage: bundled, mode: 'bundled', fetchImpl: fakeFetch().fn });
    for (const [k, v] of bundled.files) seed.set(k, v.body);
    const storage = new MemoryStorage();
    await runSync({ ...base, only: ['rates'] as never, storage, mode: 'hashed', env: { RECORDS_SEED_URL: 'https://seed.test/' }, fetchImpl: fakeFetch().fn });
    const m = JSON.parse((await storage.get('records/manifest.json'))!) as Manifest;
    expect(m.origin).toBe('aws');
    const pluto = m.sources.find((s) => s.id === 'pluto')!;
    expect(pluto.file).toMatch(/^buildings\.[0-9a-f]{8}\.json$/);
    expect(await storage.get(`records/${pluto.file}`)).toBe(bundled.files.get('records/buildings.json')!.body);
  });

  it('builds Socrata URLs with SoQL parameters', () => {
    const u = socrataUrl('https://data.cityofnewyork.us', '64uk-42ks', { select: 'bbl', where: "borough='MN'", limit: 10, offset: 20 });
    expect(u).toBe('https://data.cityofnewyork.us/resource/64uk-42ks.json?%24select=bbl&%24where=borough%3D%27MN%27&%24limit=10&%24offset=20');
  });
});

describe('runOrder', () => {
  it('keeps the table order with no previous run', () => {
    expect(runOrder(SOURCES, null).map((s) => s.id)).toEqual(SOURCES.map((s) => s.id));
  });
  it('puts sources that failed last run at the end, PLUTO still first', () => {
    const ids = runOrder(SOURCES, {
      sources: [
        { id: 'acris', state: 'failed', note: 'HTTP 503: {"message":"Service unavailable"}' },
        { id: 'pluto', state: 'failed', note: 'HTTP 503' },
        { id: 'sec', state: 'failed', note: 'The source came back empty' },
      ],
    }).map((s) => s.id);
    expect(ids[0]).toBe('pluto');
    expect(ids[ids.length - 1]).toBe('acris');
    expect(ids.indexOf('sec')).toBeLessThan(ids.indexOf('acris'));
    // A failure that was not the publisher being down keeps the table order.
    expect(ids.indexOf('sec')).toBe(SOURCES.findIndex((s) => s.id === 'sec') - 1);
    expect(ids.length).toBe(SOURCES.length);
  });
});
