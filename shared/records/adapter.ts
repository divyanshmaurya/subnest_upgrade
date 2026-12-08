/**
 * One small interface for every public-records source: check for changes, fetch, normalize,
 * validate; the runner loads (writes) the result. A second city is a second set of adapters.
 */
import type { HttpClient } from './http.js';
import type { SocrataClient } from './socrata.js';
import type { Building, ChangeItem, RecordSourceId, SourceState } from './types.js';

export interface BoroughConfig {
  /** PLUTO borough code, e.g. 'MN'. */
  code: 'MN';
  /** Borough number used by ACRIS, DOB and DOF, e.g. 1. */
  number: number;
  /** Upper-case name as several datasets spell it, e.g. 'MANHATTAN'. */
  upper: string;
  /** Title-case name, e.g. 'Manhattan'. */
  title: string;
}

export const MANHATTAN: BoroughConfig = { code: 'MN', number: 1, upper: 'MANHATTAN', title: 'Manhattan' };

export interface AdapterContext {
  socrata: SocrataClient;
  /** Client for non-city hosts (rates). */
  http: HttpClient;
  /** Client for SEC EDGAR (≤5 req/s, User-Agent set); null when SEC_USER_AGENT is missing. */
  sec: HttpClient | null;
  env: Record<string, string | undefined>;
  now: () => Date;
  borough: BoroughConfig;
  /** The building snapshot (this run's PLUTO rows, or the stored file). */
  buildings(): Promise<Building[]>;
  /** Short hash of the snapshot's BBL list, so snapshot-filtered sources refetch when it changes. */
  snapshotKey(): Promise<string>;
  /** Rows of another source's current file (e.g. ACRIS documents for the sales match). */
  rowsOf<T>(source: RecordSourceId): Promise<T[] | null>;
  /** This source's cursor from state/<id>.json (null on a first run). */
  cursor: Record<string, unknown> | null;
  /** Previous manifest entry for this source. */
  previous: { publisherUpdated: string | null; rows: number; state: SourceState } | null;
  /** Epoch ms after which no new work should start. */
  deadline: number;
  issue(rule: string, ref: string, detail: string): void;
  log(msg: string): void;
}

export interface CheckResult {
  /** False: nothing new since the last sync; the runner keeps the file and only stamps lastCheck. */
  changed: boolean;
  publisherUpdated: string | null;
  /** Opaque version for the cursor and the response cache. */
  version: string;
  /** Set when the source cannot run here (missing credentials …). */
  skip?: { state: 'skipped' | 'not_loaded'; note: string };
}

export interface NormalizeResult<T> {
  rows: T[];
  period: string | null;
  thresholds: string | null;
  note?: string | null;
  /** New cursor to save under state/<id>.json. */
  cursor?: Record<string, unknown>;
  /** True when the source stopped early and resumes next run (SEC first load). */
  partial?: boolean;
  /** Skip the >20% row-count check (sources that grow by design, or resume across runs). */
  skipCountCheck?: boolean;
}

export interface SourceAdapter<T = unknown, Raw = unknown> {
  id: RecordSourceId;
  name: string;
  publisher: string;
  /** Publisher dataset ids, comma-separated when several. */
  dataset: string;
  url: string;
  check(ctx: AdapterContext): Promise<CheckResult>;
  fetch(ctx: AdapterContext, check: CheckResult): Promise<Raw>;
  normalize(raw: Raw, ctx: AdapterContext, check: CheckResult): Promise<NormalizeResult<T>> | NormalizeResult<T>;
  /** Drop or correct bad rows, reporting each through ctx.issue. */
  validate(rows: T[], ctx: AdapterContext): T[];
  /** What is new versus the previous rows, for changes.json. */
  changes?(prev: T[], next: T[]): ChangeItem[];
}

/** Standard change check for a city dataset: rowsUpdatedAt (+ snapshot key when filtered by it). */
export async function cityCheck(ctx: AdapterContext, dataset: string, usesSnapshot: boolean): Promise<CheckResult> {
  const meta = await ctx.socrata.metadata(dataset);
  const snap = usesSnapshot ? await ctx.snapshotKey() : '';
  const version = `${meta.rowsUpdatedAt ?? 'unknown'}${snap ? `|${snap}` : ''}`;
  const prevVersion = typeof ctx.cursor?.version === 'string' ? ctx.cursor.version : null;
  const prevOk = ctx.previous?.state === 'loaded' && (ctx.previous.rows ?? 0) > 0;
  let changed = true;
  if (prevOk) {
    if (prevVersion) changed = prevVersion !== version;
    // Seeded store without cursors: compare the publisher date in the manifest.
    else changed = !(meta.rowsUpdatedAt && ctx.previous?.publisherUpdated === meta.rowsUpdatedAt && !usesSnapshot);
  }
  return { changed, publisherUpdated: meta.rowsUpdatedAt, version };
}

// ------------------------------------------------------------------ value helpers

/** Number or null ('' / 'Not Available' / NaN → null). Commas are stripped. */
export function num(v: unknown): number | null {
  if (v == null) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v).replace(/[,$\s]/g, '');
  if (!s || !/^-?\d*\.?\d+(e[-+]?\d+)?$/i.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Zero means unknown: 0 (or negative) → null. */
export function pos(v: unknown): number | null {
  const n = num(v);
  return n != null && n > 0 ? n : null;
}

export function int(v: unknown): number | null {
  const n = num(v);
  return n == null ? null : Math.round(n);
}

export function str(v: unknown): string | null {
  if (v == null) return null;
  const s = String(v).trim().replace(/\s+/g, ' ');
  return s ? s : null;
}

/** ISO date (YYYY-MM-DD) from Socrata floating timestamps, MM/DD/YYYY, MM-DD-YYYY or YYYYMMDD. */
export function isoDate(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return null;
}

export function monthsAgo(now: Date, months: number): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months, now.getUTCDate()));
  return d.toISOString().slice(0, 10);
}

export function titleCase(s: string): string {
  return s.toLowerCase().replace(/(^|[\s/(-])([a-z])/g, (_m, a: string, b: string) => a + b.toUpperCase());
}

export function bblSet(buildings: Building[]): Set<string> {
  return new Set(buildings.map((b) => b.bbl));
}

/** First column from `candidates` that exists in the dataset metadata. */
export function pickColumn(columns: string[], candidates: string[]): string | null {
  for (const c of candidates) if (columns.includes(c)) return c;
  return null;
}
