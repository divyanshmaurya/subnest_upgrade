/**
 * Facade filings `xubg-57si` (latest filing per building and its status: SAFE, SWARMP, UNSAFE
 * or No Report Filed) and DOB ECB violations `6bgk-3dad` (open ones per building: count, how
 * many are CLASS - 1, the most serious class, and the balance due). Snapshot lots only.
 */
import { normalizeBbl } from '../addressMatch.js';
import { bblSet, cityCheck, isoDate, num, str, type SourceAdapter } from './adapter.js';
import type { ChangeItem, FacadeFiling, ViolationSummary } from './types.js';

export const FACADES_DATASET = 'xubg-57si';
export const ECB_DATASET = '6bgk-3dad';

type Row = Record<string, string | undefined>;

export function normalizeFacades(rows: Row[], snapshot: Set<string>): FacadeFiling[] {
  const latest = new Map<string, { f: FacadeFiling; key: string }>();
  for (const r of rows) {
    const bbl = normalizeBbl(r.borough ?? '', r.block ?? '', r.lot ?? '');
    if (!bbl || !snapshot.has(bbl)) continue;
    const filed = isoDate(r.filing_date) ?? isoDate(r.submitted_on);
    const status = str(r.current_status) ?? str(r.filing_status);
    if (!status) continue;
    // Latest by cycle, then filing date, then sequence.
    const key = `${String(num(r.cycle) ?? 0).padStart(3, '0')}|${filed ?? ''}|${String(num(r.sequence_no) ?? 0).padStart(4, '0')}`;
    const prev = latest.get(bbl);
    if (!prev || key > prev.key) latest.set(bbl, { key, f: { bbl, cycle: str(r.cycle), filed, status } });
  }
  return [...latest.values()].map((x) => x.f).sort((a, b) => a.bbl.localeCompare(b.bbl));
}

export const facadesAdapter: SourceAdapter<FacadeFiling, { rows: Row[] }> = {
  id: 'facades',
  name: 'Facade filings (FISP)',
  publisher: 'NYC Department of Buildings',
  dataset: FACADES_DATASET,
  url: `https://data.cityofnewyork.us/d/${FACADES_DATASET}`,
  check: (ctx) => cityCheck(ctx, FACADES_DATASET, true),
  async fetch(ctx, check) {
    const rows = await ctx.socrata.queryAll<Row>(
      FACADES_DATASET,
      {
        select: 'tr6_no,cycle,borough,block,lot,sequence_no,filing_date,submitted_on,current_status,filing_status',
        where: `borough='${ctx.borough.title}'`,
        order: ':id',
      },
      { version: check.version },
    );
    return { rows };
  },
  async normalize(raw, ctx) {
    const rows = normalizeFacades(raw.rows, bblSet(await ctx.buildings()));
    return { rows, period: 'Latest filing per building', thresholds: 'lots in the building snapshot' };
  },
  validate: (rows) => rows,
  changes(prev, next) {
    const old = new Map(prev.map((r) => [r.bbl, `${r.cycle}|${r.filed}|${r.status}`]));
    return next
      .filter((r) => old.get(r.bbl) !== `${r.cycle}|${r.filed}|${r.status}`)
      .map<ChangeItem>((r) => ({ kind: 'facade', bbl: r.bbl, date: r.filed, label: `Facade filing: ${r.status}${r.cycle ? ` (cycle ${r.cycle})` : ''}`, ref: null }));
  },
};

export interface EcbGroup {
  block: string;
  lot: string;
  n: string;
  bal?: string;
  latest?: string;
}

export function normalizeViolations(all: EcbGroup[], class1: EcbGroup[], borough: number, snapshot: Set<string>): ViolationSummary[] {
  const c1 = new Map<string, number>();
  for (const g of class1) {
    const bbl = normalizeBbl(borough, g.block, g.lot);
    if (bbl) c1.set(bbl, (c1.get(bbl) ?? 0) + (num(g.n) ?? 0));
  }
  const out = new Map<string, ViolationSummary>();
  for (const g of all) {
    const bbl = normalizeBbl(borough, g.block, g.lot);
    if (!bbl || !snapshot.has(bbl)) continue;
    const prev = out.get(bbl);
    const latest = isoDate(g.latest);
    // Block/lot can appear with and without zero padding: add them up.
    out.set(bbl, {
      bbl,
      open: (prev?.open ?? 0) + (num(g.n) ?? 0),
      openClass1: c1.get(bbl) ?? 0,
      balanceDue: Math.round(((prev?.balanceDue ?? 0) + (num(g.bal) ?? 0)) * 100) / 100,
      latest: prev?.latest && (!latest || prev.latest > latest) ? prev.latest : latest,
    });
  }
  return [...out.values()].sort((a, b) => a.bbl.localeCompare(b.bbl));
}

export const violationsAdapter: SourceAdapter<ViolationSummary, { all: EcbGroup[]; class1: EcbGroup[] }> = {
  id: 'violations',
  name: 'Open ECB violations',
  publisher: 'NYC Department of Buildings',
  dataset: ECB_DATASET,
  url: `https://data.cityofnewyork.us/d/${ECB_DATASET}`,
  check: (ctx) => cityCheck(ctx, ECB_DATASET, true),
  async fetch(ctx, check) {
    const where = `boro='${ctx.borough.number}' AND ecb_violation_status='ACTIVE'`;
    const all = await ctx.socrata.queryAll<EcbGroup>(
      ECB_DATASET,
      { select: 'block, lot, count(*) as n, sum(balance_due) as bal, max(issue_date) as latest', where, group: 'block, lot', order: 'block, lot' },
      { version: check.version },
    );
    const class1 = await ctx.socrata.queryAll<EcbGroup>(
      ECB_DATASET,
      { select: 'block, lot, count(*) as n', where: `${where} AND severity='CLASS - 1'`, group: 'block, lot', order: 'block, lot' },
      { version: check.version },
    );
    return { all, class1 };
  },
  async normalize(raw, ctx) {
    const rows = normalizeViolations(raw.all, raw.class1, ctx.borough.number, bblSet(await ctx.buildings()));
    return {
      rows,
      period: `Open (ACTIVE) as of ${ctx.now().toISOString().slice(0, 10)}`,
      thresholds: 'ecb_violation_status = ACTIVE; most serious class = CLASS - 1; lots in the building snapshot',
    };
  },
  validate(rows, ctx) {
    for (const r of rows) {
      if (r.balanceDue < 0) {
        ctx.issue('negative_balance', r.bbl, `balance ${r.balanceDue}; stored as 0`);
        r.balanceDue = 0;
      }
    }
    return rows;
  },
};
