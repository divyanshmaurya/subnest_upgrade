// Turn raw model JSON into well-typed values. The model is asked for a strict schema, but
// nothing it returns is trusted: numbers, dates and enums are coerced or dropped here.

import { FIELD_DEFS, type Confidence, type FieldValue, type InquiryExtraction, type MemoExtraction, type RentRollRow, type Sourced } from './types.js';
import { isIsoDate } from './dates.js';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);

export function toNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (!s || /^(n\/?a|none|null|—|-|–)$/i.test(s)) return null;
  const m = /^\(?-?\$?\s*([\d,]*\.?\d+)\s*(%|k|m|mm|million|b|billion)?\)?$/i.exec(s.replace(/\s+/g, ' '));
  if (!m) return null;
  let n = Number(m[1].replace(/,/g, ''));
  const unit = (m[2] ?? '').toLowerCase();
  if (unit === 'k') n *= 1e3;
  else if (unit === 'm' || unit === 'mm' || unit === 'million') n *= 1e6;
  else if (unit === 'b' || unit === 'billion') n *= 1e9;
  if (s.startsWith('(') || s.startsWith('-')) n = -n;
  return Number.isFinite(n) ? n : null;
}

/** Accepts YYYY-MM-DD, MM/DD/YYYY or M/D/YY; returns ISO or null. */
export function toIsoDate(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (isIsoDate(s)) return s;
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(s);
  if (us) {
    const yy = us[3].length === 2 ? 2000 + Number(us[3]) : Number(us[3]);
    const iso = `${yy}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}`;
    return isIsoDate(iso) ? iso : null;
  }
  const ym = /^(\d{4})-(\d{2})$/.exec(s);
  if (ym) return `${ym[1]}-${ym[2]}-01`;
  return null;
}

export function toConfidence(v: unknown): Confidence {
  return v === 'high' ? 'high' : 'low';
}

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : v == null ? '' : String(v);
}

export function toSourced<T extends FieldValue>(raw: unknown, coerce: (v: unknown) => T | null): Sourced<T> {
  if (!isObj(raw)) return { value: null, quote: '', confidence: 'low', note: 'Not returned by the extractor' };
  const value = coerce(raw.value);
  const out: Sourced<T> = { value, quote: str(raw.quote), confidence: toConfidence(raw.confidence) };
  const note = str(raw.note);
  if (note) out.note = note;
  if (value == null) out.confidence = 'low';
  return out;
}

const textValue = (v: unknown): string | null => {
  const s = str(v);
  return s ? s : null;
};

export function normalizeMemoExtraction(raw: unknown): MemoExtraction {
  const root = isObj(raw) ? raw : {};
  const rawFields = isObj(root.fields) ? root.fields : {};
  const fields = {} as MemoExtraction['fields'];
  for (const def of FIELD_DEFS) {
    const r = rawFields[def.key];
    let coerce: (v: unknown) => FieldValue | null;
    switch (def.kind) {
      case 'int':
      case 'money':
      case 'sf':
      case 'percent':
        coerce = toNumber;
        break;
      case 'date':
        coerce = toIsoDate;
        break;
      default:
        coerce = textValue;
    }
    const s = toSourced<FieldValue>(r, coerce);
    // Occupancy written as a ratio (0.95) -> percent points (95)
    if (def.kind === 'percent' && typeof s.value === 'number' && s.value > 0 && s.value <= 1) s.value = s.value * 100;
    fields[def.key] = s;
  }
  const rows = Array.isArray(root.rentRoll) ? root.rentRoll : [];
  const rentRoll: RentRollRow[] = rows.filter(isObj).map((r, i) => {
    const tenant = str(r.tenant) || 'Unknown';
    const vacant = r.vacant === true || /^vacant\b/i.test(tenant) || /^available\b/i.test(tenant);
    const row: RentRollRow = {
      id: `rr-${i + 1}`,
      suite: str(r.suite),
      floor: str(r.floor),
      tenant: vacant ? 'Vacant' : tenant,
      vacant,
      sf: toNumber(r.sf),
      rentPsf: vacant ? null : toNumber(r.rentPsf),
      leaseStart: vacant ? null : toIsoDate(r.leaseStart),
      leaseEnd: vacant ? null : toIsoDate(r.leaseEnd),
      quote: str(r.quote),
      confidence: toConfidence(r.confidence),
    };
    const note = str(r.note);
    if (note) row.note = note;
    return row;
  });
  return { fields, rentRoll };
}

// ------------------------------------------------------------ inquiries

const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  es: 'Spanish',
  zh: 'Mandarin Chinese',
  fr: 'French',
  pt: 'Portuguese',
  de: 'German',
  it: 'Italian',
  ja: 'Japanese',
  ko: 'Korean',
};

export function normalizeInquiryExtraction(raw: unknown): InquiryExtraction {
  const r = isObj(raw) ? raw : {};
  const lang = isObj(r.language) ? r.language : {};
  const code = (str(lang.code) || 'en').toLowerCase().slice(0, 5);
  const unit = str(r.budgetUnit);
  const isSpam = r.isSpam === true;
  const ex: InquiryExtraction = {
    language: { code, name: str(lang.name) || LANGUAGE_NAMES[code.slice(0, 2)] || code },
    isSpam,
    summary: str(r.summary),
    contactName: toSourced<string>(r.contactName, textValue),
    company: toSourced<string>(r.company, textValue),
    industry: toSourced<string>(r.industry, textValue),
    headcount: toSourced<number>(r.headcount, toNumber),
    sfMin: toSourced<number>(r.sfMin, toNumber),
    sfMax: toSourced<number>(r.sfMax, toNumber),
    budgetAmount: toSourced<number>(r.budgetAmount, toNumber),
    budgetUnit: unit === 'psf_year' || unit === 'per_year' || unit === 'per_month' ? unit : null,
    moveInDate: toSourced<string>(r.moveInDate, toIsoDate),
    termYears: toSourced<number>(r.termYears, toNumber),
    brokerRepresented: r.brokerRepresented === true,
  };
  if (isSpam) ex.spamReason = str(r.spamReason) || 'Not a space requirement';
  if (ex.budgetAmount.value != null && !ex.budgetUnit) ex.budgetUnit = 'psf_year';
  return ex;
}
