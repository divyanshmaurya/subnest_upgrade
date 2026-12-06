import { useState } from 'react';
import { useDeal } from '../state/DealState';
import { ColumnChart } from '../components/ColumnChart';
import { Card, cx } from '../components/ui';
import { fmtMoney, fmtMoneyShort, fmtPct, fmtSf } from '../../shared/format';

type Measure = 'sf' | 'rent';

export function ExpirationChart() {
  const d = useDeal();
  const [measure, setMeasure] = useState<Measure>('sf');
  const [table, setTable] = useState(false);
  if (!d.metrics) return null;
  const years = d.metrics.expirations;
  const totalRent = d.metrics.totals.annualRent;
  const totalSf = d.metrics.totals.leasedSf;

  const toggle = (
    <div className="flex items-center gap-2">
      <div className="inline-flex rounded-lg border border-slate-200 p-0.5 text-[12px]" role="radiogroup" aria-label="Measure">
        {(['sf', 'rent'] as Measure[]).map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={measure === m}
            onClick={() => setMeasure(m)}
            className={cx('rounded-md px-2.5 py-1 font-medium', measure === m ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100')}
          >
            {m === 'sf' ? 'SF' : 'Rent'}
          </button>
        ))}
      </div>
      <button type="button" onClick={() => setTable((t) => !t)} className="text-[12px] font-medium text-slate-600 underline-offset-2 hover:underline">
        {table ? 'Chart' : 'Table'}
      </button>
    </div>
  );

  return (
    <Card
      title="Lease expirations by year"
      subtitle={measure === 'sf' ? 'Leased SF expiring each year' : 'Annual in-place rent expiring each year'}
      actions={toggle}
    >
      {years.length === 0 ? (
        <p className="text-[13px] text-slate-500">No lease expirations on the rent roll.</p>
      ) : table ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[420px] text-[13px] tabular-nums">
            <thead>
              <tr className="border-b border-slate-200 text-left text-[12px] text-slate-500">
                <th className="py-1.5 font-medium">Year</th>
                <th className="py-1.5 text-right font-medium">SF</th>
                <th className="py-1.5 text-right font-medium">Rent</th>
                <th className="py-1.5 text-right font-medium">% of rent</th>
                <th className="py-1.5 pl-3 font-medium">Tenants</th>
              </tr>
            </thead>
            <tbody>
              {years.map((y) => (
                <tr key={y.year} className="border-t border-slate-100">
                  <td className="py-1.5">{y.year}</td>
                  <td className="py-1.5 text-right">{y.sf.toLocaleString()}</td>
                  <td className="py-1.5 text-right">{fmtMoney(y.rent)}</td>
                  <td className="py-1.5 text-right">{fmtPct(totalRent ? y.rent / totalRent : null, 1)}</td>
                  <td className="py-1.5 pl-3 text-slate-600">{y.tenants.join(', ') || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ColumnChart
          ariaLabel="Lease expirations by year"
          formatTick={(n) => (measure === 'sf' ? (n >= 1000 ? `${Math.round(n / 1000)}K` : String(n)) : fmtMoneyShort(n).replace('.00M', 'M'))}
          formatValue={(n) => (measure === 'sf' ? `${Math.round(n / 1000)}K SF` : fmtMoneyShort(n))}
          columns={years.map((y) => ({
            key: String(y.year),
            label: `’${String(y.year).slice(2)}`,
            value: measure === 'sf' ? y.sf : y.rent,
            tooltip: (
              <>
                <span className="block text-[13px] font-semibold text-slate-900">
                  {measure === 'sf' ? fmtSf(y.sf) : fmtMoney(y.rent)}
                </span>
                <span className="block">
                  {y.year} · {measure === 'sf' ? `${fmtPct(totalSf ? y.sf / totalSf : null, 1)} of leased SF` : `${fmtPct(totalRent ? y.rent / totalRent : null, 1)} of rent`}
                </span>
                {y.tenants.length > 0 && <span className="mt-1 block text-slate-500">{y.tenants.join(', ')}</span>}
              </>
            ),
          }))}
        />
      )}
      <p className="mt-3 text-[12px] text-slate-500">
        Computed from the rent roll as of the rent roll date. Leases already past expiry count in the first year.
      </p>
    </Card>
  );
}
