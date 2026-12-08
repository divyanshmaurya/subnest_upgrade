import { useEffect, useMemo, useState } from 'react';
import { buildPartnerReport, commentaryFacts, lastCompletedQuarterEnd, partnerReportSheets, quarterEndOf, quarterLabel, templateCommentary, type LeaseLine, type QuarterFigures } from '../../shared/partnerReport';
import type { Asset } from '../../shared/portfolio';
import { checkNumbersGrounded } from '../../shared/grounding';
import { todayInNewYork } from '../../shared/dates';
import { fmtDate, fmtMoney, fmtPct, fmtRatio, fmtSf, plural } from '../../shared/format';
import { Badge, Button, Card, Note, cx } from '../components/ui';
import { useWorkspace } from '../state/Workspace';
import { EmptyState, WorkspaceDataBadge } from './fields';

// The quarterly partner report. One clean PDF through the browser's print dialog (the print
// stylesheet below hides everything but the report), an Excel workbook through the existing
// writer, and a commentary built from the computed figures only.
//
// AI drafting: the server has no task that drafts partner commentary (draftMemo writes an
// investment memo with fixed sections), so the commentary is the plain template. Edits are
// re-checked against the computed figures with the grounding check.

const PRINT_CSS = `
@media print {
  @page { margin: 14mm; }
  body * { visibility: hidden !important; }
  #partner-report, #partner-report * { visibility: visible !important; }
  #partner-report { position: absolute; left: 0; top: 0; width: 100%; box-shadow: none !important; }
  #partner-report .no-print { display: none !important; }
  #partner-report table { page-break-inside: auto; }
  #partner-report tr { page-break-inside: avoid; }
  #partner-report textarea { display: none !important; }
  #partner-report .print-only { display: block !important; }
}
`;

const ch = (a: number | null, b: number | null) => (a != null && b != null ? a - b : null);

function Delta({ v, kind }: { v: number | null; kind: 'money' | 'pts' }) {
  if (v == null) return <span className="text-slate-400">—</span>;
  const s = kind === 'money' ? fmtMoney(Math.abs(v)) : `${(Math.abs(v) * 100).toFixed(1)} pts`;
  return (
    <span className={cx(v > 0 ? 'text-emerald-800' : v < 0 ? 'text-rose-800' : 'text-slate-500')}>
      {v > 0 ? '+' : v < 0 ? '−' : ''}
      {s}
    </span>
  );
}

