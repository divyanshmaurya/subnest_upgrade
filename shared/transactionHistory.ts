/**
 * A building's history as ownership periods: who bought it, when and for how much, what they
 * borrowed while they held it, and when and for how much they sold. Built from every recorded
 * deed and mortgage-class document on the lot (ACRIS, back to the 1960s for many lots).
 */
import { docDate } from './appraisal.js';
import type { RecordedDocument } from './records/types.js';

/** Deeds below this are transfers without a real price ($0, $10, a nominal amount). */
export const NOMINAL_PRICE = 10_000;
const DAY = 86_400_000;

export interface PeriodEnd {
  date: string;
  price: number | null;
  ref: string;
  parties: string[];
}

export interface OwnershipPeriod {
  owners: string[];
  /** Null for the time before the first recorded deed. */
  from: PeriodEnd | null;
  /** Null while the owner still holds it. */
  to: PeriodEnd | null;
  years: number | null;
  /** Sale price ÷ purchase price − 1, when both are real prices. */
  change: number | null;
  /** Compound yearly change over the hold. */
  annual: number | null;
  /** Mortgages, assignments and satisfactions recorded while this owner held it. */
  financing: RecordedDocument[];
}

export interface History {
  periods: OwnershipPeriod[];
  firstRecord: string | null;
  sales: number;
}

const price = (d: RecordedDocument) => (d.amount != null && d.amount >= NOMINAL_PRICE ? d.amount : null);

export function ownershipHistory(docs: RecordedDocument[], now: string): History {
  const seen = new Set<string>();
  const uniq = docs.filter((d) => !seen.has(d.id) && (seen.add(d.id), true));
  const deeds = uniq.filter((d) => d.docClass === 'deed' && docDate(d)).sort((a, b) => docDate(a).localeCompare(docDate(b)) || a.id.localeCompare(b.id));
  const money = uniq.filter((d) => d.docClass === 'mortgage' || d.docClass === 'assignment' || d.docClass === 'satisfaction');
  const today = now.slice(0, 10);
  const periods: OwnershipPeriod[] = [];
  const within = (from: string | null, to: string | null) =>
    money
      .filter((d) => {
        const t = docDate(d);
        return !!t && (!from || t >= from) && (!to || t < to);
      })
      .sort((a, b) => docDate(b).localeCompare(docDate(a)));
  if (deeds.length) {
    const first = deeds[0];
    const before = within(null, docDate(first));
    if (before.length) periods.push({ owners: first.party1, from: null, to: { date: docDate(first), price: price(first), ref: first.id, parties: first.party2 }, years: null, change: null, annual: null, financing: before });
  }
  deeds.forEach((d, i) => {
    const next = deeds[i + 1];
    const from: PeriodEnd = { date: docDate(d), price: price(d), ref: d.id, parties: d.party1 };
    const to: PeriodEnd | null = next ? { date: docDate(next), price: price(next), ref: next.id, parties: next.party2 } : null;
    const end = to?.date ?? today;
    const years = Math.round(((Date.parse(end) - Date.parse(from.date)) / (365.25 * DAY)) * 10) / 10;
    const change = to && from.price && to.price ? to.price / from.price - 1 : null;
    const annual = change != null && years >= 1 ? Math.pow(1 + change, 1 / years) - 1 : null;
    periods.push({ owners: d.party2, from, to, years, change, annual, financing: within(from.date, to?.date ?? null) });
  });
  if (!deeds.length && money.length) periods.push({ owners: [], from: null, to: null, years: null, change: null, annual: null, financing: within(null, null) });
  const dates = uniq.map(docDate).filter(Boolean).sort();
  return { periods: periods.reverse(), firstRecord: dates[0] ?? null, sales: deeds.filter((d) => price(d) != null).length };
}
