/**
 * Building-department job filings, last 24 months, on snapshot lots: DOB NOW `w9ak-ipjd`
 * (job types "Alteration CO" and "ALT-CO - New Building with Existing Elements to Remain", the
 * alterations that change a certificate of occupancy) and the older BIS system `ic3t-wcy2`
 * (job type A1, a major alteration that changes use, egress or occupancy).
 */
import { normalizeBbl, parseBbl } from '../addressMatch.js';
import { cityCheck, isoDate, monthsAgo, num, str, type AdapterContext, type SourceAdapter } from './adapter.js';
import type { Building, ChangeItem, JobFiling } from './types.js';

export const DOB_NOW_DATASET = 'w9ak-ipjd';
export const BIS_DATASET = 'ic3t-wcy2';
export const FILINGS_MONTHS = 24;
export const DOB_NOW_TYPES = ['Alteration CO', 'ALT-CO - New Building with Existing Elements to Remain'];
export const BIS_TYPES = ['A1'];

type Row = Record<string, string | undefined>;

/** BIS occupancy codes that mean homes (permanent residential); J-1/R-1 are hotels and dorms. */
const RESIDENTIAL_OCC = /^(RES|J-?0|J-?2|J-?3|R-?2|R-?3)$/i;
const NON_RES_CLASSES = new Set(['office', 'retail', 'hotel', 'industrial', 'other']);

export function isResidentialOccupancy(code: string | null): boolean {
  return !!code && RESIDENTIAL_OCC.test(code.trim());
}

/**
 * DOB NOW numbers each document of a job (M01234567-I1 initial, -P1/-S1 later documents). Keep
 * one row per job: the initial filing when present, else the earliest document.
 */
export function onePerJob(rows: Row[]): Row[] {
  const best = new Map<string, Row>();
  const rank = (r: Row) => `${/-I1$/i.test(r.job_filing_number ?? '') ? '0' : '1'}|${r.filing_date ?? ''}|${r.job_filing_number ?? ''}`;
  for (const r of rows) {
    const base = (r.job_filing_number ?? '').replace(/-[A-Z]+\d+$/i, '');
    if (!base) continue;
    const prev = best.get(base);
    if (!prev || rank(r) < rank(prev)) best.set(base, r);
  }
  return [...best.values()];
}

export function normalizeDobNow(rows: Row[], byBbl: Map<string, Building>, cutoff: string): JobFiling[] {
  const out: JobFiling[] = [];
  for (const r of onePerJob(rows)) {
    const bbl = parseBbl(r.bbl ?? '')?.bbl ?? normalizeBbl(r.borough ?? '', r.block ?? '', r.lot ?? '');
    const job = str(r.job_filing_number);
    const filed = isoDate(r.filing_date);
    if (!bbl || !job || !byBbl.has(bbl) || !filed || filed < cutoff) continue;
    const before = num(r.existing_dwelling_units) ?? 0;
    const after = num(r.proposed_dwelling_units) ?? 0;
    const b = byBbl.get(bbl)!;
    out.push({
      job,
      bbl,
      system: 'dob_now',
      jobType: str(r.job_type) ?? '',
      status: str(r.filing_status),
      filed,
      description: str(r.job_description)?.slice(0, 280) ?? null,
      proposedUse: after > 0 ? `${after} dwelling unit${after === 1 ? '' : 's'} proposed (${before} existing)` : null,
      conversion: after > 0 && before === 0 && NON_RES_CLASSES.has(b.assetClass),
    });
  }
  return out;
}

