import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { listFileName, listWorkbook, MISSING, type ListColumn } from '../shared/listExport';
import type { ManifestSource } from '../shared/records/types';
import { buildXlsx } from '../shared/xlsx';

type Row = { address: string; sf: number | null; score: number };
const columns: ListColumn<Row>[] = [
  { header: 'Address', value: (r) => r.address },
  { header: 'Gross SF', value: (r) => r.sf, fmt: 'int' },
  { header: 'Score', value: (r) => r.score, fmt: 'int' },
];
const rows: Row[] = Array.from({ length: 37 }, (_, i) => ({ address: `${i + 1} TEST STREET`, sf: i % 5 === 0 ? null : 100_000 + i, score: i }));
const source = { id: 'pluto', name: 'Buildings (PLUTO)', publisher: 'City planning', dataset: 'x', url: 'https://example.org/pluto', file: 'buildings.json', state: 'loaded', note: null, publisherUpdated: '2026-11-23T00:00:00Z', lastCheck: null, lastFetch: '2026-12-08T06:00:00Z', period: 'PLUTO 26v3', rows: 10887, thresholds: null, changes: '' } as ManifestSource;

describe('list export', () => {
  it('names the file SubNest_<list>_<YYYY-MM-DD>.xlsx', () => {
    expect(listFileName('Targets', '2026-12-08')).toBe('SubNest_Targets_2026-12-08.xlsx');
  });

  it('writes one row per row shown, plus the header, and a Sources sheet', () => {
    const [list, sources] = listWorkbook('Buildings', columns, rows, [source], '2026-12-08');
    expect(list.name).toBe('Buildings');
    expect(list.rows).toHaveLength(rows.length + 1);
    expect(sources.name).toBe('Sources');
    expect(sources.rows.some((r) => r.some((c) => c === 'Buildings (PLUTO)'))).toBe(true);
    // A missing fact is spelled out, never zero.
    expect(list.rows[1][1]).toBe(MISSING);
    expect(list.rows[2][1]).toEqual({ v: 100_001, fmt: 'int' });
  });

  it('the .xlsx file holds the same row count', () => {
    const files = unzipSync(buildXlsx(listWorkbook('Debt', columns, rows, [source], '2026-12-08')));
    const sheet1 = strFromU8(files['xl/worksheets/sheet1.xml']);
    expect(sheet1.match(/<row /g)?.length).toBe(rows.length + 1);
    expect(strFromU8(files['xl/workbook.xml'])).toContain('name="Sources"');
  });
});
