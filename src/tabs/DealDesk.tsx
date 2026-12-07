import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useWorkspace } from '../state/Workspace';
import { dealFromDesk } from '../../shared/pipeline';
import { strField } from '../../shared/deal';
import { useDeal } from '../state/DealState';
import { SourcePanel } from '../deal/SourcePanel';
import { PropertyHeader } from '../deal/PropertyHeader';
import { CrossChecks } from '../deal/CrossChecks';
import { FieldsTable } from '../deal/FieldsTable';
import { RentRollTable } from '../deal/RentRollTable';
import { ExpirationChart } from '../deal/ExpirationChart';
import { FinancingPanel } from '../deal/FinancingPanel';
import { DebtSizing } from '../deal/DebtSizing';
import { MemoPanel } from '../deal/MemoPanel';
import { ReturnsView } from '../deal/ReturnsPanel';
import { StackingPlan } from '../deal/StackingPlan';
import { ExportButton } from '../deal/ExportButton';
import { Button, Eyebrow, PageHeader, cx } from '../components/ui';
import { SAFEGUARDS } from '../components/HowItWorks';

export function DealDesk() {
  const d = useDeal();
  const ws = useWorkspace();
  const loaded = !!(d.extraction && d.metrics);
  const seen = useRef(ws.openRequest);
  // "Underwrite" on the Pipeline's sample deal loads the sample memo here.
  useEffect(() => {
    if (ws.openRequest === seen.current) return;
    seen.current = ws.openRequest;
    if (d.extractStatus === 'working') return;
    const name = d.extraction ? strField(d.extraction.fields.propertyName) : null;
    if (!d.extraction || !/calloway/i.test(name ?? '')) void d.loadSample();
  }, [ws.openRequest, d]);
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
          <DealViews />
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

const VIEWS = [
  { key: 'overview', label: 'Overview' },
  { key: 'rentroll', label: 'Rent roll' },
  { key: 'returns', label: 'Returns' },
  { key: 'memo', label: 'Investment memo' },
] as const;
type ViewKey = (typeof VIEWS)[number]['key'];

/** The loaded deal, split into views so each stays short. */
function DealViews() {
  const [view, setView] = useState<ViewKey>('overview');
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: KeyboardEvent, i: number) => {
    const n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? VIEWS.length - 1 : null;
    if (n == null) return;
    e.preventDefault();
    const j = (n + VIEWS.length) % VIEWS.length;
    setView(VIEWS[j].key);
    refs.current[j]?.focus();
  };
  return (
    <div className="space-y-4 sm:space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-slate-200">
        <div role="tablist" aria-label="Deal views" className="-mb-px flex max-w-full overflow-x-auto">
          {VIEWS.map((v, i) => {
            const active = v.key === view;
            return (
              <button
                key={v.key}
                ref={(el) => {
                  refs.current[i] = el;
                }}
                id={`deal-view-${v.key}`}
                role="tab"
                type="button"
                aria-selected={active}
                aria-controls={`deal-panel-${v.key}`}
                tabIndex={active ? 0 : -1}
                onClick={() => setView(v.key)}
                onKeyDown={(e) => onKey(e, i)}
                className={cx(
                  'shrink-0 border-b-2 px-3 pt-1 pb-2.5 text-[13.5px] font-medium whitespace-nowrap transition-colors first:pl-0.5',
                  active ? 'border-brass-500 text-slate-900' : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800',
                )}
              >
                {v.label}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2 pb-2">
          <SaveToPipeline />
          <ExportButton />
        </div>
      </div>
      <div role="tabpanel" id={`deal-panel-${view}`} aria-labelledby={`deal-view-${view}`} className="space-y-4 sm:space-y-5">
        {view === 'overview' && (
          <>
            <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-2">
              <CrossChecks />
              <ExpirationChart />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-2">
              <FieldsTable />
              <div className="min-w-0 space-y-4 sm:space-y-5">
                <FinancingPanel />
                <DebtSizing />
              </div>
            </div>
          </>
        )}
        {view === 'rentroll' && (
          <>
            <StackingPlan />
            <RentRollTable />
          </>
        )}
        {view === 'returns' && <ReturnsView />}
        {view === 'memo' && <MemoPanel />}
      </div>
    </div>
  );
}

/** Adds or refreshes this deal in the pipeline with its modeled IRR. */
function SaveToPipeline() {
  const d = useDeal();
  const ws = useWorkspace();
  const [saved, setSaved] = useState(false);
  if (!d.extraction || !d.metrics) return null;
  const save = () => {
    if (!d.extraction || !d.metrics) return;
    const deal = dealFromDesk(d.extraction, d.metrics, d.returns, {
      owner: ws.user.name,
      now: new Date().toISOString(),
      sampleMemo: /sample/i.test(d.sourceLabel),
    });
    const existed = ws.deals.some((x) => x.id === deal.id);
    ws.saveDeal(deal);
    ws.log('pipeline', existed ? 'Updated pipeline deal' : 'Added to pipeline', deal.name, deal.leveredIrr != null ? `Levered IRR ${(deal.leveredIrr * 100).toFixed(1)}% over ${deal.holdYears} years` : 'No returns yet');
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1800);
  };
  return (
    <Button size="sm" onClick={save} title="Save the price, NOI, size, occupancy and modeled IRR to the deal pipeline">
      {saved ? 'Saved to pipeline' : 'Save to pipeline'}
    </Button>
  );
}

/** Shown before a memo is loaded: what the sample is and how the figures are kept honest. */
function Safeguards() {
  return (
    <aside className="rounded-xl bg-ink-900 px-5 py-5 text-white shadow-[0_1px_2px_rgba(13,32,26,0.2)] sm:px-6 sm:py-6">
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
