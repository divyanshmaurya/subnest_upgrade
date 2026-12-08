import { useState } from 'react';
import type { ListColumn, ListName } from '../../shared/listExport';
import type { RecordSourceId } from '../../shared/records/types';
import { todayInNewYork } from '../../shared/dates';
import { Button } from '../components/ui';
import { useRecords } from './RecordsState';

/** Downloads the rows a list shows, plus a Sources sheet, as SubNest_<list>_<date>.xlsx. */
export function ListExportButton<T>({ list, columns, rows, sources }: { list: ListName; columns: ListColumn<T>[]; rows: T[]; sources: RecordSourceId[] }) {
  const r = useRecords();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const [{ buildXlsx }, { listWorkbook, listFileName }] = await Promise.all([import('../../shared/xlsx'), import('../../shared/listExport')]);
      const day = todayInNewYork();
      const used = (r.manifest?.sources ?? []).filter((s) => (sources as string[]).includes(s.id));
      const bytes = buildXlsx(listWorkbook(list, columns, rows, used, day));
      const blob = new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = listFileName(list, day);
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 2000);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button size="sm" variant="ghost" onClick={() => void run()} loading={busy} disabled={rows.length === 0} title={`The ${rows.length} rows shown, plus a Sources sheet`}>
      <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden="true">
        <path d="M8 2.5v7.5M4.8 7l3.2 3.2L11.2 7M3 12.5h10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      Export to Excel
    </Button>
  );
}
