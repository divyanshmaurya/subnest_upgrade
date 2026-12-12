// Lender activity from recorded mortgages in the city-records snapshot: lender name as recorded
// (party 2 of a mortgage) by year, with count, total and median size.

import type { RecordedDocument } from './records/types.js';

export interface LenderYear {
  lender: string;
  year: number;
  count: number;
  total: number;
  median: number;
  docIds: string[];
}

export interface LenderSummary {
  lender: string;
  count: number;
  total: number;
  median: number;
  years: LenderYear[];
}

export interface LenderActivity {
  lenders: LenderSummary[];
  /** Earliest and latest recording dates in the rows used. */
  from: string | null;
  to: string | null;
  mortgages: number;
  note: string;
}

const median = (xs: number[]): number => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Collapse spacing and case so the same recorded string groups together. Names are not merged. */
export function lenderKey(name: string): string {
  return name.toUpperCase().replace(/[.,]/g, '').replace(/\s+/g, ' ').trim();
}

/**
 * @param threshold the snapshot's minimum mortgage amount, stated in the note (e.g. 5_000_000).
 */
export function lenderActivity(docs: RecordedDocument[], threshold: number | null = null): LenderActivity {
  // The snapshot has one row per document and lot. A mortgage over several lots is one loan.
  const seen = new Set<string>();
  const morts = docs.filter((d) => {
    if (d.docClass !== 'mortgage' || d.amount == null || d.amount <= 0 || seen.has(d.id)) return false;
    seen.add(d.id);
    return true;
  });
  const cells = new Map<string, { name: string; year: number; amounts: number[]; ids: string[] }>();
  let from: string | null = null;
  let to: string | null = null;
  for (const d of morts) {
    const date = (d.recordedOn ?? d.documentDate)?.slice(0, 10) ?? null;
    if (!date) continue;
    if (!from || date < from) from = date;
    if (!to || date > to) to = date;
    const year = Number(date.slice(0, 4));
    // Each lender named on the document gets the full amount (co-lenders are not split).
    for (const name of new Set(d.party2.map(lenderKey).filter(Boolean))) {
      const k = `${name}|${year}`;
      const c = cells.get(k) ?? { name, year, amounts: [], ids: [] };
      c.amounts.push(d.amount!);
      c.ids.push(d.id);
      cells.set(k, c);
    }
  }
  const by = new Map<string, LenderYear[]>();
  for (const c of cells.values()) {
    const y: LenderYear = {
      lender: c.name,
      year: c.year,
      count: c.amounts.length,
      total: c.amounts.reduce((s, a) => s + a, 0),
      median: median(c.amounts),
      docIds: c.ids,
    };
    by.set(c.name, [...(by.get(c.name) ?? []), y]);
  }
  const lenders: LenderSummary[] = [...by.entries()].map(([lender, years]) => {
    const all = [...cells.values()].filter((c) => c.name === lender).flatMap((c) => c.amounts);
    return {
      lender,
      count: all.length,
      total: all.reduce((s, a) => s + a, 0),
      median: median(all),
      years: years.sort((a, b) => b.year - a.year),
    };
  });
  lenders.sort((a, b) => b.total - a.total || b.count - a.count || a.lender.localeCompare(b.lender));

  const thr = threshold != null ? `$${threshold.toLocaleString('en-US')} or more` : 'above the snapshot threshold';
  const range = from && to ? `recorded ${from} to ${to}` : 'no dated mortgages';
  const note =
    `Mortgages ${thr} in the city-records snapshot, ${range}. Lender is the name as recorded; one lender can appear under several recorded names, and co-lenders on one document are each counted with the full amount. A mortgage over several buildings is counted once.`;
  return { lenders, from, to, mortgages: morts.length, note };
}
