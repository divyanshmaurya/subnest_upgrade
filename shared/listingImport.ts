// Listings a firm adds by hand or imports (CSV, or rows pasted from Excel). No listings are
// bundled: no open source publishes them. Each row is matched to a building with the address
// matcher; unmatched rows are returned for the user to fix. Workspace data, never public record.

import { matchAddress, type AddressIndex } from './addressMatch.js';
import { toIsoDate, toNumber } from './normalize.js';

export interface ListingInput {
  address: string;
  askingPrice: number | null;
  listedOn: string | null;
  sourceUrl: string | null;
  note: string | null;
}

export interface ParsedListing extends ListingInput {
  row: number;
  bbl: string | null;
  matchScore: number | null;
  errors: string[];
}

const HEADERS: Record<keyof ListingInput, RegExp> = {
  address: /address|property|building/i,
  askingPrice: /ask|price/i,
  listedOn: /date|listed/i,
  sourceUrl: /url|link|source/i,
  note: /note|comment|broker/i,
};

/** Splits one CSV line, honouring double quotes. Tabs win when present (pasted from Excel). */
export function splitRow(line: string): string[] {
  if (line.includes('\t')) return line.split('\t').map((c) => c.trim());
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
    else if (ch === ',') {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

export function parseListings(text: string, index: AddressIndex): ParsedListing[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length === 0) return [];
  const head = splitRow(lines[0]);
  const col: Partial<Record<keyof ListingInput, number>> = {};
  head.forEach((h, i) => {
    for (const k of Object.keys(HEADERS) as (keyof ListingInput)[]) if (col[k] == null && HEADERS[k].test(h)) col[k] = i;
  });
  const hasHeader = col.address != null;
  if (!hasHeader) {
    // No header: address, asking price, date, link.
    Object.assign(col, { address: 0, askingPrice: 1, listedOn: 2, sourceUrl: 3, note: 4 });
  }
  return lines.slice(hasHeader ? 1 : 0).map((line, i) => {
    const c = splitRow(line);
    const get = (k: keyof ListingInput) => (col[k] != null ? (c[col[k]!] ?? '').trim() : '');
    const address = get('address');
    const price = toNumber(get('askingPrice'));
    const listedOn = get('listedOn') ? toIsoDate(get('listedOn')) : null;
    const url = get('sourceUrl');
    const errors: string[] = [];
    if (!address) errors.push('No address');
    if (get('askingPrice') && (price == null || price <= 0)) errors.push(`Asking price "${get('askingPrice')}" is not a number`);
    if (get('listedOn') && !listedOn) errors.push(`Date "${get('listedOn')}" was not understood`);
    if (url && !/^https?:\/\//i.test(url)) errors.push('The link must start with http:// or https://');
    const m = address ? matchAddress(index, address) : null;
    if (address && !m) errors.push('Not matched to a building in the snapshot (Manhattan, 20,000 gross SF or more)');
    return {
      row: i + (hasHeader ? 2 : 1),
      address,
      askingPrice: price != null && price > 0 ? price : null,
      listedOn,
      sourceUrl: url && /^https?:\/\//i.test(url) ? url : null,
      note: get('note') || null,
      bbl: m?.bbl ?? null,
      matchScore: m?.score ?? null,
      errors,
    };
  });
}

/** Median price per gross SF of recorded sales, for "asking per SF against recorded sales". */
export function medianPpsf(sales: { price: number; grossSf: number | null }[]): { median: number; n: number } | null {
  const v = sales.filter((s) => s.grossSf && s.grossSf > 0 && s.price > 0).map((s) => s.price / s.grossSf!).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
  return { median: m, n: v.length };
}
