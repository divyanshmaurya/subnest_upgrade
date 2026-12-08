/** Tax lien sale lists `9rz4-mjek`: the two latest notice lists, snapshot lots. */
import { normalizeBbl } from '../addressMatch.js';
import { bblSet, cityCheck, isoDate, str, type SourceAdapter } from './adapter.js';
import type { ChangeItem, LienNotice } from './types.js';

export const LIENS_DATASET = '9rz4-mjek';
const LISTS = 2;

type Row = Record<string, string | undefined>;

export function normalizeLiens(rows: Row[], snapshot: Set<string>): LienNotice[] {
  const out: LienNotice[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const bbl = normalizeBbl(r.borough ?? '', r.block ?? '', r.lot ?? '');
    const month = isoDate(r.month);
    if (!bbl || !month || !snapshot.has(bbl)) continue;
    const cycle = str(r.cycle) ?? '';
    const key = `${bbl}|${month}|${cycle}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ bbl, month, cycle, buildingClass: str(r.building_class), waterOnly: /^y/i.test(r.water_debt_only ?? '') });
  }
  return out.sort((a, b) => b.month.localeCompare(a.month) || a.bbl.localeCompare(b.bbl));
}

export const liensAdapter: SourceAdapter<LienNotice, { rows: Row[]; lists: { month: string; cycle: string }[] }> = {
  id: 'liens',
  name: 'Tax lien sale lists',
  publisher: 'NYC Department of Finance',
  dataset: LIENS_DATASET,
  url: `https://data.cityofnewyork.us/d/${LIENS_DATASET}`,
  check: (ctx) => cityCheck(ctx, LIENS_DATASET, true),
  async fetch(ctx, check) {
    const b = ctx.borough.number;
    const lists = (
      await ctx.socrata.query<{ month: string; cycle: string }>(
        LIENS_DATASET,
        { select: 'month, cycle, count(*) as n', where: `borough=${b}`, group: 'month, cycle', order: 'month DESC', limit: LISTS },
        { version: check.version },
      )
    ).slice(0, LISTS);
    const rows = lists.length
      ? await ctx.socrata.queryAll<Row>(
          LIENS_DATASET,
          {
            select: 'month,cycle,borough,block,lot,building_class,water_debt_only',
            where: `borough=${b} AND month IN (${lists.map((l) => `'${l.month}'`).join(',')})`,
            order: ':id',
          },
          { version: check.version },
        )
      : [];
    return { rows, lists };
  },
  async normalize(raw, ctx) {
    return {
      rows: normalizeLiens(raw.rows, bblSet(await ctx.buildings())),
      period: raw.lists.map((l) => `${l.cycle} ${isoDate(l.month)}`).join('; ') || null,
      thresholds: `${LISTS} latest notice lists; lots in the building snapshot`,
      note: 'A lot on a notice list owed the city at the list date; many pay before the sale.',
    };
  },
  validate: (rows) => rows,
  changes(prev, next) {
    const old = new Set(prev.map((r) => `${r.bbl}|${r.month}|${r.cycle}`));
    return next
      .filter((r) => !old.has(`${r.bbl}|${r.month}|${r.cycle}`))
      .map<ChangeItem>((r) => ({ kind: 'lien', bbl: r.bbl, date: r.month, label: `Lien sale list: ${r.cycle}${r.waterOnly ? ' (water debt only)' : ''}`, ref: null }));
  },
};
