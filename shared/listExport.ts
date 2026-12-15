/**
 * Export a list screen (Targets, Buildings, Conversions, Debt) to Excel: the rows on screen in a
 * first sheet, and a Sources sheet naming every dataset behind them with its dates. Built in the
 * browser with shared/xlsx.ts. A missing fact is written as "Not in the public record", never 0.
 */
import type { ManifestSource } from './records/types.js';
import type { Cell, NumFmt, Sheet } from './xlsx.js';

export const MISSING = 'Not in the public record';

export interface ListColumn<T> {
  header: string;
  value: (row: T) => string | number | null | undefined;
  fmt?: NumFmt;
  width?: number;
}

export type ListName = 'Targets' | 'Buildings' | 'Conversions' | 'Debt' | 'Call list' | 'Owners' | 'Lenders' | 'Recent sellers';

export function listFileName(list: ListName, day: string): string {
  return `SubNest_${list.replace(/\s+/g, '-')}_${day.slice(0, 10)}.xlsx`;
}

export function listWorkbook<T>(list: ListName, columns: ListColumn<T>[], rows: T[], sources: ManifestSource[], generatedOn: string, note?: string): Sheet[] {
  const cell = (c: ListColumn<T>, r: T): Cell => {
    const v = c.value(r);
    if (v == null || v === '' || (typeof v === 'number' && !Number.isFinite(v))) return MISSING;
    return typeof v === 'number' ? { v, fmt: c.fmt ?? 'general' } : v;
  };
  const listSheet: Sheet = {
    name: list,
    rows: [columns.map((c) => ({ v: c.header, bold: true })), ...rows.map((r) => columns.map((c) => cell(c, r)))],
    widths: columns.map((c) => c.width ?? 16),
    freezeRows: 1,
  };
  const sourcesSheet: Sheet = {
    name: 'Sources',
    rows: [
      [{ v: `SubNest · ${list} · exported ${generatedOn}`, title: true }],
      [note ?? `${rows.length} rows, as shown on screen. Public records as published, with their source and date.`],
      [],
      ['Dataset', 'Publisher', 'Updated by publisher', 'Last fetched', 'Period', 'Rows in the source', 'Thresholds', 'Link'].map((v) => ({ v, bold: true })),
      ...sources.map((s) => [s.name, s.publisher, s.publisherUpdated?.slice(0, 10) ?? MISSING, s.lastFetch?.slice(0, 10) ?? MISSING, s.period ?? '', { v: s.rows, fmt: 'int' as const }, s.thresholds ?? '', s.url]),
    ],
    widths: [34, 30, 16, 14, 30, 12, 60, 50],
  };
  return [listSheet, sourcesSheet];
}
