/**
 * DCP Housing Database, project-level files `br6q-ssj3` (the current release on NYC Open Data;
 * its version column names the release, e.g. 26Q2.1). Jobs since 2015 that turn a
 * non-residential building into 20 or more homes. The project-level file carries withdrawn jobs
 * as status "9. Withdrawn"; those are inactive and left out. Every other status is kept.
 */
import { parseBbl } from '../addressMatch.js';
import { cityCheck, isoDate, num, str, type SourceAdapter } from './adapter.js';
import type { HousingJob } from './types.js';

export const HOUSING_DATASET = 'br6q-ssj3';
export const HOUSING_SINCE = '2015-01-01';
export const HOUSING_MIN_UNITS = 20;

type Row = Record<string, string | undefined>;

export function normalizeHousing(rows: Row[]): HousingJob[] {
  const out: HousingJob[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const bbl = parseBbl(r.bbl ?? '')?.bbl;
    const job = str(r.job_number);
    if (!bbl || !job || seen.has(job)) continue;
    seen.add(job);
    out.push({
      job,
      bbl,
      address: [str(r.addressnum), str(r.addressst)].filter(Boolean).join(' '),
      jobType: str(r.job_type) ?? '',
      status: str(r.job_status) ?? '',
      occInitial: str(r.occ_init),
      occProposed: str(r.occ_prop),
      unitsInitial: num(r.classainit),
      unitsProposed: num(r.classaprop),
      filed: isoDate(r.datefiled),
      completed: isoDate(r.datecomplt),
    });
  }
  return out.sort((a, b) => (b.filed ?? '').localeCompare(a.filed ?? '') || a.job.localeCompare(b.job));
}

export const housingAdapter: SourceAdapter<HousingJob, { rows: Row[]; version: string | null }> = {
  id: 'housing',
  name: 'Housing Database (conversions to homes)',
  publisher: 'NYC Department of City Planning',
  dataset: HOUSING_DATASET,
  url: `https://data.cityofnewyork.us/d/${HOUSING_DATASET}`,
  check: (ctx) => cityCheck(ctx, HOUSING_DATASET, false),
  async fetch(ctx, check) {
    const rows = await ctx.socrata.queryAll<Row>(
      HOUSING_DATASET,
      {
        select: 'job_number,job_type,job_status,boro,bbl,addressnum,addressst,occ_init,occ_prop,classainit,classaprop,classanet,datefiled,datecomplt,version',
        where:
          `boro='${ctx.borough.number}' AND datefiled>='${HOUSING_SINCE}' AND classanet>=${HOUSING_MIN_UNITS} ` +
          `AND occ_init IS NOT NULL AND occ_init NOT LIKE 'Residential%' AND occ_init!='Empty Site' AND job_status!='9. Withdrawn'`,
        order: ':id',
      },
      { version: check.version },
    );
    return { rows, version: rows[0]?.version ?? null };
  },
  normalize(raw) {
    return {
      rows: normalizeHousing(raw.rows),
      period: raw.version ? `Housing Database ${raw.version}` : null,
      thresholds: `filed since ${HOUSING_SINCE}; initial occupancy not residential and not an empty site; net new Class A homes >= ${HOUSING_MIN_UNITS}; withdrawn jobs left out`,
    };
  },
  validate(rows, ctx) {
    return rows.filter((r) => {
      if (r.unitsProposed != null && r.unitsProposed > 5000) {
        ctx.issue('impossible_units', r.job, `proposed homes ${r.unitsProposed}`);
        return false;
      }
      return true;
    });
  },
};
