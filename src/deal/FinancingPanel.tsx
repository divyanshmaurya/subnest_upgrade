import { useDeal } from '../state/DealState';
import { metricLines } from '../../shared/deal';
import { fmtMoney, fmtMoneyShort, fmtPct, fmtPsf } from '../../shared/format';
import { Card, cx } from '../components/ui';
import { Num } from '../components/Provenance';
import { metricProv } from './provenance';

function PctInput({ label, value, onChange, min, max, step }: { label: string; value: number; onChange: (v: number) => void; min: number; max: number; step: number }) {
  const id = `fin-${label.replace(/\W+/g, '-').toLowerCase()}`;
  return (
    <div>
      <label htmlFor={id} className="mb-1 flex items-center justify-between text-[12px] text-slate-600">
        <span>{label}</span>
        <span className="font-medium text-slate-900 tabular-nums">{(value * 100).toFixed(step < 0.001 ? 2 : 1)}%</span>
      </label>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-slate-900"
      />
    </div>
  );
}

export function FinancingPanel() {
  const d = useDeal();
  if (!d.metrics) return null;
  const fin = d.financing;
  const lines = metricLines(d.metrics, fin);
  const get = (k: string) => lines.find((l) => l.key === k);
  const out = d.metrics.financing;

  return (
    <Card title="Financing" subtitle="Change the loan terms; debt service, DSCR and cash-on-cash recompute.">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <PctInput label="Loan-to-value" value={fin.ltv} min={0} max={0.8} step={0.01} onChange={(v) => d.setFinancing({ ...fin, ltv: v })} />
        <PctInput label="Interest rate" value={fin.rate} min={0.03} max={0.1} step={0.0005} onChange={(v) => d.setFinancing({ ...fin, rate: v })} />
        <div className="sm:col-span-2">
          <span className="mb-1 block text-[12px] text-slate-600">Amortization</span>
          <div className="inline-flex rounded-lg border border-slate-200 p-0.5 text-[12px]" role="radiogroup" aria-label="Amortization">
            {[0, 25, 30].map((y) => (
              <button
                key={y}
                type="button"
                role="radio"
                aria-checked={fin.amortYears === y}
                onClick={() => d.setFinancing({ ...fin, amortYears: y })}
                className={cx('rounded-md px-2.5 py-1 font-medium', fin.amortYears === y ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100')}
              >
                {y === 0 ? 'Interest-only' : `${y} yr`}
              </button>
            ))}
          </div>
        </div>
      </div>

      {out && (
        <dl className="mt-4 grid grid-cols-2 gap-2 2xl:grid-cols-4">
          {(['loan', 'debtService', 'dscr', 'cashOnCash'] as const).map((k) => {
            const l = get(k);
            const warn = k === 'dscr' && out.dscr != null && out.dscr < 1.25;
            return (
              <div key={k} className="rounded-lg border border-slate-200 px-3 py-2">
                <dt className="text-[12px] text-slate-500">{l?.label}</dt>
                <dd className={cx('mt-0.5 text-[16px] font-semibold tabular-nums', warn ? 'text-amber-800' : 'text-slate-900')}>
                  <Num prov={metricProv(l)}>{l?.display}</Num>
                  {warn && <span className="ml-1 text-[11px] font-medium">below 1.25x</span>}
                </dd>
              </div>
            );
          })}
        </dl>
      )}

      <h4 className="mt-5 mb-2 text-[13px] font-semibold text-slate-800">Cap rate at different prices</h4>
      <div className="grid grid-cols-3 gap-2">
        {d.metrics.sensitivity.map((s) => (
          <div key={s.delta} className={cx('rounded-lg border px-3 py-2', s.delta === 0 ? 'border-slate-400 bg-slate-50' : 'border-slate-200')}>
            <div className="text-[12px] text-slate-500">{s.delta === 0 ? 'At asking' : `${s.delta > 0 ? '+' : '−'}${Math.abs(s.delta * 100)}% price`}</div>
            <div className="mt-0.5 text-[16px] font-semibold text-slate-900">
              <Num
                prov={{
                  kind: 'formula',
                  label: `Cap rate at ${fmtMoney(s.price)}`,
                  formula: 'Stated NOI ÷ price',
                  calc: `${fmtMoney(d.metrics!.noi)} ÷ ${fmtMoney(s.price)} = ${fmtPct(s.capRate)}`,
                }}
              >
                {fmtPct(s.capRate)}
              </Num>
            </div>
            <div className="text-[12px] text-slate-500 tabular-nums">
              {fmtMoneyShort(s.price)} · {fmtPsf(s.pricePerSf)}/SF
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}
