import { fmtInt, fmtMoneyShort, fmtPct, fmtDate } from '../../shared/format';
import type { ExpirationBucket, MaturityRung } from '../../shared/portfolio';

/** Leased SF expiring per year, one horizontal bar per year (drawn with divs). */
export function ExpirationBars({ buckets, totalRent }: { buckets: ExpirationBucket[]; totalRent: number }) {
  const max = Math.max(1, ...buckets.map((b) => b.sf));
  return (
    <div role="table" aria-label="Lease expirations by year" className="space-y-1">
      <div role="row" className="flex items-center gap-2 text-[11px] font-medium tracking-[0.04em] text-slate-500 uppercase">
        <span role="columnheader" className="w-10 shrink-0">Year</span>
        <span role="columnheader" className="min-w-0 flex-1">Leased SF expiring</span>
        <span role="columnheader" className="w-[92px] shrink-0 text-right sm:w-[120px]">SF · rent</span>
      </div>
      {buckets.map((b) => (
        <div role="row" key={b.year} className="flex items-center gap-2 text-[12.5px]">
          <span role="cell" className="tnum w-10 shrink-0 text-slate-600">
            {b.year}
          </span>
          <span role="cell" className="flex h-4 min-w-0 flex-1 items-center">
            <span className="h-full rounded-[3px] bg-ink-600" style={{ width: `${(b.sf / max) * 100}%`, minWidth: b.sf > 0 ? 3 : 0 }} title={`${b.leases} lease${b.leases === 1 ? '' : 's'}`} />
          </span>
          <span role="cell" className="tnum w-[92px] shrink-0 text-right text-slate-700 sm:w-[120px]">
            {b.sf > 0 ? `${fmtInt(b.sf)} · ${totalRent > 0 ? fmtPct(b.rent / totalRent, 0) : '—'}` : '—'}
          </span>
        </div>
      ))}
      <p className="pt-1 text-[11.5px] text-slate-500">Rent share is of in-place base rent on the rent rolls. Leases already past their end date count in the current year.</p>
    </div>
  );
}

/** Loan balances by maturity year. */
export function MaturityLadder({ rungs }: { rungs: MaturityRung[] }) {
  const max = Math.max(1, ...rungs.map((r) => r.balance));
  return (
    <div className="space-y-2">
      {rungs.map((r) => (
        <div key={r.year}>
          <div className="flex items-center gap-2 text-[12.5px]">
            <span className="tnum w-10 shrink-0 text-slate-600">{r.year}</span>
            <span className="flex h-4 min-w-0 flex-1 items-center">
              <span className="h-full rounded-[3px] bg-brass-500" style={{ width: `${(r.balance / max) * 100}%`, minWidth: 3 }} />
            </span>
            <span className="tnum w-[72px] shrink-0 text-right font-semibold text-slate-800">{fmtMoneyShort(r.balance)}</span>
          </div>
          <ul className="mt-0.5 ml-12 space-y-0.5 text-[11.5px] text-slate-500">
            {r.loans.map((l, i) => (
              <li key={i} className="truncate">
                {l.assetName} · {l.lender || 'Lender not entered'} · {fmtMoneyShort(l.balance)} · matures {fmtDate(l.maturity)}
                {l.rate != null ? ` · ${fmtPct(l.rate, 2)}` : ''}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
