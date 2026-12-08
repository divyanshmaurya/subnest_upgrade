/**
 * DOF Property Charges Balance `scjx-j6np`: snapshot lots with $50,000 or more past due — the
 * sum of `sum_bal` over periods whose `due_date` is before the extract date — as of the
 * dataset's newest extract.
 *
 * The dataset holds over 100 million rows across many extracts, and one grouped query over the
 * borough (or even a `starts_with` block range) runs past the city's timeout. What works:
 * `parid` is indexed, so exact `parid IN (...)` lookups are fast; but any literal on `extractdt`
 * in the query (where or having) switches the city's planner to a scan that times out. So the
 * fetch is one cheap `max(extractdt)` query for the newest extract, then the grouped query over
 * every extract for the snapshot's own lots in `parid IN (...)` batches, and the newest extract
 * is picked here.
 *
 * Batches run one at a time: without an app token the city answers "Service unavailable" to a
 * second heavy query from the same address while one is running. A batch takes about 25–30 s
 * whatever its size, and 800 lots keeps the URL under the server's limit (1,000 was refused),
 * so the borough is about 14 batches (6–9 minutes with the city's retries). A batch that times
 * out is split in half and retried. One run spends at most about CHARGES_RUN_MS starting
 * batches; if time runs out (or a batch fails) after some batches are done, they are saved in
 * the cursor and the next run for the same data version continues from there.
 */
import { parseBbl } from '../addressMatch.js';
import { bblSet, cityCheck, isoDate, num, type AdapterContext, type SourceAdapter } from './adapter.js';
import { soqlString, type SocrataQuery } from './socrata.js';
import type { PropertyCharge } from './types.js';

export const CHARGES_DATASET = 'scjx-j6np';
export const CHARGES_MIN = 50_000;
/** Lots per `parid IN (...)` query. */
export const CHARGES_BATCH = 800;
/** A batch that times out is halved down to this size before the source gives up. */
const MIN_BATCH = 50;
const BATCH_TIMEOUT_MS = 120_000;
/** Rows per lot the batch limit allows for (one per extract; the dataset has about 30). */
const ROWS_PER_LOT = 100;
/** No new batch starts with less than this left before the context deadline. */
const BATCH_MARGIN_MS = 150_000;
/**
 * No new batch starts after this much of one run, so sources after this one still get their
 * time on AWS; the rest resumes next hour. Only a new publisher version or snapshot costs this.
 */
export const CHARGES_RUN_MS = 4 * 60_000;

export interface ChargeGroup {
  parid: string;
  extractdt: string;
  bal: string;
  plan?: string;
}

/** Progress kept in the cursor between runs. */
export interface ChargesProgress {
  version: string;
  extract: string;
  /** Batches finished, in `lotBatches` order. */
  done: number;
  groups: ChargeGroup[];
}

/** The cheap query for the newest extract date. */
export const NEWEST_EXTRACT_QUERY: SocrataQuery = { select: 'max(extractdt) as newest' };

/**
 * Grouped past-due query for one batch of lots, every extract (see the header for why the
 * extract is not filtered here).
 */
export function chargesBatchQuery(bbls: string[], min = CHARGES_MIN): SocrataQuery {
  return {
    select: 'parid, extractdt, sum(sum_bal) as bal, max(act_install) as plan',
    where: `parid IN (${bbls.map(soqlString).join(',')}) AND due_date < extractdt AND sum_bal > 0`,
    group: 'parid, extractdt',
    having: `sum(sum_bal) >= ${min}`,
    order: 'parid, extractdt',
    limit: bbls.length * ROWS_PER_LOT,
  };
}

/** Sorted, de-duplicated lots in batches of `size`. */
export function lotBatches(bbls: Iterable<string>, size = CHARGES_BATCH): string[][] {
  const all = [...new Set(bbls)].sort();
  const out: string[][] = [];
  for (let i = 0; i < all.length; i += size) out.push(all.slice(i, i + size));
  return out;
}

function isTimeout(err: unknown): boolean {
  return err instanceof Error && (err.name === 'AbortError' || /abort/i.test(err.message));
}

/** Thrown when not every batch finished; `progress` says how far it got. */
export class ChargesIncomplete extends Error {
  constructor(
    message: string,
    readonly done: number,
    readonly groups: ChargeGroup[],
  ) {
    super(message);
  }
}

/**
 * Run the batches one after another, starting after `resume.done`, and merge. `run` does one
 * query; a timed-out batch is split in half and both halves run again. Stops starting new work
 * at `stopAt`.
 */
export async function fetchChargeBatches(
  batches: string[][],
  run: (lots: string[]) => Promise<ChargeGroup[]>,
  opts: { stopAt: number; minBatch?: number; log?: (m: string) => void; resume?: { done: number; groups: ChargeGroup[] } },
): Promise<ChargeGroup[]> {
  const minBatch = opts.minBatch ?? MIN_BATCH;
  const groups = [...(opts.resume?.groups ?? [])];
  const start = opts.resume?.done ?? 0;
  const one = async (lots: string[]): Promise<ChargeGroup[]> => {
    try {
      return await run(lots);
    } catch (err) {
      if (!isTimeout(err) || lots.length <= minBatch) throw err;
      const mid = Math.ceil(lots.length / 2);
      opts.log?.(`batch of ${lots.length} lots timed out; splitting`);
      const a = await one(lots.slice(0, mid));
      return [...a, ...(await one(lots.slice(mid)))];
    }
  };
  for (let i = start; i < batches.length; i++) {
    if (Date.now() > opts.stopAt) {
      throw new ChargesIncomplete(`Paused (time for this run used) after ${i} of ${batches.length} batches of lots; the next run continues`, i, groups);
    }
    try {
      groups.push(...(await one(batches[i])));
    } catch (err) {
      throw new ChargesIncomplete(`${(err as Error).message} (after ${i} of ${batches.length} batches; the next run continues)`, i, groups);
    }
  }
  return groups;
}

