import { useEffect, useMemo, useState } from 'react';
import type { ScoredListing } from '../../shared/marketAnalytics';
import { memoFacts, quickUnderwrite, screeningMemo, type ReturnsCase } from '../../shared/marketUnderwrite';
import { checkNumbersGrounded } from '../../shared/grounding';
import { money, moneyShort, type UnitView } from '../../shared/marketUnits';
import { Badge, Button, StatusIcon, cx } from '../components/ui';
import { MiniMarkdown } from '../components/MiniMarkdown';

const pct = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? '—' : `${(x * 100).toFixed(d)}%`);

function CaseCard({ c, units }: { c: ReturnsCase; units: UnitView }) {
  return (
    <div className="rounded-lg bg-white p-3 ring-1 ring-slate-200">
      <div className="text-[12px] font-bold text-slate-900">{c.name}</div>
      <dl className="tnum mt-2 grid grid-cols-3 gap-2 text-[12px]">
        <div>
          <dt className="text-slate-500">Unlevered IRR</dt>
          <dd className="text-[15px] font-semibold text-slate-900">{pct(c.unleveredIrr)}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Levered IRR</dt>
          <dd className="text-[15px] font-semibold text-slate-900">{pct(c.leveredIrr)}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Equity multiple</dt>
          <dd className="text-[15px] font-semibold text-slate-900">{c.equityMultiple != null ? `${c.equityMultiple.toFixed(2)}x` : '—'}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Year-1 NOI</dt>
          <dd className="font-semibold text-slate-800">{moneyShort(c.noiByYear[0], units)}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Exit value</dt>
          <dd className="font-semibold text-slate-800">{moneyShort(c.exitValue, units)}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Capex</dt>
          <dd className="font-semibold text-slate-800">{moneyShort(c.capex, units)}</dd>
        </div>
      </dl>
      <p className="mt-2 text-[11px] leading-snug text-slate-500">{c.formula}.</p>
    </div>
  );
}

