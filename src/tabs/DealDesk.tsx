import { useDeal } from '../state/DealState';
import { SourcePanel } from '../deal/SourcePanel';
import { KpiStrip } from '../deal/KpiStrip';
import { CrossChecks } from '../deal/CrossChecks';
import { FieldsTable } from '../deal/FieldsTable';
import { RentRollTable } from '../deal/RentRollTable';
import { ExpirationChart } from '../deal/ExpirationChart';
import { FinancingPanel } from '../deal/FinancingPanel';
import { MemoPanel } from '../deal/MemoPanel';
import { fmtDate } from '../../shared/format';

export function DealDesk() {
  const d = useDeal();
  const name = d.extraction?.fields.propertyName.value;
  return (
    <div className="space-y-4">
      <SourcePanel />
      {d.extraction && d.metrics ? (
        <>
          <div className="flex flex-wrap items-baseline justify-between gap-2 pt-1">
            <h2 className="text-[18px] font-semibold text-slate-900">{name ? String(name) : 'Extracted deal'}</h2>
            <span className="text-[12px] text-slate-500">Rent roll as of {fmtDate(d.metrics.asOf)}</span>
          </div>
          <KpiStrip />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <CrossChecks />
            <ExpirationChart />
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <FieldsTable />
            <FinancingPanel />
          </div>
          <RentRollTable />
          <MemoPanel />
        </>
      ) : (
        <EmptyState />
      )}
    </div>
  );
}

function EmptyState() {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white px-5 py-8 text-center">
      <p className="text-[15px] font-medium text-slate-800">Start with the sample offering memo</p>
      <p className="mx-auto mt-1 max-w-xl text-[13px] text-slate-500">
        A fictional 22-story Midtown South office building with 14 tenants. SubNest extracts the figures with source quotes,
        computes the underwriting metrics in code, and flags anything that doesn’t reconcile.
      </p>
    </div>
  );
}
