import { useMemo, useState } from 'react';
import { useWorkspace, type ApprovalStatus, type WorkspaceUser } from '../state/Workspace';
import { OPEN_STAGES, PIPELINE_STAGES, pipelineTotals, stageSummary, withMetrics, type DealRow, type PipelineStage } from '../../shared/pipeline';
import { dealKind } from '../../shared/pipeline';
import { fmtDate, fmtMoney, fmtMoneyShort, fmtPct, fmtPsf, fmtSf } from '../../shared/format';
import { Badge, Button, Card, PageHeader, StatusIcon, cx } from '../components/ui';
import { Num } from '../components/Provenance';


const APPROVAL_LABEL: Record<ApprovalStatus, { text: string; tone: 'neutral' | 'info' | 'ok' | 'warn' }> = {
  draft: { text: 'Memo draft', tone: 'neutral' },
  submitted: { text: 'Awaiting IC', tone: 'info' },
  approved: { text: 'IC approved', tone: 'ok' },
  changes: { text: 'Changes requested', tone: 'warn' },
};

const STAGE_DOT: Record<PipelineStage, string> = {
  Screening: 'bg-slate-400',
  Underwriting: 'bg-ink-500',
  'IC review': 'bg-brass-500',
  LOI: 'bg-ink-800',
  Closed: 'bg-emerald-600',
  Passed: 'bg-slate-300',
};

import { QuoteComparison } from '../records/QuoteComparison';
import { AddToPortfolioButton } from '../portfolio/AddToPortfolioButton';
import { useRecordsData } from '../records/useRecordsData';