export function UnderwritePanel({
  s,
  units,
  onClose,
  onAddToPipeline,
  inPipeline,
}: {
  s: ScoredListing;
  units: UnitView;
  onClose: () => void;
  onAddToPipeline: () => void;
  inPipeline: boolean;
}) {
  const u = useMemo(() => quickUnderwrite(s), [s]);
  const facts = useMemo(() => memoFacts(s, s.fit, u, units), [s, u, units]);
  const memo = useMemo(() => screeningMemo(s, s.fit, u, facts), [s, u, facts]);
  const grounding = useMemo(() => checkNumbersGrounded(memo, facts), [memo, facts]);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label="Quick underwrite">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-ink-950/40" onClick={onClose} />
      <div className="relative max-h-[94dvh] w-full max-w-[880px] animate-panel-in overflow-y-auto rounded-t-2xl bg-slate-50 shadow-2xl sm:rounded-2xl">
        <header className="sticky top-0 z-10 flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 bg-white px-5 py-4">
          <div className="min-w-0">
            <div className="text-[11px] font-bold tracking-[0.14em] text-brass-600 uppercase">Quick underwrite</div>
            <h3 className="truncate font-serif text-[22px] leading-tight font-medium text-slate-900">{facts.name}</h3>
            <p className="text-[12.5px] text-slate-600">
              {facts.assetClass} · {facts.submarket} · asking {facts.asking}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant={inPipeline ? 'secondary' : 'primary'} size="sm" onClick={onAddToPipeline} disabled={inPipeline}>
              {inPipeline ? 'In pipeline ✓' : 'Add to pipeline'}
            </Button>
            <Button variant="secondary" size="sm" onClick={onClose}>
              Close
            </Button>
          </div>
        </header>

        <div className="grid gap-4 px-5 py-4 lg:grid-cols-[1fr_1.05fr]">
          <div className="space-y-3">
            <div className="rounded-lg bg-white p-3 ring-1 ring-slate-200">
              <div className="text-[12px] font-bold text-slate-900">Pricing</div>
              <dl className="tnum mt-2 grid grid-cols-3 gap-2 text-[12px]">
                <div>
                  <dt className="text-slate-500">Asking</dt>
                  <dd className="font-semibold text-slate-900">{moneyShort(u.price, units)}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">NOI in place</dt>
                  <dd className="font-semibold text-slate-900">{moneyShort(u.noi, units)}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Cap rate</dt>
                  <dd className="font-semibold text-slate-900">{pct(u.capRate, 2)}</dd>
                </div>
              </dl>
            </div>
            {u.note && <div className="rounded-lg bg-white p-3 text-[13px] text-slate-700 ring-1 ring-slate-200">{u.note}</div>}
            {u.sizing && (
              <div className="rounded-lg bg-white p-3 ring-1 ring-slate-200">
                <div className="flex items-baseline justify-between">
                  <div className="text-[12px] font-bold text-slate-900">Debt sizing</div>
                  <span className="text-[11px] text-slate-500">
                    {pct(u.assumptions.rate, 2)}, {u.assumptions.amortYears}-yr amortization
                  </span>
                </div>
                <ul className="mt-2 space-y-1 text-[12px]">
                  {u.sizing.limits.map((l) => (
                    <li key={l.key} className={cx('flex justify-between gap-3', l.key === u.sizing!.binding && 'font-semibold text-slate-900')}>
                      <span>
                        {l.label} <span className="font-normal text-slate-500">· {l.formula}</span>
                      </span>
                      <span className="tnum">
                        {money(l.loan, units)} {l.key === u.sizing!.binding && <Badge tone="brand">binding</Badge>}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="tnum mt-2 text-[12px] text-slate-600">
                  Max loan {moneyShort(u.sizing.maxLoan, units)} · LTV {pct(u.sizing.impliedLtv)} · DSCR {u.sizing.dscrAtMax?.toFixed(2)}x · debt yield {pct(u.sizing.debtYieldAtMax)}
                </p>
              </div>
            )}
            {u.inPlace && <CaseCard c={u.inPlace} units={units} />}
            {u.valueAdd && <CaseCard c={u.valueAdd} units={units} />}
            {u.inPlace && (
              <p className="text-[11.5px] text-slate-500">
                Assumptions: {u.assumptions.holdYears}-year hold, NOI growth {pct(u.assumptions.noiGrowth)}, exit cap {pct((u.exitCapBase ?? 0) + u.assumptions.exitCapSpread, 2)} (the higher of the going-in cap and the comps’ cap, plus {pct(u.assumptions.exitCapSpread, 2)}), closing and selling costs {pct(u.assumptions.closingCosts)} each. The same LTV, DSCR and debt-yield tests as Deal Desk.
              </p>
            )}
          </div>

          <div className="rounded-xl bg-white ring-1 ring-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
              <span className="text-[12.5px] font-bold text-slate-900">Screening memo</span>
              <div className="flex items-center gap-2">
                {grounding.ungrounded.length === 0 ? (
                  <Badge tone="ok" title={`${grounding.checked} numbers checked against the computed values`}>
                    <StatusIcon tone="ok" /> Numbers checked
                  </Badge>
                ) : (
                  <Badge tone="warn" title={grounding.ungrounded.join(', ')}>
                    <StatusIcon tone="warn" /> {grounding.ungrounded.length} unverified
                  </Badge>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    void navigator.clipboard?.writeText(memo).then(() => {
                      setCopied(true);
                      window.setTimeout(() => setCopied(false), 1500);
                    });
                  }}
                >
                  {copied ? 'Copied' : 'Copy'}
                </Button>
              </div>
            </div>
            <div className="max-h-[560px] overflow-y-auto px-4 py-3 text-[13px] leading-relaxed text-slate-700">
              <MiniMarkdown text={memo} />
            </div>
            <p className="border-t border-slate-100 px-4 py-2 text-[11px] text-slate-500">Built from a template using only the computed values; every number is checked against them.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
