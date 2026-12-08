import { useEffect, useMemo, useRef, useState } from 'react';
import type { Building } from '../../shared/records/types';
import { quickUnderwriteBuilding, type ReturnsCase } from '../../shared/marketUnderwrite';
import { fmtDate, fmtMoney, fmtMoneyShort, fmtPct } from '../../shared/format';
import { Badge, Button, Card, Note } from '../components/ui';
import type { RecordsData } from './useRecordsData';

/** Quick underwrite of one building: price from the user; NOI and occupancy from a loan report or the user. */
export function QuickUnderwritePanel({
  b,
  data,
  onClose,
  onAdd,
  onConversion,
  inPipeline,
}: {
  b: Building;
  data: RecordsData;
  onClose: () => void;
  onAdd: (b: Building, price: number, noi: number | null, irr: number | null) => void;
  onConversion: (b: Building) => void;
  inPipeline: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);
  const loan = data.loansByBbl.get(b.bbl)?.[0] ?? null;
  const prop = loan ? (loan.properties.find((p) => p.bbl === b.bbl) ?? (loan.properties.length === 1 ? loan.properties[0] : null)) : null;
  const report = [...(data.reportsByBbl.get(b.bbl) ?? [])].sort((x, y) => y.year - x.year)[0] ?? null;
  const [price, setPrice] = useState('');
  const [noi, setNoi] = useState(prop?.noi != null ? String(Math.round(prop.noi)) : '');
  const [occ, setOcc] = useState(prop?.occupancy != null ? (prop.occupancy * 100).toFixed(1) : report?.occupancy != null ? String(report.occupancy) : '');
  const noiSrc = prop?.noi != null && loan ? `Securitized loan report, period ending ${fmtDate(loan.periodEnd)}${prop.financialsDate ? `, financials as of ${fmtDate(prop.financialsDate)}` : ''}` : null;
  const occSrc = prop?.occupancy != null && loan ? `Securitized loan report, period ending ${fmtDate(loan.periodEnd)}` : report?.occupancy != null ? `Energy benchmarking report, ${report.year}` : null;
  const num = (s: string) => {
    const n = Number(s.replace(/[$,\s]/g, ''));
    return s.trim() && Number.isFinite(n) ? n : null;
  };
  const p = num(price);
  const n = num(noi);
  const o = num(occ);
  const u = useMemo(() => (p && p > 0 ? quickUnderwriteBuilding({ id: b.bbl, price: p, noi: n, occupancy: o != null ? o / 100 : null, grossSf: b.grossSf }) : null), [p, n, o, b]);

  const field = (label: string, v: string, set: (s: string) => void, src: string | null, hint: string) => (
    <label className="block text-[12.5px]">
      <span className="font-medium text-slate-700">{label}</span>
      <input value={v} onChange={(e) => set(e.target.value)} inputMode="decimal" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 text-[13px] outline-none focus:ring-2 focus:ring-ink-200 tnum" />
      <span className="mt-0.5 block text-[11px] text-slate-500">{src ? <><Badge tone="info">Public record</Badge> {src}</> : hint}</span>
    </label>
  );
  const caseRow = (c: ReturnsCase) => (
    <tr key={c.name} className="border-t border-slate-100">
      <td className="px-3 py-1.5 font-semibold">{c.name}</td>
      <td className="px-2 py-1.5 text-right">{fmtPct(c.unleveredIrr, 1)}</td>
      <td className="px-2 py-1.5 text-right">{fmtPct(c.leveredIrr, 1)}</td>
      <td className="px-2 py-1.5 text-right">{c.equityMultiple != null ? `${c.equityMultiple.toFixed(2)}x` : '—'}</td>
      <td className="px-3 py-1.5 text-right">{fmtPct(c.exitCap, 2)}</td>
    </tr>
  );

  return (
    <div className="fixed inset-0 z-[70] flex justify-end" role="dialog" aria-modal="true" aria-label={`Quick underwrite, ${b.address}`}>
      <button type="button" aria-label="Close" className="absolute inset-0 bg-ink-950/30" onClick={onClose} />
      <div ref={ref} tabIndex={-1} className="relative h-full w-full max-w-[640px] overflow-y-auto bg-slate-50 shadow-2xl outline-none">
        <header className="sticky top-0 z-10 flex items-start gap-3 border-b border-slate-200 bg-white px-4 py-3">
          <div className="min-w-0 flex-1">
            <h3 className="text-[16px] font-bold text-slate-900">Quick underwrite</h3>
            <p className="text-[12px] text-slate-500">{b.address} · {b.grossSf ? `${b.grossSf.toLocaleString('en-US')} gross SF` : 'gross SF not published'}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Close">
            ✕
          </button>
        </header>
        <div className="space-y-3 p-3 sm:p-4">
          <Card title="Inputs">
            <div className="grid gap-3 sm:grid-cols-3">
              {field('Price ($)', price, setPrice, null, 'You enter the price.')}
              {field('NOI ($ a year)', noi, setNoi, noiSrc, 'Not public for this building: enter it.')}
              {field('Occupancy (%)', occ, setOcc, occSrc, 'Not reported: enter it.')}
            </div>
            <p className="mt-2 text-[11.5px] text-slate-500">Assumptions: 5-year hold, NOI growth 3% a year, exit cap 25 bp over going-in, 6.5% loan rate, 30-year amortization, value-add to 92% occupancy over 3 years.</p>
          </Card>
          {!u ? (
            <Note tone="info">Enter a price to run the cases.</Note>
          ) : (
            <>
              <Card title="Going in">
                <dl className="grid grid-cols-2 gap-2 text-[12.5px] sm:grid-cols-4">
                  <div><dt className="text-slate-500">Cap rate</dt><dd className="font-semibold tnum">{fmtPct(u.capRate, 2)}</dd></div>
                  <div><dt className="text-slate-500">Price / gross SF</dt><dd className="font-semibold tnum">{u.pricePerArea ? fmtMoney(Math.round(u.pricePerArea)) : '—'}</dd></div>
                  <div><dt className="text-slate-500">Loan the tests allow</dt><dd className="font-semibold tnum">{fmtMoneyShort(u.sizing?.maxLoan ?? null)}</dd></div>
                  <div><dt className="text-slate-500">Binding test</dt><dd className="font-semibold">{u.sizing?.limits.find((l) => l.key === u.sizing?.binding)?.label ?? "—"}</dd></div>
                </dl>
                {u.note && <p className="mt-2 text-[12px] text-slate-600">{u.note}</p>}
              </Card>
              {(u.inPlace || u.valueAdd) && (
                <Card title="Cases" bodyClassName="px-0 py-0">
                  <table className="w-full text-[12.5px] tnum">
                    <thead className="bg-slate-50 text-left text-[10.5px] text-slate-500 uppercase">
                      <tr>
                        <th className="px-3 py-1.5 font-medium">Case</th>
                        <th className="px-2 py-1.5 text-right font-medium">Unlevered IRR</th>
                        <th className="px-2 py-1.5 text-right font-medium">Levered IRR</th>
                        <th className="px-2 py-1.5 text-right font-medium">Multiple</th>
                        <th className="px-3 py-1.5 text-right font-medium">Exit cap</th>
                      </tr>
                    </thead>
                    <tbody>
                      {u.inPlace && caseRow(u.inPlace)}
                      {u.valueAdd && caseRow(u.valueAdd)}
                    </tbody>
                  </table>
                  {u.valueAdd && <p className="border-t border-slate-100 px-3 py-2 text-[11.5px] text-slate-500">{u.valueAdd.formula}</p>}
                </Card>
              )}
            </>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" disabled={!p || inPipeline} onClick={() => p && onAdd(b, p, n, u?.inPlace?.leveredIrr ?? null)}>
              {inPipeline ? 'In pipeline' : 'Add to pipeline'}
            </Button>
            <Button variant="secondary" onClick={() => onConversion(b)}>
              Conversion case
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