export function Pipeline({ onOpenDeal, onOpenMarket }: { onOpenDeal: () => void; onOpenListing?: () => void; onOpenMarket?: () => void }) {
  const ws = useWorkspace();
  const [view, setView] = useState<'board' | 'table'>('board');
  const [quoteFor, setQuoteFor] = useState<string | null>(null);
  const { data: records } = useRecordsData();
  const qDeal = quoteFor ? ws.deals.find((x) => x.id === quoteFor) ?? null : null;
  const [showClosed, setShowClosed] = useState(false);
  const rows = useMemo(() => ws.deals.map(withMetrics), [ws.deals]);
  const totals = pipelineTotals(ws.deals);
  const summary = stageSummary(ws.deals);
  const stages = showClosed ? PIPELINE_STAGES : OPEN_STAGES;

  const open = (d: DealRow) => {
    if (!d.hasMemo) return;
    ws.requestOpen(d.id);
    onOpenDeal();
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {qDeal && (
        <QuoteComparison
          subject={{ name: qDeal.name, noi: qDeal.noi, value: qDeal.price, existingLoanBalance: null }}
          rates={records?.rates ?? null}
          onClose={() => setQuoteFor(null)}
          onChoose={(c) => {
            ws.saveDeal({ ...qDeal, chosenQuote: { ...c, chosenAt: new Date().toISOString() }, updatedAt: new Date().toISOString() });
            ws.log('pipeline', 'Chose a loan quote', qDeal.name, `${c.lender} · ${Math.round(c.amount).toLocaleString('en-US')} at ${c.rateLabel}`);
            setQuoteFor(null);
          }}
        />
      )}
      <PageHeader
        eyebrow="Acquisitions"
        title="Deal pipeline"
        description="Every opportunity from first look to close. Cap rate and price per SF are computed from each deal’s price, NOI and size; returns come from the Deal Desk model."
        actions={
          <div className="inline-flex rounded-lg bg-white p-0.5 ring-1 ring-slate-200" role="radiogroup" aria-label="Pipeline view">
            {(['board', 'table'] as const).map((v) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={view === v}
                onClick={() => setView(v)}
                className={cx('rounded-md px-3 py-1.5 text-[12.5px] font-semibold capitalize', view === v ? 'bg-ink-800 text-white' : 'text-slate-600 hover:bg-slate-100')}
              >
                {v}
              </button>
            ))}
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Open deals" value={String(totals.openCount)} sub={`${OPEN_STAGES.join(' · ')}`} />
        <Kpi
          label="Open pipeline"
          value={
            <Num prov={{ kind: 'formula', label: 'Open pipeline', formula: 'Sum of asking prices, open stages', calc: `${totals.openCount} deals = ${fmtMoney(totals.openVolume)}` }}>
              {fmtMoneyShort(totals.openVolume)}
            </Num>
          }
          sub="Asking prices"
        />
        <Kpi
          label="Weighted cap rate"
          value={
            <Num prov={{ kind: 'formula', label: 'Price-weighted cap rate', formula: 'Sum of NOI ÷ sum of price, open deals', calc: fmtPct(totals.weightedCap) }}>
              {fmtPct(totals.weightedCap)}
            </Num>
          }
          sub="Open deals, stated NOI"
        />
        <Kpi label="Closed" value={fmtMoneyShort(totals.closedVolume)} sub={`${summary.find((s) => s.stage === "Closed")?.count ?? 0} closed deal(s)`} />
      </div>

      {ws.deals.length === 0 ? (
        <Card>
          <div className="mx-auto max-w-[560px] py-10 text-center">
            <h3 className="font-serif text-[22px] font-medium text-slate-900">Your pipeline is empty</h3>
            <p className="mt-2 text-[14px] leading-relaxed text-slate-600">
              Add a building from Market (Targets, Buildings, Conversions or Debt), import your listings there, or upload an offering memo in Deal Desk and save it with its underwriting.
              Everything you add is shared with your team.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {onOpenMarket && (
                <Button variant="primary" onClick={onOpenMarket}>
                  Find deals in Market
                </Button>
              )}
              <Button onClick={onOpenDeal}>Underwrite a memo</Button>
            </div>
          </div>
        </Card>
      ) : view === 'board' ? (
        <div>
          <div className="mb-2 flex items-center justify-end">
            <label className="flex items-center gap-2 text-[12.5px] text-slate-600">
              <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} className="accent-ink-700" />
              Show closed and passed
            </label>
          </div>
          <div className={cx('grid grid-cols-1 gap-3 sm:grid-cols-2', showClosed ? 'xl:grid-cols-3 2xl:grid-cols-6' : 'xl:grid-cols-4')}>
            {stages.map((stage) => {
              const s = summary.find((x) => x.stage === stage)!;
              const list = rows.filter((d) => d.stage === stage);
              return (
                <section key={stage} aria-label={`${stage}, ${s.count} deals`} className="flex min-w-0 flex-col rounded-xl bg-slate-100/80 p-2 ring-1 ring-slate-200/70">
                  <header className="flex items-baseline justify-between gap-2 px-1.5 pt-1 pb-2">
                    <h3 className="flex items-center gap-2 text-[13px] font-bold text-slate-900">
                      <span className={cx('h-2 w-2 rounded-full', STAGE_DOT[stage])} aria-hidden="true" />
                      {stage}
                      <span className="font-semibold text-slate-400 tnum">{s.count}</span>
                    </h3>
                    <span className="text-[12px] font-semibold text-slate-500 tnum">{s.volume ? fmtMoneyShort(s.volume) : ''}</span>
                  </header>
                  <div className="space-y-2">
                    {list.length === 0 && <p className="rounded-lg border border-dashed border-slate-300 px-3 py-5 text-center text-[12px] text-slate-400">No deals</p>}
                    {list.map((d) => (
                      <DealCard key={d.id} d={d} approval={ws.approvals[d.id]?.status} onOpen={() => open(d)} onStage={(st) => ws.setStage(d.id, st)} onQuotes={() => setQuoteFor(d.id)} members={ws.members} />
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      ) : (
        <Card bodyClassName="p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-[13px]">
              <caption className="sr-only">All deals</caption>
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70">
                  {['Deal', 'Stage', 'Price', 'Cap rate', '$/SF', 'Size', 'Occupancy', 'Levered IRR', 'Owner', 'Updated'].map((h, i) => (
                    <th key={h} className={cx('px-3 py-2.5', i < 2 || i === 8 ? 'text-left' : 'text-right', i === 0 && 'pl-5')}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((d) => (
                  <tr key={d.id} className="border-t border-slate-100 hover:bg-slate-50/60">
                    <td className="py-2.5 pr-3 pl-5">
                      <div className="font-semibold text-slate-900">{d.name}</div>
                      <div className="text-[12px] text-slate-500">
                        {dealKind(d)} · {d.submarket ?? 'Manhattan'} · {d.assetType}
                      </div>
                    </td>
                    <td className="px-3">
                      <StageSelect value={d.stage} onChange={(st) => ws.setStage(d.id, st)} name={d.name} />
                    </td>
                    <td className="px-3 text-right tnum">{fmtMoneyShort(d.price)}</td>
                    <td className="px-3 text-right tnum">{fmtPct(d.capRate)}</td>
                    <td className="px-3 text-right tnum">{fmtPsf(d.pricePerSf)}</td>
                    <td className="px-3 text-right tnum">{fmtSf(d.rsf)}</td>
                    <td className="px-3 text-right tnum">{fmtPct(d.occupancy, 1)}</td>
                    <td className="px-3 text-right tnum">{d.leveredIrr != null ? fmtPct(d.leveredIrr, 1) : <span className="text-slate-400">—</span>}</td>
                    <td className="px-3">{d.owner}</td>
                    <td className="px-3 text-right whitespace-nowrap text-slate-500">{fmtDate(d.updatedAt.slice(0, 10))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      <p className="text-[12px] text-slate-500">
        Deals saved from Deal Desk carry their modeled IRR and reopen with their full underwriting; buildings added from Market link back to their public record. Off-market targets start without a price or NOI.
      </p>
    </div>
  );
}

function Kpi({ label, value, sub }: { label: string; value: React.ReactNode; sub?: string }) {
  return (
    <div className="rounded-xl bg-white px-4 py-3.5 ring-1 ring-slate-200">
      <div className="text-[11px] font-bold tracking-[0.1em] text-slate-500 uppercase">{label}</div>
      <div className="mt-1 font-serif text-[26px] leading-none font-medium text-slate-900 tnum">{value}</div>
      {sub && <div className="mt-1.5 truncate text-[12px] text-slate-500">{sub}</div>}
    </div>
  );
}

function StageSelect({ value, onChange, name }: { value: PipelineStage; onChange: (s: PipelineStage) => void; name: string }) {
  return (
    <select
      aria-label={`Stage for ${name}`}
      value={value}
      onChange={(e) => onChange(e.target.value as PipelineStage)}
      className="h-7 rounded-md border-0 bg-slate-100 py-0 pr-6 pl-2 text-[12px] font-semibold text-slate-700 ring-1 ring-slate-200 focus:ring-2 focus:ring-ink-300"
    >
      {PIPELINE_STAGES.map((s) => (
        <option key={s}>{s}</option>
      ))}
    </select>
  );
}

function DealCard({ d, approval, onOpen, onStage, onQuotes, members }: { d: DealRow; approval?: ApprovalStatus; onOpen: () => void; onStage: (s: PipelineStage) => void; onQuotes: () => void; members: WorkspaceUser[] }) {
  const openable = !!d.hasMemo;
  const owner = members.find((u) => u.name === d.owner);
  return (
    <article className="rounded-lg bg-white p-3 shadow-[0_1px_2px_rgba(28,26,23,0.05)] ring-1 ring-slate-200 transition-shadow hover:shadow-[0_4px_14px_-6px_rgba(28,26,23,0.2)]">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="truncate text-[13.5px] font-bold text-slate-900">{d.name}</h4>
          <p className="truncate text-[12px] text-slate-500">
            {dealKind(d)} · {d.submarket ?? 'Manhattan'} · {d.assetType}
          </p>
        </div>
        {owner && (
          <span title={d.owner} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ink-100 text-[10px] font-bold text-ink-800">
            {owner.initials}
          </span>
        )}
      </div>
      <dl className="mt-2.5 grid grid-cols-3 gap-x-2 text-[12px]">
        <div>
          <dt className="text-slate-500">Price</dt>
          <dd className="font-semibold text-slate-900 tnum">{d.price ? fmtMoneyShort(d.price) : d.source === 'public-record' ? 'Off-market' : '—'}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Cap</dt>
          <dd className="font-semibold text-slate-900 tnum">{fmtPct(d.capRate)}</dd>
        </div>
        <div>
          <dt className="text-slate-500">$/SF</dt>
          <dd className="font-semibold text-slate-900 tnum">{fmtPsf(d.pricePerSf)}</dd>
        </div>
      </dl>
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        {d.leveredIrr != null && (
          <Badge tone="brand" title={d.source === 'market' ? `${d.holdYears}-year hold, from the Market quick underwrite` : `${d.holdYears}-year hold, from the Deal Desk returns model`}>
            {fmtPct(d.leveredIrr, 1)} levered IRR
          </Badge>
        )}
        {approval && approval !== 'draft' && (
          <Badge tone={APPROVAL_LABEL[approval].tone}>
            {approval === 'approved' && <StatusIcon tone="ok" />}
            {APPROVAL_LABEL[approval].text}
          </Badge>
        )}
        {d.occupancy != null && <span className="text-[11.5px] text-slate-500">{fmtPct(d.occupancy, 0)} leased</span>}
      </div>
      {d.bbl && (
        <a href={`/app/market?bbl=${d.bbl}`} className="mt-2 inline-block text-[12px] font-semibold text-ink-700 hover:underline">
          Public record →
        </a>
      )}
      {d.note && <p className="mt-2 text-[12px] leading-snug text-slate-600">{d.note}</p>}
      {d.stage === 'Closed' && (
        <div className="mt-1.5">
          <AddToPortfolioButton deal={d} size="sm" />
        </div>
      )}
      {d.chosenQuote ? (
        <p className="mt-1.5 text-[11.5px] text-slate-600">
          Debt: {d.chosenQuote.lender}, {fmtMoneyShort(d.chosenQuote.amount)} at {d.chosenQuote.rateLabel}{' '}
          <button type="button" onClick={onQuotes} className="font-semibold text-ink-700 hover:underline">Change</button>
        </p>
      ) : (
        <button type="button" onClick={onQuotes} className="mt-1.5 text-[12px] font-semibold text-ink-700 hover:underline">
          Compare loan quotes
        </button>
      )}
      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
        <StageSelect value={d.stage} onChange={onStage} name={d.name} />
        {openable ? (
          <Button size="sm" variant={d.leveredIrr == null ? 'primary' : 'secondary'} onClick={onOpen}>
            {d.leveredIrr == null ? 'Underwrite' : 'Open'}
          </Button>
        ) : (
          <span className="text-[11.5px] text-slate-400">No memo yet</span>
        )}
      </div>
    </article>
  );
}
