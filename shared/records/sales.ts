/**
 * Annualized sales `w2pb-icbu`: sales of $1M or more since 2019 on snapshot lots, no $0
 * transfers, and no co-op or condo unit sales (a co-op apartment shares the building's lot). Where ACRIS holds the same sale (a deed on the lot within 120 days with an amount
 * within 1%), the ACRIS document id is noted; the ACRIS document stays the primary record.
 */
import { parseBbl } from '../addressMatch.js';
import { bblSet, cityCheck, isoDate, num, pos, str, type SourceAdapter } from './adapter.js';
import type { RecordedDocument, RecordedSale } from './types.js';

export const SALES_DATASET = 'w2pb-icbu';
export const SALES_MIN = 1_000_000;
export const SALES_SINCE = '2019-01-01';

type Row = Record<string, string | undefined>;

const DAY = 86_400_000;

export function matchAcris(sale: { bbl: string; price: number; date: string }, deedsByBbl: Map<string, RecordedDocument[]>): string | null {
  const t = Date.parse(sale.date);
  for (const d of deedsByBbl.get(sale.bbl) ?? []) {
    const when = d.documentDate ?? d.recordedOn;
    if (!when || d.amount == null) continue;
    if (Math.abs(Date.parse(when) - t) <= 120 * DAY && Math.abs(d.amount - sale.price) <= sale.price * 0.01) return d.id;
  }
  return null;
}

export function normalizeSales(rows: Row[], snapshot: Set<string>, docs: RecordedDocument[]): RecordedSale[] {
  const deeds = new Map<string, RecordedDocument[]>();
  for (const d of docs) {
    if (d.docClass !== 'deed') continue;
    const list = deeds.get(d.bbl) ?? [];
    list.push(d);
    deeds.set(d.bbl, list);
  }
  const out: RecordedSale[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const bbl = parseBbl(r.bbl ?? '')?.bbl;
    const price = num(r.sale_price);
    const date = isoDate(r.sale_date);
    if (!bbl || !snapshot.has(bbl) || price == null || price < SALES_MIN || !date) continue;
    // Co-op apartments share the building's lot: a unit sale is not a sale of the building.
    if (str(r.apartment_number) || /COOPS|CONDO/i.test(r.building_class_category ?? '')) continue;
    const key = `${bbl}|${date}|${price}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      bbl,
      address: str(r.address) ?? '',
      price,
      date,
      grossSf: pos(r.gross_square_feet),
      buildingClass: str(r.building_class_at_time_of),
      source: 'annualized_sales',
      acrisMatch: matchAcris({ bbl, price, date }, deeds),
    });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || a.bbl.localeCompare(b.bbl));
}

export const salesAdapter: SourceAdapter<RecordedSale, { rows: Row[] }> = {
  id: 'sales',
  name: 'Annualized sales',
  publisher: 'NYC Department of Finance',
  dataset: SALES_DATASET,
  url: `https://data.cityofnewyork.us/d/${SALES_DATASET}`,
  check: (ctx) => cityCheck(ctx, SALES_DATASET, true),
  async fetch(ctx, check) {
    const rows = await ctx.socrata.queryAll<Row>(
      SALES_DATASET,
      {
        select: 'bbl,address,apartment_number,building_class_category,gross_square_feet,building_class_at_time_of,sale_price,sale_date',
        where: `borough='${ctx.borough.number}' AND sale_price>=${SALES_MIN} AND sale_date>='${SALES_SINCE}'`,
        order: ':id',
      },
      { version: check.version },
    );
    return { rows };
  },
  async normalize(raw, ctx) {
    const docs = (await ctx.rowsOf<RecordedDocument>('acris')) ?? [];
    const rows = normalizeSales(raw.rows, bblSet(await ctx.buildings()), docs);
    const last = rows[0]?.date ?? null;
    return {
      rows,
      period: `Sales ${SALES_SINCE} to ${last ?? 'latest'}`,
      thresholds: `sale price >= $${SALES_MIN.toLocaleString('en-US')} since ${SALES_SINCE}; lots in the building snapshot; co-op and condo unit sales left out; ACRIS match = deed on the lot within 120 days and 1% of the price`,
    };
  },
  validate: (rows) => rows,
};