function LeaseTable({ rows, showAsset }: { rows: LeaseLine[]; showAsset: boolean }) {
  return (
    <div className="-mx-4 overflow-x-auto sm:-mx-5">
      <table className="w-full min-w-[560px] text-[12.5px]">
        <thead className="text-left text-[11px] text-slate-500 uppercase">
          <tr>
            {showAsset && <th className="py-1 pl-4 font-medium sm:pl-5">Asset</th>}
            <th className={cx('py-1 font-medium', !showAsset && 'pl-4 sm:pl-5')}>Tenant</th>
            <th className="py-1 font-medium">Suite</th>
            <th className="py-1 text-right font-medium">SF</th>
            <th className="py-1 text-right font-medium">Annual rent</th>
            <th className="py-1 pr-4 text-right font-medium sm:pr-5">Start → end</th>
          </tr>
        </thead>
        <tbody className="tnum">
          {rows.map((l, i) => (
            <tr key={i} className="border-t border-slate-100">
              {showAsset && <td className="py-1 pl-4 sm:pl-5">{l.assetName}</td>}
              <td className={cx('py-1', !showAsset && 'pl-4 sm:pl-5')}>{l.tenant}</td>
              <td className="py-1">{l.suite || '—'}</td>
              <td className="py-1 text-right">{l.sf != null ? l.sf.toLocaleString('en-US') : '—'}</td>
              <td className="py-1 text-right">{fmtMoney(l.annualRent)}</td>
              <td className="py-1 pr-4 text-right whitespace-nowrap sm:pr-5">
                {fmtDate(l.start)} → {fmtDate(l.end)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function PartnerReportView({ assets, scope }: { assets: Asset[]; scope: 'asset' | 'portfolio' }) {
  const ws = useWorkspace();
  const today = todayInNewYork();
  const quarters = useMemo(() => {
    const set = new Set<string>([lastCompletedQuarterEnd(today)]);
    for (const a of assets) for (const p of a.periods) if (/^\d{4}-\d{2}-\d{2}$/.test(p.date)) set.add(quarterEndOf(p.date));
    return [...set].sort().reverse();
  }, [assets, today]);
  const [qEnd, setQEnd] = useState(quarters[0]);
  useEffect(() => {
    if (!quarters.includes(qEnd)) setQEnd(quarters[0]);
  }, [quarters, qEnd]);

  const report = useMemo(() => buildPartnerReport(assets, qEnd, scope), [assets, qEnd, scope]);
  const facts = useMemo(() => commentaryFacts(report), [report]);
  const template = useMemo(() => templateCommentary(report), [report]);
  const [text, setText] = useState(template);
  const [edited, setEdited] = useState(false);
  useEffect(() => {
    if (!edited) setText(template);
  }, [template, edited]);
  const grounding = useMemo(() => checkNumbersGrounded(text, facts), [text, facts]);
  const [busy, setBusy] = useState(false);

  const targetName = scope === 'asset' && assets[0] ? assets[0].name : `Portfolio (${plural(assets.length, 'asset')})`;
  const auditEntries = useMemo(() => {
    const names = new Set(assets.map((a) => a.name));
    return ws.audit.filter((e) => names.has(e.target) || (scope === 'portfolio' && e.target.startsWith('Portfolio'))).slice(0, 15);
  }, [ws.audit, assets, scope]);

  const print = () => {
    ws.log('export', 'Printed partner report', targetName, `${report.quarterLabel} (PDF via print)`);
    window.print();
  };

  const exportXlsx = async () => {
    setBusy(true);
    try {
      const { buildXlsx } = await import('../../shared/xlsx');
      const bytes = buildXlsx(partnerReportSheets(report, text));
      const blob = new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Partner report - ${report.title.replace(/[^\w .-]+/g, ' ').trim().slice(0, 60)} - ${report.quarterLabel}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 2000);
      ws.log('export', 'Exported partner report', targetName, `${a.download} (5 sheets)`);
    } finally {
      setBusy(false);
    }
  };

  const rows: { label: string; k: keyof QuarterFigures; kind: 'money' | 'pts' }[] = [
    { label: 'Occupancy (by SF)', k: 'occupancy', kind: 'pts' },
    { label: 'NOI', k: 'noi', kind: 'money' },
    { label: 'Collections', k: 'collections', kind: 'money' },
    { label: 'Distributions', k: 'distributions', kind: 'money' },
  ];
  const fmt = (k: keyof QuarterFigures, v: number | null) => (k === 'occupancy' ? fmtPct(v, 1) : fmtMoney(v));
  const multi = assets.length > 1;

  return (
    <div className="space-y-3">
      <style>{PRINT_CSS}</style>
      <div className="no-print flex flex-wrap items-end gap-2">
        <label className="min-w-0">
          <span className="mb-1 block text-[11.5px] font-medium text-slate-600">Quarter</span>
          <select value={qEnd} onChange={(e) => setQEnd(e.target.value)} className="h-9 rounded-lg bg-white px-2.5 text-[13.5px] ring-1 ring-slate-300 ring-inset">
            {quarters.map((q) => (
              <option key={q} value={q}>
                {quarterLabel(q)} (ending {fmtDate(q)})
              </option>
            ))}
          </select>
        </label>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button size="sm" onClick={print}>
            Print or save as PDF
          </Button>
          <Button size="sm" onClick={() => void exportXlsx()} loading={busy}>
            Export to Excel
          </Button>
        </div>
      </div>

      <section id="partner-report" className="rounded-xl bg-white shadow-[0_1px_2px_rgba(28,26,23,0.04)] ring-1 ring-slate-200">
        <header className="border-b border-slate-100 px-4 py-3.5 sm:px-5">
          <div className="flex flex-wrap items-center gap-2">
            <WorkspaceDataBadge />
            <Badge>{scope === 'asset' ? 'One asset' : `Portfolio · ${plural(assets.length, 'asset')}`}</Badge>
          </div>
          <h3 className="mt-1 font-serif text-[22px] leading-tight font-medium text-slate-900">
            Partner report: {report.title}, {report.quarterLabel}
          </h3>
          <p className="text-[12.5px] text-slate-500">
            Quarter ending {fmtDate(report.quarterEnd)}, against {report.priorLabel}. Figures from the rent roll, loans, partners and cash flows your team entered.
          </p>
        </header>

        <div className="space-y-5 px-4 py-4 sm:px-5">
          {report.missing.length > 0 && (
            <Note tone="info" className="no-print">
              To complete this report: {report.missing.join(' ')}
            </Note>
          )}

          <div>
            <h4 className="mb-1.5 text-[13.5px] font-bold text-slate-900">The quarter</h4>
            <div className="-mx-4 overflow-x-auto sm:-mx-5">
              <table className="w-full min-w-[420px] text-[13px]">
                <thead className="text-left text-[11px] text-slate-500 uppercase">
                  <tr>
                    <th className="py-1 pl-4 font-medium sm:pl-5">Figure</th>
                    <th className="py-1 text-right font-medium">{report.quarterLabel}</th>
                    <th className="py-1 text-right font-medium">{report.priorLabel}</th>
                    <th className="py-1 pr-4 text-right font-medium sm:pr-5">Change</th>
                  </tr>
                </thead>
                <tbody className="tnum">
                  {rows.map((r) => (
                    <tr key={r.k} className="border-t border-slate-100">
                      <td className="py-1.5 pl-4 sm:pl-5">{r.label}</td>
                      <td className="py-1.5 text-right font-semibold">{fmt(r.k, report.current[r.k])}</td>
                      <td className="py-1.5 text-right">{fmt(r.k, report.prior[r.k])}</td>
                      <td className="py-1.5 pr-4 text-right sm:pr-5">
                        <Delta v={ch(report.current[r.k], report.prior[r.k])} kind={r.kind} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-1 text-[11.5px] text-slate-500">Occupancy at each quarter end is read from the lease start and end dates on the current rent roll.</p>
          </div>

          <div>
            <h4 className="mb-1.5 text-[13.5px] font-bold text-slate-900">
              Leasing activity <span className="font-normal text-slate-500">· {plural(report.leasing.length, 'lease')} began in the quarter{report.leasingSf ? `, ${fmtSf(report.leasingSf)}` : ''}</span>
            </h4>
            {report.leasing.length ? <LeaseTable rows={report.leasing} showAsset={multi} /> : <p className="text-[12.5px] text-slate-600">No lease on the rent roll starts in this quarter.</p>}
          </div>

          <div>
            <h4 className="mb-1.5 text-[13.5px] font-bold text-slate-900">
              Expirations in the next 12 months{' '}
              <span className="font-normal text-slate-500">
                · {plural(report.expirations.length, 'lease')}
                {report.expiringSf ? `, ${fmtSf(report.expiringSf)}` : ''}
                {report.expiringRentShare != null ? `, ${fmtPct(report.expiringRentShare, 1)} of in-place rent` : ''}
              </span>
            </h4>
            {report.expirations.length ? <LeaseTable rows={report.expirations} showAsset={multi} /> : <p className="text-[12.5px] text-slate-600">No lease on the rent roll ends in the 12 months after the quarter.</p>}
          </div>

          <div>
            <h4 className="mb-1.5 text-[13.5px] font-bold text-slate-900">Debt</h4>
            {report.debt.loans.length === 0 ? (
              <p className="text-[12.5px] text-slate-600">No loans entered. Add them on the asset's Debt tab.</p>
            ) : (
              <>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[12.5px] sm:grid-cols-4">
                  <Fig k="Balance" v={fmtMoney(report.debt.balance)} />
                  <Fig k="Weighted rate" v={fmtPct(report.debt.weightedRate, 2)} />
                  <Fig k="Annual debt service" v={fmtMoney(report.debt.annualDebtService)} />
                  <Fig k="DSCR (quarter NOI × 4)" v={fmtRatio(report.debt.dscr)} />
                </dl>
                <div className="-mx-4 mt-2 overflow-x-auto sm:-mx-5">
                  <table className="w-full min-w-[520px] text-[12.5px]">
                    <thead className="text-left text-[11px] text-slate-500 uppercase">
                      <tr>
                        <th className="py-1 pl-4 font-medium sm:pl-5">{multi ? 'Asset · lender' : 'Lender'}</th>
                        <th className="py-1 text-right font-medium">Balance</th>
                        <th className="py-1 text-right font-medium">Rate</th>
                        <th className="py-1 text-right font-medium">Maturity</th>
                        <th className="py-1 pr-4 text-right font-medium sm:pr-5">Debt service</th>
                      </tr>
                    </thead>
                    <tbody className="tnum">
                      {report.debt.loans.map((l, i) => (
                        <tr key={i} className="border-t border-slate-100">
                          <td className="py-1 pl-4 sm:pl-5">{multi ? `${l.assetName} · ${l.lender || '—'}` : l.lender || '—'}</td>
                          <td className="py-1 text-right">{fmtMoney(l.balance)}</td>
                          <td className="py-1 text-right">{fmtPct(l.rate, 2)}</td>
                          <td className="py-1 text-right">{fmtDate(l.maturity)}</td>
                          <td className="py-1 pr-4 text-right sm:pr-5">{fmtMoney(l.annualDebtService)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>

          <div>
            <h4 className="mb-1.5 text-[13.5px] font-bold text-slate-900">Capital accounts through {fmtDate(report.quarterEnd)}</h4>
            {report.capital.length === 0 ? (
              <p className="text-[12.5px] text-slate-600">No partners or contributions entered. Add them on the asset's Partners tab.</p>
            ) : (
              <div className="-mx-4 overflow-x-auto sm:-mx-5">
                <table className="w-full min-w-[620px] text-[12.5px]">
                  <thead className="text-left text-[11px] text-slate-500 uppercase">
                    <tr>
                      <th className="py-1 pl-4 font-medium sm:pl-5">Partner</th>
                      <th className="py-1 font-medium">Role</th>
                      <th className="py-1 text-right font-medium">Contributed</th>
                      <th className="py-1 text-right font-medium">Distributed</th>
                      <th className="py-1 text-right font-medium">Return of capital</th>
                      <th className="py-1 text-right font-medium">Unreturned</th>
                      <th className="py-1 pr-4 text-right font-medium sm:pr-5">Multiple</th>
                    </tr>
                  </thead>
                  <tbody className="tnum">
                    {report.capital.map((c, i) => (
                      <tr key={i} className="border-t border-slate-100">
                        <td className="py-1 pl-4 sm:pl-5">{multi ? `${c.partner} (${c.assetName})` : c.partner}</td>
                        <td className="py-1">{c.role}</td>
                        <td className="py-1 text-right">{fmtMoney(c.contributed)}</td>
                        <td className="py-1 text-right">{fmtMoney(c.distributed)}</td>
                        <td className="py-1 text-right">{fmtMoney(c.returnOfCapital)}</td>
                        <td className="py-1 text-right">{fmtMoney(c.unreturned)}</td>
                        <td className="py-1 pr-4 text-right sm:pr-5">{fmtRatio(c.multiple)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-1 text-[11.5px] text-slate-500">Distributions run through each asset's waterfall; within the LP or GP class they are shared by each partner's contributions.</p>
            {report.warnings.length > 0 && <p className="mt-1 text-[12px] text-amber-800">{report.warnings.join(' ')}</p>}
          </div>

          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-[13.5px] font-bold text-slate-900">Commentary</h4>
              <span className="no-print flex flex-wrap items-center gap-2 text-[12px]">
                <Badge tone="neutral" title="No AI task drafts partner commentary yet, so this is the plain template">
                  Template from the computed figures
                </Badge>
                {grounding.ungrounded.length === 0 ? (
                  <Badge tone="ok">Every number matches a computed figure</Badge>
                ) : (
                  <Badge tone="warn" title={grounding.ungrounded.join(', ')}>
                    Not in the figures: {grounding.ungrounded.slice(0, 4).join(', ')}
                  </Badge>
                )}
                {edited && (
                  <button
                    type="button"
                    className="font-semibold text-ink-700 hover:underline"
                    onClick={() => {
                      setEdited(false);
                      setText(template);
                    }}
                  >
                    Reset to template
                  </button>
                )}
              </span>
            </div>
            <textarea
              aria-label="Commentary"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setEdited(true);
              }}
              rows={5}
              className="w-full rounded-lg bg-white p-2.5 text-[13px] leading-relaxed text-slate-800 ring-1 ring-slate-300 ring-inset focus:ring-2 focus:ring-ink-600 focus:outline-none"
            />
            <p className="print-only hidden text-[13px] leading-relaxed whitespace-pre-wrap text-slate-800">{text}</p>
          </div>
        </div>
      </section>

      <Card title="Audit trail" subtitle="Changes and exports for this report's assets." className="no-print">
        {auditEntries.length === 0 ? (
          <EmptyState title="No entries yet">Edits, exports and prints of this report are recorded here.</EmptyState>
        ) : (
          <ul className="divide-y divide-slate-100 text-[12.5px]">
            {auditEntries.map((e) => (
              <li key={e.id} className="flex flex-wrap items-baseline justify-between gap-x-3 py-1.5">
                <span>
                  <b className="text-slate-800">{e.action}</b> <span className="text-slate-500">· {e.target}</span>
                  {e.detail ? <span className="text-slate-500"> · {e.detail}</span> : null}
                </span>
                <span className="text-[11.5px] text-slate-500">
                  {e.userName} · {fmtDate(e.at)}
                  {e.count && e.count > 1 ? ` · ${e.count} edits` : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function Fig({ k, v }: { k: string; v: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-slate-500">{k}</dt>
      <dd className="tnum font-semibold text-slate-900">{v}</dd>
    </div>
  );
}
