import { useDeal } from '../state/DealState';
import { SourcePanel } from '../deal/SourcePanel';
import { PropertyHeader } from '../deal/PropertyHeader';
import { CrossChecks } from '../deal/CrossChecks';
import { FieldsTable } from '../deal/FieldsTable';
import { RentRollTable } from '../deal/RentRollTable';
import { ExpirationChart } from '../deal/ExpirationChart';
import { FinancingPanel } from '../deal/FinancingPanel';
import { MemoPanel } from '../deal/MemoPanel';
import { Eyebrow, PageHeader } from '../components/ui';
import { SAFEGUARDS } from '../components/HowItWorks';

export function DealDesk() {
  const d = useDeal();
  const loaded = !!(d.extraction && d.metrics);
  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        eyebrow="Acquisitions"
        title="Deal Desk"
        description="Underwrite an offering memo: each figure is extracted with its source quote, every metric is computed in code, and anything that doesn’t reconcile is flagged."
      />
      {loaded ? (
        <>
          <SourcePanel />
          <PropertyHeader />
          <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-2">
            <CrossChecks />
            <ExpirationChart />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-2">
            <FieldsTable />
            <FinancingPanel />
          </div>
          <RentRollTable />
          <MemoPanel />
        </>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
          <div className="min-w-0">
            <SourcePanel />
          </div>
          <Safeguards />
        </div>
      )}
    </div>
  );
}

/** Shown before a memo is loaded: what the sample is and how the figures are kept honest. */
function Safeguards() {
  return (
    <aside className="rounded-xl bg-ink-900 px-5 py-5 text-white shadow-[0_1px_2px_rgba(12,23,41,0.2)] sm:px-6 sm:py-6">
      <Eyebrow className="text-brass-300">How the figures are kept honest</Eyebrow>
      <p className="mt-2 text-[13.5px] leading-relaxed text-ink-100">
        The sample is a fictional 22-story Midtown South office building with 14 tenants and one figure that doesn’t reconcile.
      </p>
      <ol className="mt-5 space-y-4 border-t border-white/10 pt-5">
        {SAFEGUARDS.map((s, i) => (
          <li key={s.title} className="flex gap-3.5">
            <span className="font-serif text-[20px] leading-none font-semibold text-brass-300 tnum">{i + 1}</span>
            <div>
              <h3 className="text-[14px] font-semibold text-white">{s.title}</h3>
              <p className="mt-1 text-[12.5px] leading-relaxed text-ink-200">{s.short}</p>
            </div>
          </li>
        ))}
      </ol>
    </aside>
  );
}
