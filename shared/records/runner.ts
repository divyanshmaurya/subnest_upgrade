/**
 * The records sync runner, shared by the command line (`npm run records:sync`, bundled mode:
 * plain file names in public/data/records/) and the hourly AWS function (hashed mode: content-
 * hashed data files in S3, cursors under state/, a lock object, seeding from the bundled copy).
 *
 * Each run takes the sources in table order (sources that failed last run go last), checks each publisher's last update first and
 * fetches only what changed, saves each source as it finishes, and starts no new source with
 * under 3 minutes of budget left. A failed source keeps its previous data and is recorded in
 * runs.json; it never stops the others. Data files are written first and the manifest last.
 */
import { MANHATTAN, type AdapterContext, type BoroughConfig, type SourceAdapter } from './adapter.js';
import { acrisAdapter } from './acris.js';
import { benchmarkingAdapter } from './benchmarking.js';
import { chargesAdapter } from './charges.js';
import { facadesAdapter, violationsAdapter } from './facades.js';
import { filingsAdapter } from './filings.js';
import { housingAdapter } from './housing.js';
import { HttpClient, Limiter, type FetchLike, type ResponseCache } from './http.js';
import { liensAdapter } from './liens.js';
import { plutoAdapter } from './pluto.js';
import { ratesAdapter } from './rates.js';
import { salesAdapter } from './sales.js';
import { secAdapter } from './sec.js';
import { SocrataClient } from './socrata.js';
import { hash8, type Storage } from './storage.js';
import { storefrontsAdapter } from './storefronts.js';
import {
  RECORD_FILES,
  type Building,
  type ChangeItem,
  type Changes,
  type IngestIssue,
  type IngestIssues,
  type Manifest,
  type ManifestSource,
  type RecordFile,
  type RecordSourceId,
  type SyncRun,
  type SyncRunSource,
  type SyncRuns,
} from './types.js';

/** Sources in loading order (the table in the spec). */
export const SOURCES: SourceAdapter<any, any>[] = [
  plutoAdapter,
  acrisAdapter,
  benchmarkingAdapter,
  housingAdapter,
  filingsAdapter,
  ratesAdapter,
  secAdapter,
  liensAdapter,
  chargesAdapter,
  facadesAdapter,
  violationsAdapter,
  storefrontsAdapter,
  salesAdapter,
];

/**
 * This run's order: PLUTO first (the others match against its buildings), then the table order,
 * except that sources whose publisher was down or timed out in the previous run go last, so one publisher that is down
 * (and retried until the budget runs out) never keeps the sources after it from loading.
 */
export function runOrder<T extends { id: string }>(sources: T[], lastRun: { sources: { id: string; state: string; note?: string | null }[] } | null | undefined): T[] {
  // Only a publisher that was down or slow goes last; a source that ran out of time keeps its place.
  const down = /HTTP [45]\d\d|timed? ?out|timeout|ECONN|ENOTFOUND|fetch failed|socket/i;
  const failed = new Set((lastRun?.sources ?? []).filter((s) => s.state === 'failed' && down.test(s.note ?? '')).map((s) => s.id));
  const rank = (s: T, i: number) => (s.id === 'pluto' ? -1 : failed.has(s.id) ? SOURCES.length + i : i);
  return sources.map((s, i) => ({ s, r: rank(s, i) })).sort((a, b) => a.r - b.r).map((x) => x.s);
}

export const RESERVE_MS = 3 * 60_000;
export const LOCK_MS = 15 * 60_000;
export const CITY_REQUEST_BUDGET = 800;
export const MAX_COUNT_CHANGE = 0.2;
const SHORT_CACHE = 'public, max-age=300';
const LONG_CACHE = 'public, max-age=31536000, immutable';
const JSON_TYPE = 'application/json; charset=utf-8';

export interface RunSyncOptions {
  storage: Storage;
  budgetMs: number;
  env: Record<string, string | undefined>;
  mode: 'bundled' | 'hashed';
  now?: () => Date;
  fetchImpl?: typeof fetch | FetchLike;
  log?: (msg: string) => void;
  /** Raw-response cache (the CLI passes a folder cache). */
  cache?: ResponseCache | null;
  /** Where cursors live. Defaults to `storage` in hashed mode, none in bundled mode. */
  stateStorage?: Storage | null;
  /** Run only these sources (others keep their manifest entries). */
  only?: RecordSourceId[];
  borough?: BoroughConfig;
  /** Backoff base for retries (tests pass 0). */
  backoffMs?: number;
}

