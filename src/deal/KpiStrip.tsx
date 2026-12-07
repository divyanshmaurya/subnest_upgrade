import { useDeal } from '../state/DealState';
import { metricLines } from '../../shared/deal';
import { fmtMoney, fmtPctPoints, plural } from '../../shared/format';
import { numField } from '../../shared/deal';
import { Num } from '../components/Provenance';
import { fieldProv, metricProv } from './provenance';

export function KpiStrip() {
  const d = useDeal();
  if (!d.extraction || !d.metrics) return null;
  const lines = metricLines(d.metrics, d.financing);
  const get = (k: string) => lines.find((l) => l.key === k);
  const f = d.extraction.fields;

  const tiles: { label: string; node: React.ReactNode; sub?: React.ReactNode }[] = [
    {
      label: 'Asking price',
      node: <Num prov={fieldProv('askingPrice', f.askingPrice, d.sourceText)}>{fmtMoney(d.metrics.price)}</Num>,
      sub: (
        <>
          <Num prov={metricProv(get('pricePerSf'))}>{get('pricePerSf')?.display}</Num> per SF
        </>
      ),
    },
    {
      label: 'Going-in cap rate',
      node: <Num prov={metricProv(get('capRate'))}>{get('capRate')?.display}</Num>,
      sub: (
        <>
          NOI <Num prov={fieldProv('statedNoi', f.statedNoi, d.sourceText)}>{fmtMoney(d.metrics.noi)}</Num>
        </>
      ),
    },
    {
      label: 'Occupancy (rent roll)',
      node: <Num prov={metricProv(get('occupancy'))}>{get('occupancy')?.display}</Num>,
      sub: (
        <>
          Stated <Num prov={fieldProv('statedOccupancy', f.statedOccupancy, d.sourceText)}>{fmtPctPoints(numField(f.statedOccupancy))}</Num>
        </>
      ),
    },
    {
      label: 'WALT (by SF / by rent)',
      node: <Num prov={metricProv(get('waltSf'))}>{get('waltSf')?.display}</Num>,
      sub: (
        <>
          <Num prov={metricProv(get('waltRent'))}>{get('waltRent')?.display}</Num> by rent
        </>
      ),
    },
    {
      label: 'Rent expiring in 24 months',
      node: <Num prov={metricProv(get('rollover24'))}>{get('rollover24')?.display}</Num>,
      sub: plural(d.metrics.rollover.rows.length, 'lease'),
    },
    {
      label: 'Top-tenant concentration',
      node: <Num prov={metricProv(get('topTenant'))}>{get('topTenant')?.display}</Num>,
      sub: <span className="block truncate">{d.metrics.concentration.top?.tenant ?? '—'}</span>,
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
      {tiles.map((t) => (
        <div key={t.label} className="min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-3">
          <div className="text-[12px] text-slate-500">{t.label}</div>
          <div className="mt-1 text-[19px] leading-tight font-semibold text-slate-900">{t.node}</div>
          {t.sub && <div className="mt-1 text-[12px] text-slate-500">{t.sub}</div>}
        </div>
      ))}
    </div>
  );
}
