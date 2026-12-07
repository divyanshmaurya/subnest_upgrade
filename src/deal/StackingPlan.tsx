import { useState } from 'react';
import { useDeal } from '../state/DealState';
import { annualRent, isLeased, numField, remainingTermYears } from '../../shared/deal';
import { floorsOf } from '../../shared/askTools';
import { fmtDate, fmtMoney, fmtPct, fmtPsf, fmtSf, fmtYears } from '../../shared/format';
import type { RentRollRow } from '../../shared/types';
import { Card, NeedsReview, StatusIcon, cx } from '../components/ui';

type Bucket = 'vacant' | 'y2' | 'y5' | 'y8' | 'later';

// Sequential single hue: the sooner a lease expires, the darker its block.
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

interface Segment {
  row: RentRollRow;
  sf: number;
  bucket: Bucket;
}

export function StackingPlan() {
  const d = useDeal();
  const [selected, setSelected] = useState<string | null>(null);
  if (!d.extraction || !d.metrics) return null;
  const asOf = d.metrics.asOf;
  const rows = d.extraction.rentRoll;

  const byFloor = new Map<number, Segment[]>();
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
  if (byFloor.size === 0) return null;
  const stories = numField(d.extraction.fields.stories);
  const top = Math.max(stories ?? 0, ...byFloor.keys());
  const floorSf = (f: number) => (byFloor.get(f) ?? []).reduce((s, x) => s + x.sf, 0);
  const maxFloor = Math.max(...[...byFloor.keys()].map(floorSf));
  const floors = Array.from({ length: top }, (_, i) => top - i);

  const totalRent = d.metrics.totals.annualRent;
  const bucketTotals = BUCKETS.map((b) => {
    const hit = rows.filter((r) => r.sf && bucketOf(r, asOf) === b.key);
    return { ...b, sf: hit.reduce((s, r) => s + (r.sf ?? 0), 0), rent: hit.reduce((s, r) => s + annualRent(r), 0) };
  });
  const sel = rows.find((r) => r.id === selected) ?? null;
  const selReasons = sel ? (d.review?.rows[sel.id] ?? []) : [];

  return (
    <Card title="Stacking plan" subtitle="Each floor drawn to scale by SF from the rent roll, shaded by when the lease expires. Select a suite for details.">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0" role="group" aria-label="Floors, top to bottom">
          {floors.map((f) => {
            const segs = byFloor.get(f) ?? [];
            const sfOnFloor = floorSf(f);
            return (
              <div key={f} className="flex items-center gap-2 py-[1.5px]">
                <span className="tnum w-6 shrink-0 text-right text-[11px] text-slate-500">{f}</span>
                <div className="flex h-[22px] min-w-0 flex-1">
                  {segs.length === 0 ? (
                    <div className="flex h-full flex-1 items-center rounded-[3px] border border-dashed border-slate-200 px-2 text-[11px] text-slate-400">Not on the rent roll</div>
                  ) : (
                    <div className="flex h-full gap-[2px]" style={{ width: `${(sfOnFloor / maxFloor) * 100}%` }}>
                      {segs.map((s) => {
                        const b = BUCKETS.find((x) => x.key === s.bucket)!;
                        const flagged = (d.review?.rows[s.row.id] ?? []).length > 0;
                        const active = selected === s.row.id;
                        const exp = s.row.leaseEnd ? `’${s.row.leaseEnd.slice(2, 4)}` : '';
                        return (
                          <button
                            key={s.row.id}
                            type="button"
                            onClick={() => setSelected(active ? null : s.row.id)}
                            aria-pressed={active}
                            aria-label={`Floor ${f}, suite ${s.row.suite}: ${s.row.tenant}, ${fmtSf(s.sf)}${s.row.leaseEnd ? `, expires ${fmtDate(s.row.leaseEnd)}` : ''}`}
                            title={`${s.row.tenant} · Suite ${s.row.suite} · ${s.row.leaseEnd ? `expires ${fmtDate(s.row.leaseEnd)}` : 'vacant'}`}
                            style={{ flexGrow: s.sf, flexBasis: 0 }}
                            className={cx(
                              'flex min-w-[6px] items-center gap-1 overflow-hidden rounded-[3px] px-1.5 text-left text-[11px] leading-none whitespace-nowrap transition-[box-shadow,opacity]',
                              b.cls,
                              b.text,
                              active ? 'shadow-[0_0_0_2px_var(--color-brass-500)]' : 'hover:opacity-85',
                              selected && !active && 'opacity-60',
                            )}
                          >
                            {flagged && <StatusIcon tone="warn" />}
                            <span className="truncate font-medium">{s.row.vacant ? 'Vacant' : s.row.tenant}</span>
                            {exp && <span className="ml-auto shrink-0 opacity-75 tnum">{exp}</span>}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          {unplaced.length > 0 && (
            <p className="mt-2 text-[12px] text-slate-500">
              Not drawn (floor not a number): {unplaced.map((r) => `${r.tenant} (suite ${r.suite})`).join(', ')}.
            </p>
          )}
        </div>

        <div className="space-y-4">
          <div className="min-h-[148px] rounded-lg border border-slate-200 bg-slate-50/60 p-3.5" aria-live="polite">
            {sel ? (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold tracking-[0.06em] text-slate-500 uppercase">
                      Suite {sel.suite} · Floor {sel.floor}
                    </div>
                    <div className="mt-0.5 text-[15px] font-semibold text-slate-900">{sel.tenant}</div>
                  </div>
                  {selReasons.length > 0 && <NeedsReview reasons={selReasons} />}
                </div>
                <dl className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-2 text-[12.5px]">
                  <Item k="Area" v={fmtSf(sel.sf)} />
                  <Item k="Rent / SF" v={isLeased(sel) ? fmtPsf(sel.rentPsf) : '—'} />
                  <Item k="Annual rent" v={isLeased(sel) ? fmtMoney(annualRent(sel)) : '—'} />
                  <Item k="Share of rent" v={isLeased(sel) && totalRent ? fmtPct(annualRent(sel) / totalRent, 1) : '—'} />
                  <Item k="Expires" v={fmtDate(sel.leaseEnd)} />
                  <Item k="Remaining" v={isLeased(sel) ? fmtYears(remainingTermYears(sel, asOf)) : '—'} />
                </dl>
                {sel.note && <p className="mt-2 text-[12px] leading-snug text-amber-900">{sel.note}</p>}
              </>
            ) : (
              <p className="text-[12.5px] leading-relaxed text-slate-500">Select a suite on the plan to see its lease. The full rent roll is in the table below.</p>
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
          <p className="text-[11.5px] leading-snug text-slate-500">
            Years remaining as of {fmtDate(asOf)}. Multi-floor leases are split evenly across their floors.
          </p>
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
