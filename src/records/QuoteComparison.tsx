import { useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_TERMS } from '../../shared/marketDebt';
import { compareQuotes, type LoanQuote, type RateIndex } from '../../shared/loanQuotes';
import { fmtMoneyShort, fmtPct } from '../../shared/format';
import type { MarketRates } from '../../shared/records/types';
import { Badge, Button, Card, Note, cx } from '../components/ui';

const blank = (n: number): LoanQuote => ({ id: `q${n}`, lender: `Lender ${n}`, amount: 0, rateType: 'floating', index: 'sofr', spread: 0.025, ioMonths: 24, amortYears: 30, termYears: 5, origFeePct: 0.01, exitFeePct: 0, reserves: 0 });

export interface QuoteSubject {
  name: string;
  noi: number | null;
  value: number | null;
  existingLoanBalance: number | null;
}

/** Two to five lender quotes on one deal or asset, ranked. Choosing one hands it back to be saved. */
export function QuoteComparison({ subject, rates, onClose, onChoose }: { subject: QuoteSubject; rates: MarketRates | null; onClose: () => void; onChoose: (c: { lender: string; amount: number; rateLabel: string; allInRate: number | null }) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);
  const [quotes, setQuotes] = useState<LoanQuote[]>([blank(1), blank(2)]);
  const [noi, setNoi] = useState(subject.noi != null ? String(Math.round(subject.noi)) : '');
  const [value, setValue] = useState(subject.value != null ? String(Math.round(subject.value)) : '');
  const [existing, setExisting] = useState(subject.existingLoanBalance != null ? String(Math.round(subject.existingLoanBalance)) : '');
  const num = (s: string) => {
    const n = Number(s.replace(/[$,\s]/g, ''));
    return s.trim() && Number.isFinite(n) ? n : null;
  };
  const out = useMemo(() => compareQuotes(quotes.filter((q) => q.amount > 0), { noi: num(noi), value: num(value), existingLoanBalance: num(existing), rates }), [quotes, noi, value, existing, rates]);
  const set = (i: number, patch: Partial<LoanQuote>) => setQuotes((qs) => qs.map((q, j) => (j === i ? { ...q, ...patch } : q)));
  const box = 'h-8 w-full rounded-md px-2 text-[12.5px] ring-1 ring-slate-300 tnum';
  const pctIn = (v: number | undefined, on: (n: number) => void) => <input type="number" step="any" className={box} value={v != null ? Math.round(v * 10000) / 100 : ''} onChange={(e) => on(Number(e.target.value) / 100)} />;
  const idxLabel = (k: RateIndex) => {
    const r = rates?.[k];
    return `${k === 'sofr' ? 'SOFR' : k === 't5' ? '5-yr Treasury' : '10-yr Treasury'}${r ? ` ${(r.rate * 100).toFixed(2)}% (${r.date})` : ' (not loaded)'}`;
  };

  return (
    <div className="fixed inset-0 z-[70] flex justify-end" role="dialog" aria-modal="true" aria-label={`Compare loan quotes, ${subject.name}`}>
      <button type="button" aria-label="Close" className="absolute inset-0 bg-ink-950/30" onClick={onClose} />
      <div ref={ref} tabIndex={-1} className="relative h-full w-full max-w-[900px] overflow-y-auto bg-slate-50 shadow-2xl outline-none">
        <header className="sticky top-0 z-10 flex items-start gap-3 border-b border-slate-200 bg-white px-4 py-3">
          <div className="min-w-0 flex-1">
            <h3 className="text-[16px] font-bold text-slate-900">Compare loan quotes</h3>
            <p className="text-[12px] text-slate-500">{subject.name} · sizing tests: {Math.round(DEFAULT_TERMS.maxLtv * 100)}% LTV, {DEFAULT_TERMS.minDscr.toFixed(2)}x DSCR, {(DEFAULT_TERMS.minDebtYield * 100).toFixed(1)}% debt yield</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Close">
            ✕
          </button>
        </header>
        <div className="space-y-3 p-3 sm:p-4">
          <Card title="The property">
            <div className="grid gap-3 sm:grid-cols-3 text-[12.5px]">
              {(
                [
                  ['NOI ($ a year)', noi, setNoi],
                  ['Value or price ($)', value, setValue],
                  ['Existing loan balance ($)', existing, setExisting],
                ] as const
              ).map(([l, v, s]) => (
                <label key={l} className="block">
                  <span className="font-medium text-slate-700">{l}</span>
                  <input value={v} onChange={(e) => s(e.target.value)} inputMode="decimal" className={cx(box, 'mt-1')} />
                </label>
              ))}
            </div>
          </Card>
          <Card title="Quotes" subtitle="Rates in percent. A floating quote uses the latest published index unless you type one." bodyClassName="px-0 py-0">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-[12px]">
                <thead className="bg-slate-50 text-left text-[10.5px] text-slate-500 uppercase">
                  <tr>
                    {['Lender', 'Amount ($)', 'Rate', 'Fixed % / spread %', 'IO months', 'Amort yrs', 'Term yrs', 'Orig fee %', 'Exit fee %', 'Reserves ($)', ''].map((h) => (
                      <th key={h} className="px-2 py-1.5 font-medium">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {quotes.map((q, i) => (
                    <tr key={q.id} className="border-t border-slate-100">
                      <td className="px-2 py-1"><input aria-label="Lender" className={box} value={q.lender} onChange={(e) => set(i, { lender: e.target.value })} /></td>
                      <td className="px-2 py-1"><input aria-label="Amount" type="number" className={box} value={q.amount || ''} onChange={(e) => set(i, { amount: Number(e.target.value) })} /></td>
                      <td className="px-2 py-1">
                        <select aria-label="Rate type" className={box} value={q.rateType === 'fixed' ? 'fixed' : q.index} onChange={(e) => (e.target.value === 'fixed' ? set(i, { rateType: 'fixed', fixedRate: q.fixedRate ?? 0.065 }) : set(i, { rateType: 'floating', index: e.target.value as RateIndex }))}>
                          <option value="fixed">Fixed</option>
                          {(['sofr', 't5', 't10'] as RateIndex[]).map((k) => (
                            <option key={k} value={k}>{idxLabel(k)} +</option>
                          ))}
                        </select>
                      </td>
                      <td className="px-2 py-1">{q.rateType === 'fixed' ? pctIn(q.fixedRate, (n) => set(i, { fixedRate: n })) : pctIn(q.spread, (n) => set(i, { spread: n }))}</td>
                      <td className="px-2 py-1"><input type="number" className={box} value={q.ioMonths} onChange={(e) => set(i, { ioMonths: Number(e.target.value) })} /></td>
                      <td className="px-2 py-1"><input type="number" className={box} value={q.amortYears} onChange={(e) => set(i, { amortYears: Number(e.target.value) })} /></td>
                      <td className="px-2 py-1"><input type="number" className={box} value={q.termYears} onChange={(e) => set(i, { termYears: Number(e.target.value) })} /></td>
                      <td className="px-2 py-1">{pctIn(q.origFeePct, (n) => set(i, { origFeePct: n }))}</td>
                      <td className="px-2 py-1">{pctIn(q.exitFeePct, (n) => set(i, { exitFeePct: n }))}</td>
                      <td className="px-2 py-1"><input type="number" className={box} value={q.reserves || ''} onChange={(e) => set(i, { reserves: Number(e.target.value) })} /></td>
                      <td className="px-2 py-1">{quotes.length > 2 && <button type="button" className="text-slate-400 hover:text-rose-700" aria-label={`Remove ${q.lender}`} onClick={() => setQuotes((qs) => qs.filter((_, j) => j !== i))}>✕</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {quotes.length < 5 && (
              <button type="button" className="m-2 text-[12.5px] font-semibold text-ink-700 hover:underline" onClick={() => setQuotes((qs) => [...qs, blank(qs.length + 1)])}>
                + Add a quote
              </button>
            )}
          </Card>
          {out.warnings.map((w) => <Note key={w} tone="warn">{w}</Note>)}
          {out.results.length > 0 && (
            <Card title="Ranked" subtitle="By all-in yearly cost (rate plus fees spread over the term), then net proceeds." bodyClassName="px-0 py-0">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-[12px] tnum">
                  <thead className="bg-slate-50 text-left text-[10.5px] text-slate-500 uppercase">
                    <tr>
                      {['#', 'Lender', 'Rate', 'Proceeds', 'Net', 'Debt service', 'DSCR', 'Debt yield', 'All-in', 'Cash out / in', '3-yr cost', '5-yr cost', ''].map((h) => (
                        <th key={h} className="px-2 py-1.5 font-medium">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {out.results.map((r) => (
                      <tr key={r.id} className="border-t border-slate-100 align-top">
                        <td className="px-2 py-1.5">{r.rank}</td>
                        <td className="px-2 py-1.5 font-semibold">{r.lender}{r.notes.length > 0 && <div className="max-w-[220px] text-[10.5px] font-normal text-slate-500">{r.notes.join(' ')}</div>}</td>
                        <td className="px-2 py-1.5">{r.rateLabel}</td>
                        <td className="px-2 py-1.5">{fmtMoneyShort(r.proceeds)}{r.sizingLimited && <Badge tone="warn">sized</Badge>}</td>
                        <td className="px-2 py-1.5">{fmtMoneyShort(r.netProceeds)}</td>
                        <td className="px-2 py-1.5">{fmtMoneyShort(r.annualDebtService)}</td>
                        <td className="px-2 py-1.5">{r.dscr != null ? `${r.dscr.toFixed(2)}x` : '—'}</td>
                        <td className="px-2 py-1.5">{fmtPct(r.debtYield, 1)}</td>
                        <td className="px-2 py-1.5">{fmtPct(r.allInRate, 2)}</td>
                        <td className={cx('px-2 py-1.5', r.cashOutIn != null && r.cashOutIn < 0 && 'text-rose-800')}>{r.cashOutIn != null ? fmtMoneyShort(r.cashOutIn) : '—'}</td>
                        <td className="px-2 py-1.5">{fmtMoneyShort(r.cost3y)}</td>
                        <td className="px-2 py-1.5">{fmtMoneyShort(r.cost5y)}</td>
                        <td className="px-2 py-1.5">
                          <Button size="sm" variant={r.rank === 1 ? 'primary' : 'secondary'} onClick={() => onChoose({ lender: r.lender, amount: r.proceeds, rateLabel: r.rateLabel, allInRate: r.allInRate })}>
                            Choose
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
