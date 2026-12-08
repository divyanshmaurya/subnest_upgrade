// The SQL side of the data-access layer: Postgres compiled to WebAssembly (PGlite), loaded
// only when the Data page first needs it, with the schema in db/schema.sql and the public records
// (shared/recordsSql.ts) loaded on top.
// Nothing here talks to a network: the engine and the data ship with the app.

import { useSyncExternalStore } from 'react';
import type { PGlite } from '@electric-sql/pglite';
import schemaSql from '../../db/schema.sql?raw';
import { scoresToSql } from '../../shared/marketSql';
import type { ScoredListing } from '../../shared/marketAnalytics';
import type { MarketId } from '../../shared/marketTypes';

export type EngineStatus = 'idle' | 'loading' | 'ready' | 'error';

interface EngineState {
  status: EngineStatus;
  loadMs: number | null;
  error: string | null;
}

let state: EngineState = { status: 'idle', loadMs: null, error: null };
const listeners = new Set<() => void>();
function set(s: Partial<EngineState>) {
  state = { ...state, ...s };
  listeners.forEach((l) => l());
}

export function useEngineStatus(): EngineState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

let dbPromise: Promise<PGlite> | null = null;
/** Serializes writes (score refreshes) and reads so a query never sees a half-written table. */
let queue: Promise<unknown> = Promise.resolve();

export function getEngine(): Promise<PGlite> {
  if (!dbPromise) {
    set({ status: 'loading' });
    const t0 = performance.now();
    dbPromise = (async () => {
      const { PGlite } = await import('@electric-sql/pglite');
      const db = await PGlite.create();
      await db.exec(schemaSql);
      // Only the schema: the public records load on top (loadRecordsIntoEngine). No sample rows.
      set({ status: 'ready', loadMs: Math.round(performance.now() - t0) });
      return db;
    })().catch((e: unknown) => {
      set({ status: 'error', error: e instanceof Error ? e.message : 'The SQL engine did not load' });
      dbPromise = null;
      throw e;
    });
  }
  return dbPromise;
}

function enqueue<T>(fn: (db: PGlite) => Promise<T>): Promise<T> {
  const run = queue.then(() => getEngine()).then(fn);
  queue = run.catch(() => undefined);
  return run;
}

const lastScores = new Map<MarketId, ScoredListing[]>();

/** Rewrites listing_scores for a market (after the buy box changes). */
export function writeScores(marketId: MarketId, scored: ScoredListing[]): Promise<void> {
  if (lastScores.get(marketId) === scored) return Promise.resolve();
  lastScores.set(marketId, scored);
  return enqueue(async (db) => {
    await db.exec(scoresToSql(marketId, scored));
  });
}

export interface QueryResult {
  columns: string[];
  rows: Record<string, unknown>[];
  ms: number;
}

/** Runs one parameterized query inside a read-only transaction that is always rolled back. */
export function runQuery(sql: string, params: unknown[] = []): Promise<QueryResult> {
  return enqueue(async (db) => {
    const t0 = performance.now();
    let out: QueryResult = { columns: [], rows: [], ms: 0 };
    await db.transaction(async (tx) => {
      await tx.exec('SET TRANSACTION READ ONLY');
      const r = await tx.query<Record<string, unknown>>(sql, params);
      out = { columns: r.fields.map((f) => f.name), rows: r.rows, ms: Math.round(performance.now() - t0) };
      await tx.rollback();
    });
    return out;
  });
}

let recordsLoaded: Promise<void> | null = null;
let recordsState: 'idle' | 'loading' | 'ready' | 'error' = 'idle';
export const recordsEngineState = () => recordsState;

/** Loads the public records into the browser's Postgres once, the first time a page needs them. */
export function loadRecordsIntoEngine(sql: () => string): Promise<void> {
  if (!recordsLoaded) {
    recordsState = 'loading';
    recordsLoaded = enqueue(async (db) => {
      await db.exec(sql());
      recordsState = 'ready';
      listeners.forEach((l) => l());
    }).catch((e: unknown) => {
      recordsState = 'error';
      recordsLoaded = null;
      throw e;
    });
  }
  return recordsLoaded;
}