export function normalizeCharges(
  groups: ChargeGroup[],
  snapshot: Set<string>,
  newestExtract?: string | null,
): { rows: PropertyCharge[]; extract: string | null } {
  const newest = groups.reduce<string | null>((m, g) => (!m || g.extractdt > m ? g.extractdt : m), newestExtract ?? null);
  const latest = new Map<string, ChargeGroup>();
  for (const g of groups) {
    const bbl = parseBbl((g.parid ?? '').slice(0, 10))?.bbl;
    if (!bbl) continue;
    const prev = latest.get(bbl);
    if (!prev || g.extractdt > prev.extractdt) latest.set(bbl, { ...g, parid: bbl });
  }
  const rows: PropertyCharge[] = [];
  for (const [bbl, g] of latest) {
    const pastDue = num(g.bal);
    if (!snapshot.has(bbl) || pastDue == null || pastDue < CHARGES_MIN || g.extractdt !== newest) continue;
    rows.push({ bbl, pastDue: Math.round(pastDue * 100) / 100, extractDate: isoDate(g.extractdt), paymentPlan: /^y/i.test(g.plan ?? '') });
  }
  return { rows: rows.sort((a, b) => b.pastDue - a.pastDue || a.bbl.localeCompare(b.bbl)), extract: newest ? isoDate(newest) : null };
}

/** Only the newest extract's groups matter; older ones need not be carried in the cursor. */
function keepNewest(groups: ChargeGroup[], extract: string): ChargeGroup[] {
  return groups.filter((g) => g.extractdt === extract);
}

async function newestExtract(ctx: AdapterContext, version: string): Promise<string> {
  const [row] = await ctx.socrata.query<{ newest?: string }>(CHARGES_DATASET, NEWEST_EXTRACT_QUERY, { version, timeoutMs: 90_000 });
  if (!row?.newest) throw new Error('The dataset returned no extract date');
  return row.newest;
}

export function resumeFrom(cursor: Record<string, unknown> | null, version: string, extract: string): ChargesProgress | null {
  const p = cursor?.progress as ChargesProgress | undefined;
  if (!p || p.version !== version || p.extract !== extract || !Array.isArray(p.groups) || typeof p.done !== 'number') return null;
  return p;
}

export const chargesAdapter: SourceAdapter<PropertyCharge, { groups: ChargeGroup[]; extract: string }> = {
  id: 'charges',
  name: 'Property charges past due',
  publisher: 'NYC Department of Finance',
  dataset: CHARGES_DATASET,
  url: `https://data.cityofnewyork.us/d/${CHARGES_DATASET}`,
  check: (ctx) => cityCheck(ctx, CHARGES_DATASET, true),
  async fetch(ctx, check) {
    const startedAt = Date.now();
    const extract = await newestExtract(ctx, check.version);
    const batches = lotBatches(bblSet(await ctx.buildings()));
    const resume = resumeFrom(ctx.cursor, check.version, extract);
    ctx.log(`newest extract ${extract}; ${batches.length} batches${resume ? `, resuming after ${resume.done}` : ''}`);
    try {
      const groups = await fetchChargeBatches(
        batches,
        // fetchChargeBatches runs these one at a time (see the header).
        async (b) => {
          const q = chargesBatchQuery(b);
          const rows = await ctx.socrata.query<ChargeGroup>(CHARGES_DATASET, q, {
            version: check.version,
            timeoutMs: BATCH_TIMEOUT_MS,
            attempts: 8,
            retryTimeouts: false,
          });
          if (q.limit != null && rows.length >= q.limit) throw new Error(`A batch of ${b.length} lots hit the ${q.limit}-row limit`);
          return keepNewest(rows, extract);
        },
        { stopAt: Math.min(ctx.deadline - BATCH_MARGIN_MS, startedAt + CHARGES_RUN_MS), log: ctx.log, resume: resume ?? undefined },
      );
      return { groups, extract };
    } catch (err) {
      if (!(err instanceof ChargesIncomplete) || err.done === 0) throw err;
      const progress: ChargesProgress = { version: check.version, extract, done: err.done, groups: err.groups };
      throw Object.assign(new Error(err.message), { cursor: { progress } });
    }
  },
  async normalize(raw, ctx) {
    const { rows, extract } = normalizeCharges(raw.groups, bblSet(await ctx.buildings()), raw.extract);
    return {
      rows,
      period: extract ? `Extract of ${extract}` : null,
      thresholds: `past due (due_date before the extract date) >= $${CHARGES_MIN.toLocaleString('en-US')}; latest extract; lots in the building snapshot`,
      note: 'Balance still due to the city as of the extract; a lot with an active payment plan is marked.',
      // Success: the runner saves { version, savedAt }, dropping any resume progress.
      cursor: {},
    };
  },
  validate: (rows) => rows,
};
