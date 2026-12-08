import { useState } from 'react';
import { annualRent, isLeased, remainingTermYears, rentRollTotals } from '../../shared/deal';
import { floorsOf } from '../../shared/askTools';
import { fmtDate, fmtMoney, fmtPct, fmtPsf, fmtSf, fmtYears, plural } from '../../shared/format';
import type { RentRollRow } from '../../shared/types';
import { Card, cx } from '../components/ui';

// Thin versions of the Deal Desk stacking plan and rent-roll table (those read the deal being
// underwritten from DealState); these take a rent roll and an as-of date as props.

type Bucket = 'vacant' | 'y2' | 'y5' | 'y8' | 'later';

const BUCKETS: { key: Bucket; label: string; cls: string; text: string }[] = [
  { key: 'y2', label: 'Expires within 2 years', cls: 'bg-ink-900', text: 'text-white' },
  { key: 'y5', label: '2 to 5 years', cls: 'bg-ink-500', text: 'text-white' },
  { key: 'y8', label: '5 to 8 years', cls: 'bg-ink-300', text: 'text-ink-950' },
  { key: 'later', label: '8 years or more', cls: 'bg-ink-100 ring-1 ring-inset ring-ink-200', text: 'text-ink-900' },
  { key: 'vacant', label: 'Vacant', cls: 'bg-white bg-[repeating-linear-gradient(135deg,transparent_0_4px,rgba(110,106,98,0.28)_4px_5px)] ring-1 ring-inset ring-slate-300', text: 'text-slate-600' },
];

function bucketOf(r: RentRollRow, asOf: string): Bucket {
  if (!isLeased(r)) return 'vacant';
  const yrs = remainingTermYears(r, asOf);
  if (yrs == null) return 'later';
  if (yrs <= 2) return 'y2';
  if (yrs <= 5) return 'y5';
  if (yrs <= 8) return 'y8';
  return 'later';
}