export interface RunSyncResult {
  ok: boolean;
  manifest: Manifest;
  ran: string[];
  skipped: string[];
}

function emptyManifest(now: Date, origin: Manifest['origin']): Manifest {
  return { version: 1, generatedAt: now.toISOString(), borough: 'MN', origin, sources: [] };
}

function parse<T>(text: string | null): T | null {
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

function plural(n: number, word: string): string {
  return `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;
}

/** Copy the bundled files (records/manifest.json and every file it lists) into an empty store. */
export async function seedFromBundled(storage: Storage, seedUrl: string, fetchImpl: FetchLike, log: (m: string) => void): Promise<boolean> {
  const base = seedUrl.endsWith('/') ? seedUrl : `${seedUrl}/`;
  const get = async (path: string) => {
    const res = await fetchImpl(`${base}${path}`);
    if (!res.ok) throw new Error(`seed ${path}: HTTP ${res.status}`);
    return res.text();
  };
  const manifest = parse<Manifest>(await get('records/manifest.json'));
  if (!manifest) throw new Error('seed: manifest.json is not JSON');
  for (const s of manifest.sources) {
    if (!s.file) continue;
    const body = await get(`records/${s.file}`);
    const name = s.file.replace(/(\.[0-9a-f]{8})?\.json$/, '');
    const file = `${name}.${hash8(body)}.json`;
    await storage.put(`records/${file}`, body, { contentType: JSON_TYPE, cacheControl: LONG_CACHE });
    s.file = file;
  }
  try {
    const changes = await get('records/changes.json');
    await storage.put('records/changes.json', changes, { contentType: JSON_TYPE, cacheControl: SHORT_CACHE });
  } catch {
    /* optional */
  }
  manifest.origin = 'aws';
  await storage.put('records/manifest.json', JSON.stringify(manifest), { contentType: JSON_TYPE, cacheControl: SHORT_CACHE });
  log(`seeded ${manifest.sources.length} sources from ${base}`);
  return true;
}

export async function runSync(opts: RunSyncOptions): Promise<RunSyncResult> {
  const now = opts.now ?? (() => new Date());
  const log = opts.log ?? (() => {});
  const fetchImpl = (opts.fetchImpl ?? globalThis.fetch.bind(globalThis)) as FetchLike;
  const storage = opts.storage;
  const hashed = opts.mode === 'hashed';
  const origin: Manifest['origin'] = hashed ? 'aws' : 'bundled';
  const stateStorage = opts.stateStorage !== undefined ? opts.stateStorage : hashed ? storage : null;
  const borough = opts.borough ?? MANHATTAN;
  const startedMs = Date.now();
  const deadline = startedMs + opts.budgetMs;
  const startedAt = now();

  // Lock: one run at a time; a stale lock expires after 15 minutes.
  if (hashed) {
    const lock = parse<{ expires: string }>(await storage.get('state/lock.json'));
    if (lock && Date.parse(lock.expires) > startedAt.getTime()) {
      log(`locked until ${lock.expires}; skipping this run`);
      const manifest = parse<Manifest>(await storage.get('records/manifest.json')) ?? emptyManifest(startedAt, origin);
      return { ok: false, manifest, ran: [], skipped: SOURCES.map((s) => s.id) };
    }
    await storage.put('state/lock.json', JSON.stringify({ expires: new Date(startedAt.getTime() + LOCK_MS).toISOString(), startedAt: startedAt.toISOString() }), {
      contentType: JSON_TYPE,
      cacheControl: 'no-store',
    });
  }

  try {
    if (hashed && !(await storage.get('records/manifest.json')) && opts.env.RECORDS_SEED_URL) {
      try {
        await seedFromBundled(storage, opts.env.RECORDS_SEED_URL, fetchImpl, log);
      } catch (err) {
        log(`seed failed: ${(err as Error).message}`);
      }
    }

    const prevManifest = parse<Manifest>(await storage.get('records/manifest.json'));
    const manifest: Manifest = prevManifest ? { ...prevManifest, sources: [...prevManifest.sources] } : emptyManifest(startedAt, origin);
    manifest.origin = origin;
    const prevIssues = parse<IngestIssues>(await storage.get(`records/${manifest.sources.find((s) => s.id === 'issues')?.file ?? 'issues.json'}`));
    const issues = new Map<string, IngestIssue[]>();
    for (const i of prevIssues?.rows ?? []) issues.set(i.source, [...(issues.get(i.source) ?? []), i]);

    const socrata = new SocrataClient({
      fetchImpl,
      appToken: opts.env.SOCRATA_APP_TOKEN || null,
      cache: opts.cache ?? null,
      maxRequests: CITY_REQUEST_BUDGET,
      backoffMs: opts.backoffMs,
    });
    const http = new HttpClient({ fetchImpl, limiter: new Limiter({ concurrency: 2 }), cache: null, backoffMs: opts.backoffMs ?? 1000, attempts: 3 });
    const ua = opts.env.SEC_USER_AGENT?.trim();
    const sec = ua
      ? new HttpClient({
          fetchImpl,
          limiter: new Limiter({ concurrency: 1, minSpacingMs: 200 }),
          headers: { 'User-Agent': ua, Accept: '*/*' },
          backoffMs: opts.backoffMs ?? 2000,
          attempts: 3,
          timeoutMs: 120_000,
        })
      : null;

    const entryOf = (id: string) => manifest.sources.find((s) => s.id === id) ?? null;
    const setEntry = (e: ManifestSource) => {
      const i = manifest.sources.findIndex((s) => s.id === e.id);
      if (i >= 0) manifest.sources[i] = e;
      else manifest.sources.push(e);
    };
    const rowCache = new Map<string, unknown[]>();
    const rowsOf = async <T>(id: RecordSourceId): Promise<T[] | null> => {
      if (rowCache.has(id)) return rowCache.get(id) as T[];
      const e = entryOf(id);
      if (!e?.file) return null;
      const f = parse<RecordFile<T>>(await storage.get(`records/${e.file}`));
      if (!f) return null;
      rowCache.set(id, f.rows);
      return f.rows;
    };
    let snapKey: string | null = null;
    const buildings = async () => (await rowsOf<Building>('pluto')) ?? [];
    const snapshotKey = async () => {
      if (!snapKey) snapKey = hash8((await buildings()).map((b) => b.bbl).join(','));
      return snapKey;
    };

    const changeItems: ChangeItem[] = [];
    const runSources: SyncRunSource[] = [];
    const ran: string[] = [];
    const skipped: string[] = [];

    const lastRun = parse<SyncRuns>(await storage.get('records/runs.json'))?.runs?.[0] ?? null;
    for (const adapter of runOrder(SOURCES, lastRun)) {
      if (opts.only && !opts.only.includes(adapter.id)) continue;
      const t0 = Date.now();
      const req0 = socrata.requests + http.requests + (sec?.requests ?? 0);
      const prev = entryOf(adapter.id);
      const base: ManifestSource = prev ?? {
        id: adapter.id,
        name: adapter.name,
        publisher: adapter.publisher,
        dataset: adapter.dataset,
        url: adapter.url,
        file: null,
        state: 'not_loaded',
        note: null,
        publisherUpdated: null,
        lastCheck: null,
        lastFetch: null,
        period: null,
        rows: 0,
        thresholds: null,
        changes: 'Not loaded yet',
      };
      base.name = adapter.name;
      base.publisher = adapter.publisher;
      base.dataset = adapter.dataset;
      base.url = adapter.url;
      const record = (state: SyncRunSource['state'], rows: number, note: string | null) =>
        runSources.push({ id: adapter.id, state, rows, ms: Date.now() - t0, requests: socrata.requests + http.requests + (sec?.requests ?? 0) - req0, note });

      if (Date.now() > deadline - RESERVE_MS) {
        skipped.push(adapter.id);
        if (!prev) setEntry({ ...base, note: 'Not reached in this run; the next run continues' });
        record('deferred', base.rows, 'under 3 minutes of budget left');
        continue;
      }

      const sourceIssues: IngestIssue[] = [];
      const cursorText = stateStorage ? await stateStorage.get(`state/${adapter.id}.json`) : null;
      const ctx: AdapterContext = {
        socrata,
        http,
        sec,
        env: opts.env,
        now,
        borough,
        buildings,
        snapshotKey,
        rowsOf,
        cursor: parse<Record<string, unknown>>(cursorText),
        previous: prev ? { publisherUpdated: prev.publisherUpdated, rows: prev.rows, state: prev.state } : null,
        deadline: deadline - RESERVE_MS + 120_000,
        issue: (rule, ref, detail) => {
          if (sourceIssues.length < 2000) sourceIssues.push({ source: adapter.id, ref, rule, detail });
        },
        log: (m) => log(`[${adapter.id}] ${m}`),
      };
      const checkedAt = now().toISOString();
      try {
        const check = await adapter.check(ctx);
        if (check.skip) {
          setEntry({ ...base, state: base.file ? base.state : check.skip.state, note: check.skip.note, lastCheck: checkedAt });
          skipped.push(adapter.id);
          record(check.skip.state, base.rows, check.skip.note);
          log(`${adapter.id}: ${check.skip.state} (${check.skip.note})`);
          continue;
        }
        if (!check.changed) {
          setEntry({ ...base, lastCheck: checkedAt, publisherUpdated: check.publisherUpdated ?? base.publisherUpdated, changes: 'No change since the last sync' });
          skipped.push(adapter.id);
          record('unchanged', base.rows, null);
          log(`${adapter.id}: unchanged`);
          continue;
        }
        log(`${adapter.id}: fetching`);
        const raw = await adapter.fetch(ctx, check);
        const norm = await adapter.normalize(raw, ctx, check);
        const rows = adapter.validate(norm.rows, ctx);

        // A resumable first load that has found nothing yet: keep its place for the next run.
        if (rows.length === 0 && norm.partial) {
          if (stateStorage) {
            await stateStorage.put(`state/${adapter.id}.json`, JSON.stringify({ ...(norm.cursor ?? {}), version: check.version, savedAt: now().toISOString() }), {
              contentType: JSON_TYPE,
              cacheControl: 'no-store',
            });
          }
          const note = norm.note ?? 'First load in progress; resumes next run';
          if (!base.file) setEntry({ ...base, state: 'not_loaded', note, lastCheck: checkedAt });
          issues.set(adapter.id, sourceIssues);
          record('deferred', base.rows, note);
          log(`${adapter.id}: in progress, nothing yet (${note})`);
          continue;
        }

        // Count check: empty, or more than 20% away from the last sync, keeps the previous file.
        const prevRows = prev?.state === 'loaded' ? prev.rows : 0;
        let failure: string | null = null;
        if (rows.length === 0) failure = 'The source came back empty';
        else if (!norm.skipCountCheck && prevRows > 0 && Math.abs(rows.length - prevRows) / prevRows > MAX_COUNT_CHANGE) {
          failure = `Row count ${rows.length} is more than ${MAX_COUNT_CHANGE * 100}% away from the last sync (${prevRows})`;
        }
        if (failure) throw new Error(failure);

        const fetchedAt = now().toISOString();
        const file: RecordFile<unknown> = {
          stamp: { source: adapter.id, dataset: adapter.dataset, publisherUpdated: check.publisherUpdated, fetchedAt, period: norm.period },
          rows,
        };
        const body = JSON.stringify(file);
        const name = RECORD_FILES[adapter.id];
        const fileName = hashed ? `${name}.${hash8(body)}.json` : `${name}.json`;
        const oldRows = (await rowsOf<unknown>(adapter.id)) ?? [];
        await storage.put(`records/${fileName}`, body, { contentType: JSON_TYPE, cacheControl: hashed ? LONG_CACHE : SHORT_CACHE });
        rowCache.set(adapter.id, rows);
        if (adapter.id === 'pluto') snapKey = null;
        const newItems = adapter.changes && oldRows.length ? adapter.changes(oldRows, rows) : [];
        changeItems.push(...newItems);
        if (stateStorage) {
          await stateStorage.put(`state/${adapter.id}.json`, JSON.stringify({ ...(norm.cursor ?? {}), version: check.version, savedAt: fetchedAt }), {
            contentType: JSON_TYPE,
            cacheControl: 'no-store',
          });
        }
        issues.set(adapter.id, sourceIssues);
        const notes = [norm.note, sourceIssues.length ? `${plural(sourceIssues.length, 'ingest issue')} (see issues.json)` : null].filter(Boolean);
        setEntry({
          ...base,
          file: fileName,
          state: 'loaded',
          note: notes.length ? notes.join(' ') : null,
          publisherUpdated: check.publisherUpdated,
          lastCheck: checkedAt,
          lastFetch: fetchedAt,
          period: norm.period,
          rows: rows.length,
          thresholds: norm.thresholds,
          changes: oldRows.length ? (newItems.length ? `${plural(newItems.length, 'new item')} since the last sync` : 'Refreshed; nothing new') : 'First load',
        });
        ran.push(adapter.id);
        record('loaded', rows.length, norm.partial ? 'partial; resumes next run' : null);
        log(`${adapter.id}: ${rows.length} rows (${Date.now() - t0} ms)`);
      } catch (err) {
        const msg = (err as Error).message ?? String(err);
        const failCursor = (err as { cursor?: Record<string, unknown> }).cursor;
        if (failCursor && stateStorage) {
          await stateStorage.put(`state/${adapter.id}.json`, JSON.stringify({ ...(ctx.cursor ?? {}), ...failCursor }), { contentType: JSON_TYPE, cacheControl: 'no-store' });
        }
        const keep = !!base.file && base.rows > 0;
        setEntry({
          ...base,
          state: keep ? base.state : 'not_loaded',
          note: keep ? `Last sync failed (${msg}); keeping data fetched ${base.lastFetch ?? 'earlier'}` : `Not loaded yet: ${msg}`,
          lastCheck: checkedAt,
        });
        record('failed', base.rows, msg);
        log(`${adapter.id}: FAILED ${msg}`);
      }
    }

    // Order manifest entries by the table order, issues last.
    const order = SOURCES.map((s) => s.id as string);
    manifest.sources.sort((a, b) => (order.indexOf(a.id) + 1 || 99) - (order.indexOf(b.id) + 1 || 99));

    const generatedAt = now().toISOString();
    const issuesFile: IngestIssues = { generatedAt, rows: [...issues.values()].flat() };
    const issuesBody = JSON.stringify(issuesFile);
    const issuesName = hashed ? `issues.${hash8(issuesBody)}.json` : 'issues.json';
    await storage.put(`records/${issuesName}`, issuesBody, { contentType: JSON_TYPE, cacheControl: hashed ? LONG_CACHE : SHORT_CACHE });
    manifest.sources = manifest.sources.filter((s) => s.id !== 'issues');
    manifest.sources.push({
      id: 'issues',
      name: 'Ingest issues',
      publisher: 'SubNest records sync',
      dataset: 'issues',
      url: '',
      file: issuesName,
      state: 'loaded',
      note: 'Rows left out or corrected by validation, with the rule that failed',
      publisherUpdated: null,
      lastCheck: generatedAt,
      lastFetch: generatedAt,
      period: null,
      rows: issuesFile.rows.length,
      thresholds: null,
      changes: '',
    });

    const changes: Changes = { since: prevManifest?.generatedAt ?? null, generatedAt, items: changeItems.slice(0, 2000) };
    await storage.put('records/changes.json', JSON.stringify(changes), { contentType: JSON_TYPE, cacheControl: SHORT_CACHE });

    const runsDoc = parse<SyncRuns>(await storage.get('records/runs.json')) ?? { runs: [] };
    const run: SyncRun = {
      startedAt: startedAt.toISOString(),
      finishedAt: generatedAt,
      origin,
      ok: !runSources.some((s) => s.state === 'failed'),
      requests: { city: socrata.requests, other: http.requests + (sec?.requests ?? 0) },
      sources: runSources,
    };
    runsDoc.runs = [run, ...runsDoc.runs].slice(0, 200);
    await storage.put('records/runs.json', JSON.stringify(runsDoc), { contentType: JSON_TYPE, cacheControl: SHORT_CACHE });

    manifest.generatedAt = generatedAt;
    manifest.version = 1;
    manifest.borough = borough.code;
    // Manifest last, so a reader never sees half a sync.
    await storage.put('records/manifest.json', JSON.stringify(manifest, null, 1), { contentType: JSON_TYPE, cacheControl: SHORT_CACHE });

    if (hashed && run.ok) {
      const keep = new Set(['records/manifest.json', 'records/changes.json', 'records/runs.json', ...manifest.sources.filter((s) => s.file).map((s) => `records/${s.file}`)]);
      const dayAgo = Date.now() - 86_400_000;
      for (const o of await storage.list('records/')) {
        if (!keep.has(o.key) && o.lastModified && o.lastModified.getTime() < dayAgo) await storage.delete(o.key);
      }
    }
    log(`done: ${ran.length} loaded, ${skipped.length} skipped; city requests ${socrata.requests}, cache hits ${socrata.http.cacheHits}`);
    return { ok: run.ok, manifest, ran, skipped };
  } finally {
    if (hashed) await storage.delete('state/lock.json');
  }
}
