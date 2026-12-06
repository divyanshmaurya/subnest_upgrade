import type { FieldKey, FieldValue, Sourced, RentRollRow } from '../../shared/types';
import { FIELD_DEFS } from '../../shared/types';
import { quoteAppearsIn } from '../../shared/grounding';
import { fmtDate, fmtMoney, fmtPctPoints, fmtSf } from '../../shared/format';
import type { MetricLine } from '../../shared/deal';
import type { Provenance } from '../components/Provenance';

export function fmtFieldValue(key: FieldKey, v: FieldValue | null | undefined): string {
  if (v == null || v === '') return '—';
  const def = FIELD_DEFS.find((d) => d.key === key);
  switch (def?.kind) {
    case 'money':
      return fmtMoney(Number(v));
    case 'sf':
      return fmtSf(Number(v));
    case 'percent':
      return fmtPctPoints(Number(v));
    case 'date':
      return fmtDate(String(v));
    default:
      return String(v);
  }
}

export function fieldProv(key: FieldKey, f: Sourced<FieldValue>, sourceText: string): Provenance {
  const def = FIELD_DEFS.find((d) => d.key === key);
  return {
    kind: 'quote',
    label: def?.label ?? key,
    quote: f.quote,
    confidence: f.confidence,
    found: sourceText && f.quote ? quoteAppearsIn(f.quote, sourceText) : undefined,
    note: f.note,
    editedFrom: f.edited ? fmtFieldValue(key, f.originalValue) : undefined,
  };
}

export function rowProv(r: RentRollRow, sourceText: string): Provenance {
  return {
    kind: 'quote',
    label: `Rent roll · ${r.tenant} (suite ${r.suite})`,
    quote: r.quote,
    confidence: r.confidence,
    found: sourceText && r.quote ? quoteAppearsIn(r.quote, sourceText) : undefined,
    note: r.note,
    editedFrom: r.edited ? 'changed in this row' : undefined,
  };
}

export function metricProv(line: MetricLine | undefined): Provenance {
  if (!line) return { kind: 'text', label: 'Metric', text: 'Not available' };
  return { kind: 'formula', label: line.label, formula: line.formula, calc: line.calc };
}
