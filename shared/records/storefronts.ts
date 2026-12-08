/**
 * Storefronts reported vacant or not `92iy-9c3n`: per building, latest complete reporting year.
 * Each storefront files twice a year (as of 6/30 and 12/31); a building's rows from its latest
 * filing date are counted.
 */
import { parseBbl } from '../addressMatch.js';
import { bblSet, cityCheck, isoDate, str, type SourceAdapter } from './adapter.js';
import type { StorefrontSummary } from './types.js';

export const STOREFRONTS_DATASET = '92iy-9c3n';

type Row = Record<string, string | undefined>;

const NO_ACTIVITY = /NO BUSINESS ACTIVITY/i;

export function normalizeStorefronts(rows: Row[], year: number, snapshot: Set<string>, today: string): StorefrontSummary[] {
  const byBbl = new Map<string, Row[]>();
  for (const r of rows) {
    const bbl = parseBbl(r.bbl ?? r.borough_block_lot ?? '')?.bbl ?? parseBbl(r.borough_block_lot ?? '')?.bbl;
    if (!bbl || !snapshot.has(bbl)) continue;
    const list = byBbl.get(bbl) ?? [];
    list.push(r);
    byBbl.set(bbl, list);
  }
  const out: StorefrontSummary[] = [];
  for (const [bbl, list] of byBbl) {
    const lastDue = list.reduce((m, r) => ((r.filing_due_date ?? '') > m ? (r.filing_due_date ?? '') : m), '');
    const cur = list.filter((r) => (r.filing_due_date ?? '') === lastDue);
    const vacant = cur.filter((r) => /^y/i.test(r.vacant_on_12_31 ?? '') || /^y/i.test(r.vacant_6_30_or_date_sold ?? '')).length;
    const counts = new Map<string, number>();
    for (const r of cur) {
      const a = str(r.primary_business_activity);
      if (a && !NO_ACTIVITY.test(a)) counts.set(a, (counts.get(a) ?? 0) + 1);
    }
    const activities = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 4).map(([a]) => a);
    const exps = cur.map((r) => isoDate(r.expir_dt_of_most_recent_lease)).filter((d): d is string => !!d && d >= today).sort();
    out.push({ bbl, year, storefronts: cur.length, vacant, activities, soonestLeaseExpiration: exps[0] ?? null });
  }
  return out.sort((a, b) => a.bbl.localeCompare(b.bbl));
}

export const storefrontsAdapter: SourceAdapter<StorefrontSummary, { rows: Row[]; year: number }> = {
  id: 'storefronts',
  name: 'Storefront registry',
  publisher: 'NYC Department of Finance',
  dataset: STOREFRONTS_DATASET,
  url: `https://data.cityofnewyork.us/d/${STOREFRONTS_DATASET}`,
  check: (ctx) => cityCheck(ctx, STOREFRONTS_DATASET, true),
  async fetch(ctx, check) {
    const years = await ctx.socrata.query<{ reporting_year: string; n: string }>(
      STOREFRONTS_DATASET,
      { select: 'reporting_year, count(*) as n', where: `borough='${ctx.borough.upper}'`, group: 'reporting_year', order: 'reporting_year DESC', limit: 50 },
      { version: check.version },
    );
    // Latest year with a full filing season (at least half the largest year's count).
    const max = Math.max(0, ...years.map((y) => Number(y.n) || 0));
    const pick = years.find((y) => /^\d{4}$/.test(y.reporting_year) && Number(y.n) >= max / 2);
    if (!pick) return { rows: [], year: 0 };
    const rows = await ctx.socrata.queryAll<Row>(
      STOREFRONTS_DATASET,
      {
        select: 'bbl,borough_block_lot,filing_due_date,vacant_on_12_31,vacant_6_30_or_date_sold,primary_business_activity,expir_dt_of_most_recent_lease',
        where: `borough='${ctx.borough.upper}' AND reporting_year='${pick.reporting_year}'`,
        order: ':id',
      },
      { version: check.version },
    );
    return { rows, year: Number(pick.reporting_year) };
  },
  async normalize(raw, ctx) {
    return {
      rows: normalizeStorefronts(raw.rows, raw.year, bblSet(await ctx.buildings()), ctx.now().toISOString().slice(0, 10)),
      period: raw.year ? `Reporting year ${raw.year}` : null,
      thresholds: 'latest complete reporting year; latest filing per building; lots in the building snapshot; soonest lease expiration not yet past',
    };
  },
  validate: (rows) => rows,
};
