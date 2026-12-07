import { useState } from 'react';
import { useDeal } from '../state/DealState';
import { strField } from '../../shared/deal';
import { todayInNewYork } from '../../shared/dates';
import { Button } from '../components/ui';
import { useWorkspace } from '../state/Workspace';

/** Downloads the underwriting as an Excel workbook, built in the browser. */
export function ExportButton() {
  const d = useDeal();
  const ws = useWorkspace();
  const [busy, setBusy] = useState(false);
  if (!d.extraction || !d.metrics) return null;

  const run = async () => {
    if (!d.extraction || !d.metrics) return;
    setBusy(true);
    try {
      const [{ buildXlsx }, { dealWorkbook, workbookFileName }] = await Promise.all([import('../../shared/xlsx'), import('../../shared/dealWorkbook')]);
      const bytes = buildXlsx(
        dealWorkbook({
          extraction: d.extraction,
          metrics: d.metrics,
          financing: d.financing,
          review: d.review,
          returns: d.returns,
          sourceLabel: d.sourceLabel,
          generatedOn: todayInNewYork(),
        }),
      );
      const blob = new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = workbookFileName(strField(d.extraction.fields.propertyName));
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 2000);
      ws.log('export', 'Exported underwriting', strField(d.extraction.fields.propertyName) ?? 'Untitled deal', `${a.download} (5 sheets)`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button size="sm" onClick={() => void run()} loading={busy} title="Summary, extracted fields with quotes, rent roll, cash flow and sensitivity">
      <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden="true">
        <path d="M8 2.5v7.5M4.8 7l3.2 3.2L11.2 7M3 12.5h10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      Export to Excel
    </Button>
  );
}