export function AssetStackingPlan({ rows, asOf, stories }: { rows: RentRollRow[]; asOf: string; stories?: number | null }) {
  const [selected, setSelected] = useState<string | null>(null);
  const byFloor = new Map<number, { row: RentRollRow; sf: number; bucket: Bucket }[]>();
  const unplaced: RentRollRow[] = [];
  for (const r of rows) {
    const floors = floorsOf(r.floor);
    if (!floors.length || !r.sf) {
      unplaced.push(r);
      continue;
    }
    for (const f of floors) {
      const list = byFloor.get(f) ?? [];
      list.push({ row: r, sf: r.sf / floors.length, bucket: bucketOf(r, asOf) });
      byFloor.set(f, list);
    }
  }
  if (byFloor.size === 0)
    return (
      <Card title="Stacking plan">
        <p className="text-[13px] text-slate-600">The stacking plan draws once rent-roll rows have a floor number (for example 12, or 14-15) and SF.</p>
      </Card>
    );
  const top = Math.min(150, Math.max(stories ?? 0, ...byFloor.keys()));
  const floorSf = (f: number) => (byFloor.get(f) ?? []).reduce((s, x) => s + x.sf, 0);
  const maxFloor = Math.max(...[...byFloor.keys()].map(floorSf));
  const floors = Array.from({ length: top }, (_, i) => top - i);
  const totalRent = rentRollTotals(rows).annualRent;
  const sel = rows.find((r) => r.id === selected) ?? null;
  const bucketTotals = BUCKETS.map((b) => {
    const hit = rows.filter((r) => r.sf && bucketOf(r, asOf) === b.key);
    return { ...b, sf: hit.reduce((s, r) => s + (r.sf ?? 0), 0), rent: hit.reduce((s, r) => s + annualRent(r), 0) };
  });

  return (
    <Card title="Stacking plan" subtitle="Each floor drawn to scale by SF from the rent roll, shaded by when the lease expires. Select a suite for details.">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_260px]">
        <div className="min-w-0" role="group" aria-label="Floors, top to bottom">
          {floors.map((f) => {
            const segs = byFloor.get(f) ?? [];
            return (
              <div key={f} className="flex items-center gap-2 py-[1.5px]">
                <span className="tnum w-6 shrink-0 text-right text-[11px] text-slate-500">{f}</span>
                <div className="flex h-[22px] min-w-0 flex-1">
                  {segs.length === 0 ? (
                    <div className="flex h-full flex-1 items-center rounded-[3px] border border-dashed border-slate-200 px-2 text-[11px] text-slate-400">Not on the rent roll</div>
                  ) : (
                    <div className="flex h-full gap-[2px]" style={{ width: `${(floorSf(f) / maxFloor) * 100}%` }}>
                      {segs.map((s) => {
                        const b = BUCKETS.find((x) => x.key === s.bucket)!;
                        const active = selected === s.row.id;
                        return (
                          <button
                            key={s.row.id}
                            type="button"
                            onClick={() => setSelected(active ? null : s.row.id)}
                            aria-pressed={active}
                            aria-label={`Floor ${f}, suite ${s.row.suite}: ${s.row.tenant}, ${fmtSf(s.sf)}${s.row.leaseEnd ? `, expires ${fmtDate(s.row.leaseEnd)}` : ''}`}
                            style={{ flexGrow: s.sf, flexBasis: 0 }}
                            className={cx(
                              'flex min-w-[6px] items-center gap-1 overflow-hidden rounded-[3px] px-1.5 text-left text-[11px] leading-none whitespace-nowrap',
                              b.cls,
                              b.text,
                              active ? 'shadow-[0_0_0_2px_var(--color-brass-500)]' : 'hover:opacity-85',
                              selected && !active && 'opacity-60',
                            )}
                          >
                            <span className="truncate font-medium">{s.row.vacant ? 'Vacant' : s.row.tenant}</span>
                            {s.row.leaseEnd && <span className="tnum ml-auto shrink-0 opacity-75">’{s.row.leaseEnd.slice(2, 4)}</span>}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          {unplaced.length > 0 && <p className="mt-2 text-[12px] text-slate-500">Not drawn (floor not a number): {unplaced.map((r) => `${r.tenant} (suite ${r.suite || '—'})`).join(', ')}.</p>}
        </div>
        <div className="space-y-4">
          <div className="min-h-[120px] rounded-lg border border-slate-200 bg-slate-50/60 p-3.5" aria-live="polite">
            {sel ? (
              <>
                <div className="text-[11px] font-semibold tracking-[0.06em] text-slate-500 uppercase">
                  Suite {sel.suite || '—'} · Floor {sel.floor || '—'}
                </div>
                <div className="mt-0.5 text-[15px] font-semibold text-slate-900">{sel.tenant}</div>
                <dl className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-2 text-[12.5px]">
                  <Item k="Area" v={fmtSf(sel.sf)} />
                  <Item k="Rent / SF" v={isLeased(sel) ? fmtPsf(sel.rentPsf) : '—'} />
                  <Item k="Annual rent" v={isLeased(sel) ? fmtMoney(annualRent(sel)) : '—'} />
                  <Item k="Share of rent" v={isLeased(sel) && totalRent ? fmtPct(annualRent(sel) / totalRent, 1) : '—'} />
                  <Item k="Expires" v={fmtDate(sel.leaseEnd)} />
                  <Item k="Remaining" v={isLeased(sel) ? fmtYears(remainingTermYears(sel, asOf)) : '—'} />
                </dl>
              </>
            ) : (
              <p className="text-[12.5px] leading-relaxed text-slate-500">Select a suite on the plan to see its lease.</p>
            )}
          </div>
          <table className="w-full text-[12.5px]">
            <caption className="sr-only">Space by lease expiration</caption>
            <thead>
              <tr className="border-b border-slate-200">
                <th className="pb-1.5 text-left">Expiry</th>
                <th className="pb-1.5 text-right">SF</th>
                <th className="pb-1.5 text-right">Rent</th>
              </tr>
            </thead>
            <tbody>
              {bucketTotals.map((b) => (
                <tr key={b.key} className="border-t border-slate-100">
                  <td className="py-1.5">
                    <span className="flex items-center gap-2">
                      <span className={cx('inline-block h-3 w-3 shrink-0 rounded-[2px]', b.cls)} aria-hidden="true" />
                      {b.label}
                    </span>
                  </td>
                  <td className="tnum py-1.5 text-right">{b.sf.toLocaleString('en-US')}</td>
                  <td className="tnum py-1.5 text-right">{b.key === 'vacant' ? '—' : fmtPct(totalRent ? b.rent / totalRent : null, 1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-[11.5px] leading-snug text-slate-500">Years remaining as of {fmtDate(asOf)}. Multi-floor leases are split evenly across their floors.</p>
        </div>
      </div>
    </Card>
  );
}

function Item({ k, v }: { k: string; v: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-slate-500">{k}</dt>
      <dd className="tnum font-medium text-slate-900">{v}</dd>
    </div>
  );
}

export function AssetRentRollTable({ rows, asOf, onRemove }: { rows: RentRollRow[]; asOf: string; onRemove?: (id: string) => void }) {
  const t = rentRollTotals(rows);
  return (
    <Card title="Rent roll" subtitle={`${plural(t.leasedCount, 'lease')} · ${plural(t.vacantCount, 'vacant suite')} · ${fmtSf(t.totalSf)} · remaining term as of ${fmtDate(asOf)}. Workspace data.`}>
      <div className="-mx-4 overflow-x-auto sm:-mx-5">
        <table className="w-full min-w-[760px] text-[13px]">
          <thead>
            <tr className="border-b border-slate-200 text-left text-[12px] text-slate-500">
              <th className="py-2 pr-2 pl-4 font-medium sm:pl-5">Suite</th>
              <th className="px-2 py-2 font-medium">Floor</th>
              <th className="px-2 py-2 font-medium">Tenant</th>
              <th className="px-2 py-2 text-right font-medium">SF</th>
              <th className="px-2 py-2 text-right font-medium">Rent / SF</th>
              <th className="px-2 py-2 text-right font-medium">Annual rent</th>
              <th className="px-2 py-2 font-medium">Start</th>
              <th className="px-2 py-2 font-medium">Expires</th>
              <th className="px-2 py-2 text-right font-medium">Remaining</th>
              {onRemove && <th className="py-2 pr-4 pl-2 sm:pr-5"><span className="sr-only">Remove</span></th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={cx('border-t border-slate-100', r.vacant && 'bg-slate-50/70')}>
                <td className="py-1.5 pr-2 pl-4 font-medium whitespace-nowrap text-slate-800 sm:pl-5">{r.suite || '—'}</td>
                <td className="px-2 py-1.5 whitespace-nowrap text-slate-600">{r.floor || '—'}</td>
                <td className="px-2 py-1.5 text-slate-800">{r.tenant}</td>
                <td className="tnum px-2 py-1.5 text-right">{r.sf != null ? r.sf.toLocaleString('en-US') : '—'}</td>
                <td className="tnum px-2 py-1.5 text-right">{r.vacant ? '—' : fmtPsf(r.rentPsf)}</td>
                <td className="tnum px-2 py-1.5 text-right">{r.vacant ? '—' : fmtMoney(annualRent(r))}</td>
                <td className="tnum px-2 py-1.5 whitespace-nowrap">{fmtDate(r.leaseStart)}</td>
                <td className="tnum px-2 py-1.5 whitespace-nowrap">{fmtDate(r.leaseEnd)}</td>
                <td className="tnum px-2 py-1.5 text-right">{isLeased(r) ? fmtYears(remainingTermYears(r, asOf)) : '—'}</td>
                {onRemove && (
                  <td className="py-1.5 pr-4 pl-2 text-right sm:pr-5">
                    <button type="button" onClick={() => onRemove(r.id)} className="text-[12px] font-semibold text-slate-500 hover:text-rose-700" aria-label={`Remove suite ${r.suite} ${r.tenant}`}>
                      Remove
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-slate-300 font-semibold">
              <td className="py-2 pr-2 pl-4 sm:pl-5" colSpan={3}>
                Total
              </td>
              <td className="tnum px-2 py-2 text-right">{t.totalSf.toLocaleString('en-US')}</td>
              <td className="tnum px-2 py-2 text-right">{fmtPsf(t.avgRentPsf)}</td>
              <td className="tnum px-2 py-2 text-right">{fmtMoney(t.annualRent)}</td>
              <td colSpan={onRemove ? 4 : 3} />
            </tr>
          </tfoot>
        </table>
      </div>
    </Card>
  );
}