export function normalizeBis(rows: Row[], byBbl: Map<string, Building>, cutoff: string): JobFiling[] {
  const out: JobFiling[] = [];
  for (const r of rows) {
    const bbl = parseBbl(r.bbl ?? '')?.bbl ?? normalizeBbl(r.borough ?? '', r.block ?? '', r.lot ?? '');
    const job = str(r.job__);
    const filed = isoDate(r.pre__filing_date);
    if (!bbl || !job || !byBbl.has(bbl) || !filed || filed < cutoff) continue;
    const exOcc = str(r.existing_occupancy);
    const prOcc = str(r.proposed_occupancy);
    const after = num(r.proposed_dwelling_units) ?? 0;
    out.push({
      job,
      bbl,
      system: 'bis',
      jobType: str(r.job_type) ?? '',
      status: str(r.job_status_descrp),
      filed,
      description: str(r.job_description)?.slice(0, 280) ?? null,
      proposedUse: prOcc,
      conversion: !!exOcc && !isResidentialOccupancy(exOcc) && isResidentialOccupancy(prOcc) && after > 0,
    });
  }
  return out;
}

async function fetchFilings(ctx: AdapterContext, version: string) {
  const cutoff = monthsAgo(ctx.now(), FILINGS_MONTHS);
  const dobNow = await ctx.socrata.queryAll<Row>(
    DOB_NOW_DATASET,
    {
      select: 'job_filing_number,filing_status,borough,block,lot,bbl,job_type,filing_date,job_description,existing_dwelling_units,proposed_dwelling_units',
      where: `borough='${ctx.borough.title}' AND filing_date>='${cutoff}' AND job_type IN (${DOB_NOW_TYPES.map((t) => `'${t}'`).join(',')})`,
      order: ':id',
    },
    { version },
  );
  // BIS stores dates as MM/DD/YYYY text, so filter by year suffix here and by date locally.
  const years: number[] = [];
  for (let y = Number(cutoff.slice(0, 4)); y <= ctx.now().getUTCFullYear(); y++) years.push(y);
  const bis = await ctx.socrata.queryAll<Row>(
    BIS_DATASET,
    {
      select: 'job__,doc__,borough,block,lot,bbl,job_type,job_status_descrp,pre__filing_date,job_description,existing_occupancy,proposed_occupancy,existing_dwelling_units,proposed_dwelling_units',
      where: `borough='${ctx.borough.upper}' AND doc__='01' AND job_type IN (${BIS_TYPES.map((t) => `'${t}'`).join(',')}) AND (${years.map((y) => `pre__filing_date LIKE '%/${y}'`).join(' OR ')})`,
      order: ':id',
    },
    { version },
  );
  return { dobNow, bis, cutoff };
}

export const filingsAdapter: SourceAdapter<JobFiling, { dobNow: Row[]; bis: Row[]; cutoff: string }> = {
  id: 'filings',
  name: 'Job filings (DOB NOW and BIS)',
  publisher: 'NYC Department of Buildings',
  dataset: `${DOB_NOW_DATASET},${BIS_DATASET}`,
  url: `https://data.cityofnewyork.us/d/${DOB_NOW_DATASET}`,
  check: (ctx) => cityCheck(ctx, DOB_NOW_DATASET, true),
  fetch: (ctx, check) => fetchFilings(ctx, check.version),
  async normalize(raw, ctx) {
    const byBbl = new Map((await ctx.buildings()).map((b) => [b.bbl, b]));
    const rows = [...normalizeDobNow(raw.dobNow, byBbl, raw.cutoff), ...normalizeBis(raw.bis, byBbl, raw.cutoff)].sort(
      (a, b) => (b.filed ?? '').localeCompare(a.filed ?? '') || a.job.localeCompare(b.job),
    );
    return {
      rows,
      period: `Filed ${raw.cutoff} to ${ctx.now().toISOString().slice(0, 10)}`,
      thresholds: `last ${FILINGS_MONTHS} months; DOB NOW job types ${DOB_NOW_TYPES.join(' / ')}; BIS job type A1; lots in the building snapshot. Conversion = no existing homes (DOB NOW units, or non-residential BIS occupancy) and homes proposed, on a non-residential building`,
    };
  },
  validate: (rows) => rows,
  changes(prev, next) {
    const old = new Set(prev.map((r) => r.job));
    return next
      .filter((r) => !old.has(r.job))
      .map<ChangeItem>((r) => ({ kind: 'filing', bbl: r.bbl, date: r.filed, label: `${r.jobType}${r.conversion ? ' (conversion to homes)' : ''}`, ref: r.job }));
  },
};
