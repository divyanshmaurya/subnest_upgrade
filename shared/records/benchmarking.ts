/** Local Law 84 energy benchmarking `5zyy-y8am`: three latest report years, snapshot lots. */
import { parseBbl } from '../addressMatch.js';
import { bblSet, cityCheck, int, num, pickColumn, str, type SourceAdapter } from './adapter.js';
import type { BuildingReport } from './types.js';

export const BENCHMARKING_DATASET = '5zyy-y8am';
const YEARS = 3;

type Row = Record<string, string | undefined>;

/** Column names read from the dataset metadata (they have changed between years before). */
export interface BenchmarkColumns {
  bbl: string;
  gfa: string | null;
  emissions: string | null;
}

export function benchmarkColumns(columns: string[]): BenchmarkColumns {
  return {
    bbl: pickColumn(columns, ['nyc_borough_block_and_lot', 'bbl_10_digits', 'bbl']) ?? 'nyc_borough_block_and_lot',
    gfa: pickColumn(columns, ['property_gfa_self_reported', 'property_gfa_calculated_1', 'property_gfa_calculated', 'dof_gross_floor_area']),
    emissions: pickColumn(columns, ['total_location_based_ghg', 'total_ghg_emissions_metric_tons_co2e', 'net_emissions_metric_tons']),
  };
}

/** The BBL field can hold several lots ("1012340001; 1012340002"). */
export function splitBbls(v: string | undefined): string[] {
  if (!v) return [];
  const out = new Set<string>();
  for (const part of v.split(/[;,&\s]+/)) {
    const p = parseBbl(part.trim());
    if (p) out.add(p.bbl);
  }
  return [...out];
}

export function normalizeBenchmarking(rows: Row[], cols: BenchmarkColumns, snapshot: Set<string>): BuildingReport[] {
  const best = new Map<string, BuildingReport>();
  for (const r of rows) {
    const year = int(r.report_year);
    if (!year) continue;
    const rep = {
      occupancy: num(r.occupancy),
      reportedGfa: cols.gfa ? num(r[cols.gfa]) : null,
      largestUse: str(r.largest_property_use_type),
      energyStar: num(r.energy_star_score),
      siteEui: num(r.site_eui_kbtu_ft),
      emissions: cols.emissions ? num(r[cols.emissions]) : null,
    };
    for (const bbl of splitBbls(r[cols.bbl])) {
      if (!snapshot.has(bbl)) continue;
      const key = `${bbl}|${year}`;
      const prev = best.get(key);
      // Several reports can name the same lot (campus, parent/child properties): keep the largest.
      if (!prev || (rep.reportedGfa ?? 0) > (prev.reportedGfa ?? 0)) best.set(key, { bbl, year, ...rep });
    }
  }
  return [...best.values()].sort((a, b) => a.bbl.localeCompare(b.bbl) || b.year - a.year);
}

export const benchmarkingAdapter: SourceAdapter<BuildingReport, { rows: Row[]; cols: BenchmarkColumns; years: number[] }> = {
  id: 'benchmarking',
  name: 'Energy benchmarking (Local Law 84)',
  publisher: 'NYC Department of Buildings / Mayor’s Office of Climate & Environmental Justice',
  dataset: BENCHMARKING_DATASET,
  url: `https://data.cityofnewyork.us/d/${BENCHMARKING_DATASET}`,
  check: (ctx) => cityCheck(ctx, BENCHMARKING_DATASET, true),
  async fetch(ctx, check) {
    const meta = await ctx.socrata.metadata(BENCHMARKING_DATASET);
    const cols = benchmarkColumns(meta.columns);
    const yrs = await ctx.socrata.query<{ report_year: string }>(
      BENCHMARKING_DATASET,
      { select: 'report_year, count(*) as n', group: 'report_year', order: 'report_year DESC', limit: 20 },
      { version: check.version },
    );
    const years = yrs.map((y) => Number(y.report_year)).filter(Number.isFinite).slice(0, YEARS);
    const select = [
      'report_year', cols.bbl, 'occupancy', 'largest_property_use_type', 'energy_star_score', 'site_eui_kbtu_ft',
      cols.gfa, cols.emissions,
    ].filter(Boolean).join(',');
    const rows = await ctx.socrata.queryAll<Row>(
      BENCHMARKING_DATASET,
      {
        select,
        where: `report_year IN (${years.map((y) => `${y}`).join(',')}) AND starts_with(${cols.bbl}, '${ctx.borough.number}')`,
        order: ':id',
      },
      { version: check.version },
    );
    return { rows, cols, years };
  },
  async normalize(raw, ctx) {
    const rows = normalizeBenchmarking(raw.rows, raw.cols, bblSet(await ctx.buildings()));
    return {
      rows,
      period: `Report years ${[...raw.years].sort().join(', ')}`,
      thresholds: `three latest report years; lots in the building snapshot; floor area = ${raw.cols.gfa}; emissions = ${raw.cols.emissions} (metric tons CO2e)`,
      note: 'Self-reported by owners. Occupancy is percent of gross floor area occupied (0–100).',
    };
  },
  validate(rows, ctx) {
    for (const r of rows) {
      if (r.occupancy != null && (r.occupancy < 0 || r.occupancy > 100)) {
        ctx.issue('impossible_occupancy', `${r.bbl}/${r.year}`, `occupancy ${r.occupancy}; stored as unknown`);
        r.occupancy = null;
      }
      if (r.energyStar != null && (r.energyStar < 1 || r.energyStar > 100)) {
        ctx.issue('impossible_energy_star', `${r.bbl}/${r.year}`, `score ${r.energyStar}; stored as unknown`);
        r.energyStar = null;
      }
      if (r.reportedGfa != null && r.reportedGfa <= 1) {
        ctx.issue('impossible_floor_area', `${r.bbl}/${r.year}`, `floor area ${r.reportedGfa}; stored as unknown`);
        r.reportedGfa = null;
      }
      if (r.siteEui != null && r.siteEui < 0) r.siteEui = null;
      if (r.emissions != null && r.emissions < 0) r.emissions = null;
    }
    return rows;
  },
};
