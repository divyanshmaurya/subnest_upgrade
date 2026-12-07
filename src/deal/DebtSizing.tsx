import { useState } from 'react';
import { useDeal } from '../state/DealState';
import { DEFAULT_SIZING, sizeLoan } from '../../shared/debt';
import { fmtMoney, fmtMoneyShort, fmtPct, fmtRatio } from '../../shared/format';
import { Button, Card, cx } from '../components/ui';
import { Num } from '../components/Provenance';

function Field({ id, label, value, onChange, step, suffix, scale = 1 }: { id: string; label: string; value: number; onChange: (v: number) => void; step: number; suffix: string; scale?: number }) {
  return (
    <label htmlFor={id} className="block">
      <span className="mb-1 block text-[12px] text-slate-600">{label}</span>
      <span className="flex h-8 items-center rounded-lg border border-slate-300 bg-white pr-2.5 focus-within:border-ink-500 focus-within:ring-2 focus-within:ring-ink-100">
        <input
          id={id}
          type="number"
          inputMode="decimal"
          step={step}
          value={Number((value * scale).toFixed(4))}
          onChange={(e) => {
            const n = Number(e.target.value);
            if (Number.isFinite(n) && n > 0) onChange(n / scale);
          }}
          className="h-full w-full min-w-0 rounded-lg bg-transparent px-2.5 text-[13px] font-semibold text-slate-900 outline-none tnum"
        />
        <span className="text-[12px] text-slate-500">{suffix}</span>
      </span>
    </label>
  );
}

/** How big a loan the deal supports under typical lender tests, and which one binds. */
export function DebtSizing() {
  const d = useDeal();
  const [t, setT] = useState(DEFAULT_SIZING);
  if (!d.metrics) return null;
  const fin = d.financing;
  const r = sizeLoan({ price: d.metrics.price, noi: d.metrics.noi, rate: fin.rate, amortYears: fin.amortYears, ...t });
  const top = r ? Math.max(...r.limits.map((l) => (Number.isFinite(l.loan) ? l.loan : 0))) : 1;
  const current = d.metrics.financing?.loan ?? 0;

  return (
    <Card
      title="Debt sizing"
      subtitle={`The largest loan that passes all three lender tests at ${fmtPct(fin.rate)} ${fin.amortYears ? `with ${fin.amortYears}-year amortization` : 'interest-only'}.`}
    >
      <div className="grid grid-cols-3 gap-2.5">
        <Field id="ds-ltv" label="Max LTV" value={t.maxLtv} scale={100} step={1} suffix="%" onChange={(v) => setT({ ...t, maxLtv: Math.min(v, 0.95) })} />
        <Field id="ds-dscr" label="Min DSCR" value={t.minDscr} step={0.05} suffix="x" onChange={(v) => setT({ ...t, minDscr: v })} />
        <Field id="ds-dy" label="Min debt yield" value={t.minDebtYield} scale={100} step={0.25} suffix="%" onChange={(v) => setT({ ...t, minDebtYield: v })} />
      </div>
      {!r ? (
        <p className="mt-4 text-[13px] text-slate-500">Needs an asking price and a positive NOI.</p>
      ) : (
        <>
          <ul className="mt-4 space-y-2.5" aria-label="Loan allowed by each test">
            {r.limits.map((l) => {
              const binding = l.key === r.binding;
              const pct = Number.isFinite(l.loan) && top > 0 ? (l.loan / top) * 100 : 100;
              return (
                <li key={l.key}>
                  <div className="mb-1 flex items-baseline justify-between gap-2 text-[12.5px]">
                    <span className={cx(binding ? 'font-bold text-slate-900' : 'text-slate-600')}>
                      {l.label}
                      {binding && <span className="ml-1.5 rounded-full bg-brass-100 px-1.5 py-px text-[10.5px] font-bold text-brass-800">Binding</span>}
                    </span>
                    <span className="font-semibold text-slate-900 tnum">
                      <Num prov={{ kind: 'formula', label: `${l.label} limit`, formula: l.formula, calc: fmtMoney(l.loan) }}>{fmtMoneyShort(l.loan)}</Num>
                    </span>
                  </div>
                  <div className="h-2 w-full border-l border-slate-300">
                    <div className={cx('h-full rounded-r-[4px]', binding ? 'bg-brass-500' : 'bg-ink-300')} style={{ width: `${pct}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="mt-4 flex flex-wrap items-end justify-between gap-3 rounded-lg bg-ink-900 px-4 py-3 text-white">
            <div>
              <div className="text-[11px] font-bold tracking-[0.12em] text-ink-300 uppercase">Max loan</div>
              <div className="font-serif text-[24px] leading-tight font-medium tnum">{fmtMoney(r.maxLoan)}</div>
              <div className="text-[12px] text-ink-200 tnum">
                {fmtPct(r.impliedLtv, 1)} LTV · {fmtRatio(r.dscrAtMax)} DSCR · {fmtPct(r.debtYieldAtMax, 1)} debt yield
              </div>
            </div>
            <Button
              size="sm"
              variant="secondary"
              disabled={Math.abs(current - r.maxLoan) < 10_000}
              onClick={() => d.setFinancing({ ...fin, ltv: Math.floor(r.impliedLtv * 1000) / 1000 })}
              title="Set the Financing loan-to-value to the sized loan"
            >
              Use this loan
            </Button>
          </div>
        </>
      )}
    </Card>
  );
}
