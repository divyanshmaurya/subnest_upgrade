/**
 * The firm's own setups: income and expenses it has for buildings, by year, pasted from a
 * spreadsheet. Private to the workspace. They feed the income appraisal (they win over SEC
 * figures) and the formula's calibration report.
 *
 * Accepted: comma- or tab-separated rows with a header. Columns (any order, case ignored):
 *   address or bbl, year, revenue (or income, egi), expenses (or opex), occupancy (optional), note (optional)
 * Money may carry $ and commas, or k / m. Occupancy is a percent (95) or a fraction (0.95).
 */
import { matchAddress, type AddressIndex } from './addressMatch.js';
import type { FirmSetup } from './appraisal.js';
import { toNumber } from './normalize.js';
import type { Building } from './records/types.js';

export const MATCH_MIN_SCORE = 0.8;

type Col = 'address' | 'bbl' | 'year' | 'revenue' | 'expenses' | 'occupancy' | 'note';

const HEADERS: [Col, RegExp][] = [
  ['bbl', /^bbl$/],
  ['address', /^(address|building|property|street)/],
  ['year', /^(year|fiscal year|fy)/],
  ['revenue', /^(revenue|income|gross income|egi|effective gross|total income|total revenue)/],
  ['expenses', /^(expense|expenses|opex|operating expenses|total expenses)/],
  ['occupancy', /^(occupancy|occ|leased)/],
  ['note', /^(note|notes|comment|source)/],
];

/** Split one CSV or TSV line, honoring double quotes. */
export function splitLine(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

export interface SetupParse {
  rows: FirmSetup[];
  errors: { line: number; message: string }[];
}

export function parseSetups(text: string, index: AddressIndex, byBbl: Map<string, Building>): SetupParse {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const errors: SetupParse['errors'] = [];
  if (!lines.length) return { rows: [], errors: [{ line: 0, message: 'Nothing pasted.' }] };
  const sep = lines[0].includes('\t') ? '\t' : ',';
  const head = splitLine(lines[0], sep).map((h) => h.toLowerCase().trim());
  const col = new Map<Col, number>();
  head.forEach((h, i) => {
    const hit = HEADERS.find(([, re]) => re.test(h));
    if (hit && !col.has(hit[0])) col.set(hit[0], i);
  });
  const missing: string[] = (['year', 'revenue', 'expenses'] as Col[]).filter((c) => !col.has(c));
  if (!col.has('address') && !col.has('bbl')) missing.unshift('address or bbl');
  if (missing.length) return { rows: [], errors: [{ line: 1, message: `The header row needs: ${missing.join(', ')}.` }] };
  const rows = new Map<string, FirmSetup>();
  lines.slice(1).forEach((line, k) => {
    const n = k + 2;
    const cells = splitLine(line, sep);
    const get = (c: Col) => (col.has(c) ? (cells[col.get(c)!] ?? '').trim() : '');
    let bbl: string | null = null;
    // A BBL is accepted in either column.
    const rawBbl = (get('bbl') || (/^[\d\s-]{10,14}$/.test(get('address')) ? get('address') : '')).replace(/\D/g, '');
    if (rawBbl.length === 10 && byBbl.has(rawBbl)) bbl = rawBbl;
    else if (get('address')) {
      const m = matchAddress(index, get('address'));
      if (m && m.score >= MATCH_MIN_SCORE) bbl = m.bbl;
    }
    if (!bbl) {
      errors.push({ line: n, message: `"${get('address') || get('bbl')}" is not a building in the Manhattan snapshot.` });
      return;
    }
    const year = Number(get('year').replace(/\D/g, '').slice(0, 4));
    if (!(year >= 1970 && year <= 2100)) {
      errors.push({ line: n, message: `Year "${get('year')}" is not a year.` });
      return;
    }
    const revenue = toNumber(get('revenue'));
    const expenses = toNumber(get('expenses'));
    if (revenue == null || expenses == null || revenue < 0 || expenses < 0) {
      errors.push({ line: n, message: 'Revenue and expenses must be amounts of 0 or more.' });
      return;
    }
    let occupancy = get('occupancy') ? toNumber(get('occupancy').replace('%', '')) : null;
    if (occupancy != null && occupancy <= 1) occupancy *= 100;
    if (occupancy != null && (occupancy < 0 || occupancy > 100)) {
      errors.push({ line: n, message: `Occupancy "${get('occupancy')}" is not between 0 and 100%.` });
      return;
    }
    rows.set(`${bbl}-${year}`, { id: `${bbl}-${year}`, bbl, address: byBbl.get(bbl)!.address, year, revenue, expenses, occupancy, note: get('note').slice(0, 200) });
  });
  return { rows: [...rows.values()], errors };
}

/** A stored setup read back: anything malformed is dropped. */
export function normalizeSetup(raw: unknown): FirmSetup | null {
  const o = raw as Partial<FirmSetup> | null;
  if (!o || typeof o !== 'object') return null;
  if (typeof o.bbl !== 'string' || !/^\d{10}$/.test(o.bbl)) return null;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const year = num(o.year);
  const revenue = num(o.revenue);
  const expenses = num(o.expenses);
  if (year == null || revenue == null || expenses == null) return null;
  return { id: typeof o.id === 'string' ? o.id : `${o.bbl}-${year}`, bbl: o.bbl, address: typeof o.address === 'string' ? o.address : o.bbl, year, revenue, expenses, occupancy: num(o.occupancy), note: typeof o.note === 'string' ? o.note : '' };
}
