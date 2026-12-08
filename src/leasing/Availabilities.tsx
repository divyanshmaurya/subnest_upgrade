import { useMemo, useState } from 'react';
import type { Availability } from '../../shared/availabilities';
import { fmtDate, fmtPsf, fmtSf } from '../../shared/format';
import { Badge, Button, Card, Note, cx } from '../components/ui';
import { useLeasing } from '../state/LeasingState';
import { usePortfolioOptional } from '../state/Portfolio';
import { useWorkspace } from '../state/Workspace';
import { ShareCard } from './ShareCard';

/**
 * Availabilities, from the portfolio's rent rolls: vacant suites and leases ending within 12 months.
 * Each suite has a publish switch, an asking rent (blank = upon request) and features, stored on the asset.
 * "Availability report" prints the published list, the sheet a leasing team sends to brokers.
 */
export function Availabilities() {
  const l = useLeasing();
  const p = usePortfolioOptional();
  const ws = useWorkspace();
  const [minSf, setMinSf] = useState('');
  const [maxSf, setMaxSf] = useState('');
  const [bld, setBld] = useState('');
  const [by, setBy] = useState('');
  const [report, setReport] = useState(false);

  const rows = useMemo(() => {
    const lo = Number(minSf) || 0;
    const hi = Number(maxSf) || Infinity;
    return l.suites.filter((s) => s.sf >= lo && s.sf <= hi && (!bld || s.buildingId === bld) && (!by || s.availableDate <= by));
  }, [l.suites, minSf, maxSf, bld, by]);
  const bName = (id: string) => l.buildings.find((b) => b.id === id)?.name ?? '';

  const update = (s: Availability, patch: Partial<{ published: boolean; askingRent: number | null; features: string }>) => {
    const a = p?.getAsset(s.assetId);
    if (!a) return;
    const cur = a.availability?.[s.rowId] ?? { published: false, askingRent: null, features: '' };
    const next = { ...cur, ...patch };
    void p!.saveAsset(
      { ...a, availability: { ...(a.availability ?? {}), [s.rowId]: next }, updatedAt: new Date().toISOString() },
      'published' in patch ? (next.published ? 'Published a suite' : 'Unpublished a suite') : 'Updated a suite',
      `${a.name}, suite ${s.suite}`,
      { coalesce: true },
    );
  };

  if (!p || p.missingTable)
    return <Note tone="info">Availabilities come from the portfolio’s rent rolls. Turn on Portfolio to use them.</Note>;

  const published = l.suites.filter((s) => s.published);
  return (
    <>
      <Card
        title={`Availabilities · ${l.suites.length}`}
        subtitle="Vacant suites, and suites whose lease ends within 12 months (“Coming available”), from the rent rolls you entered."
        actions={
          <Button
            size="sm"
            variant="secondary"
            disabled={published.length === 0}
            onClick={() => {
              setReport(true);
              ws.log('export', 'Printed availability report', `${published.length} suites`, 'Published suites only');
              window.setTimeout(() => window.print(), 50);
            }}
          >
            Availability report ({published.length})
          </Button>
        }
        bodyClassName="px-0 py-0"
      >
        {l.suites.length === 0 ? (
          <p className="px-5 py-4 text-[12.5px] text-slate-600">
            {p.assets.length === 0
              ? 'Your portfolio is empty. Add a building from the public record, then paste its rent roll: vacant suites and leases ending within 12 months show up here.'
              : 'No vacant suite and no lease ending within 12 months in the rent rolls entered so far.'}
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-end gap-2 border-b border-slate-100 px-4 py-2.5 text-[12px]">
              <label>
                Min SF
                <input type="number" value={minSf} onChange={(e) => setMinSf(e.target.value)} className="ml-1 h-7 w-24 rounded-md px-2 ring-1 ring-slate-300" />
              </label>
              <label>
                Max SF
                <input type="number" value={maxSf} onChange={(e) => setMaxSf(e.target.value)} className="ml-1 h-7 w-24 rounded-md px-2 ring-1 ring-slate-300" />
              </label>
              <label>
                Building
                <select value={bld} onChange={(e) => setBld(e.target.value)} className="ml-1 h-7 rounded-md px-1 ring-1 ring-slate-300">
                  <option value="">All</option>
                  {l.buildings.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Available by
                <input type="date" value={by} onChange={(e) => setBy(e.target.value)} className="ml-1 h-7 rounded-md px-2 ring-1 ring-slate-300" />
              </label>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-[12.5px]">
                <thead className="bg-slate-50 text-left text-[10.5px] text-slate-500 uppercase">
                  <tr>
                    <th className="px-3 py-1.5 font-medium">Building · suite</th>
                    <th className="px-2 py-1.5 font-medium">Floor</th>
                    <th className="px-2 py-1.5 text-right font-medium">SF</th>
                    <th className="px-2 py-1.5 font-medium">Available</th>
                    <th className="px-2 py-1.5 font-medium">Asking $/SF</th>
                    <th className="px-2 py-1.5 font-medium">Features</th>
                    <th className="px-3 py-1.5 font-medium">Published</th>
                  </tr>
                </thead>
                <tbody className="tnum">
                  {rows.map((s) => (
                    <tr key={s.id} className="border-t border-slate-100 align-top">
                      <td className="px-3 py-1.5">
                        <b>{bName(s.buildingId)}</b> · {s.suite}
                        <div className="text-[11px] text-slate-500">{s.status === 'vacant' ? 'Vacant' : `Coming available · ${s.tenant}`}</div>
                      </td>
                      <td className="px-2 py-1.5">{s.floor || '—'}</td>
                      <td className="px-2 py-1.5 text-right">{s.sf.toLocaleString('en-US')}</td>
                      <td className="px-2 py-1.5">{s.status === 'vacant' ? 'Now' : fmtDate(s.availableDate)}</td>
                      <td className="px-2 py-1.5">
                        <input
                          aria-label={`Asking rent, suite ${s.suite}`}
                          type="number"
                          placeholder="Upon request"
                          defaultValue={s.askingRent ?? ''}
                          onBlur={(e) => update(s, { askingRent: e.target.value.trim() ? Number(e.target.value) : null })}
                          className="h-7 w-28 rounded-md px-2 ring-1 ring-slate-300"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          aria-label={`Features, suite ${s.suite}`}
                          defaultValue={s.features ?? ''}
                          onBlur={(e) => e.target.value !== (s.features ?? '') && update(s, { features: e.target.value.slice(0, 160) })}
                          className="h-7 w-full min-w-[140px] rounded-md px-2 ring-1 ring-slate-300"
                        />
                      </td>
                      <td className="px-3 py-1.5">
                        <label className="inline-flex cursor-pointer items-center gap-1.5">
                          <input type="checkbox" checked={s.published} onChange={(e) => update(s, { published: e.target.checked })} className="accent-ink-700" />
                          {s.published ? <Badge tone="ok">Published</Badge> : <span className="text-slate-500">Off</span>}
                        </label>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>
      <div className="mt-4">
        <ShareCard />
      </div>
      {report && <AvailabilityReport suites={published} bName={bName} buildings={l.buildings} onClose={() => setReport(false)} />}
    </>
  );
}

function AvailabilityReport({ suites, bName, buildings, onClose }: { suites: Availability[]; bName: (id: string) => string; buildings: { id: string; address: string }[]; onClose: () => void }) {
  const ws = useWorkspace();
  return (
    <div id="availability-report" className="fixed inset-0 z-[80] overflow-y-auto bg-white p-6 print:static print:p-0">
      <style>{`@media print { body * { visibility: hidden; } #availability-report, #availability-report * { visibility: visible; } #availability-report { position: absolute; inset: 0; } .no-print { display: none !important; } }`}</style>
      <div className="mx-auto max-w-3xl">
        <div className="no-print mb-4 flex justify-end gap-2">
          <Button size="sm" variant="secondary" onClick={() => window.print()}>
            Print or save as PDF
          </Button>
          <Button size="sm" variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>
        <h1 className="text-[22px] font-bold text-slate-900">{ws.workspace?.name} · Availabilities</h1>
        <p className="text-[12.5px] text-slate-500">As of {fmtDate(new Date().toISOString().slice(0, 10))}</p>
        <table className="mt-4 w-full text-[12.5px]">
          <thead className="border-b border-slate-300 text-left text-[11px] text-slate-500 uppercase">
            <tr>
              <th className="py-1.5">Building</th>
              <th className="py-1.5">Suite</th>
              <th className="py-1.5">Floor</th>
              <th className="py-1.5 text-right">SF</th>
              <th className="py-1.5">Available</th>
              <th className="py-1.5">Asking</th>
              <th className="py-1.5">Features</th>
            </tr>
          </thead>
          <tbody className="tnum">
            {suites.map((s) => (
              <tr key={s.id} className={cx('border-b border-slate-100 align-top')}>
                <td className="py-1.5">
                  <b>{bName(s.buildingId)}</b>
                  <div className="text-[11px] text-slate-500">{buildings.find((b) => b.id === s.buildingId)?.address}</div>
                </td>
                <td className="py-1.5">{s.suite}</td>
                <td className="py-1.5">{s.floor || '—'}</td>
                <td className="py-1.5 text-right">{fmtSf(s.sf)}</td>
                <td className="py-1.5">{s.status === 'vacant' ? 'Now' : fmtDate(s.availableDate)}</td>
                <td className="py-1.5">{s.askingRent != null ? `${fmtPsf(s.askingRent)}/SF` : 'Upon request'}</td>
                <td className="py-1.5">{s.features ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
