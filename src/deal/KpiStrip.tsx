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
      label: 'Going-in cap',
      node: <Num prov={metricProv(get('capRate'))}>{get('capRate')?.display}</Num>,
      sub: (
        <>
          NOI <Num prov={fieldProv('statedNoi', f.statedNoi, d.sourceText)}>{fmtMoney(d.metrics.noi)}</Num>
        </>
      ),
    },
    {
      label: 'Occupancy',
      node: <Num prov={metricProv(get('occupancy'))}>{get('occupancy')?.display}</Num>,
      sub: (
        <>
          Memo states <Num prov={fieldProv('statedOccupancy', f.statedOccupancy, d.sourceText)}>{fmtPctPoints(numField(f.statedOccupancy))}</Num>
        </>
      ),
    },
    {
      label: 'WALT (by SF)',
      node: <Num prov={metricProv(get('waltSf'))}>{get('waltSf')?.display}</Num>,
      sub: (
        <>
          <Num prov={metricProv(get('waltRent'))}>{get('waltRent')?.display}</Num> by rent
        </>
      ),
    },
    {
      label: '24-mo rollover',
      node: <Num prov={metricProv(get('rollover24'))}>{get('rollover24')?.display}</Num>,
      sub: `of rent · ${plural(d.metrics.rollover.rows.length, 'lease')}`,
    },
    {
      label: 'Top tenant',
      node: <Num prov={metricProv(get('topTenant'))}>{get('topTenant')?.display}</Num>,
      sub: <span className="block truncate">{d.metrics.concentration.top?.tenant ?? '—'}</span>,
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-px border-t border-slate-200 bg-slate-200 sm:grid-cols-3 xl:grid-cols-6">
      {tiles.map((t) => (
        <div key={t.label} className="min-w-0 bg-slate-50/70 px-4 py-3.5 sm:px-5">
          <div className="truncate text-[10.5px] leading-tight font-semibold tracking-[0.08em] text-slate-500 uppercase">{t.label}</div>
          <div className="tnum mt-1.5 text-[21px] leading-tight font-semibold tracking-[-0.01em] text-slate-900">{t.node}</div>
          {t.sub && <div className="tnum mt-1 text-[12px] text-slate-500">{t.sub}</div>}
        </div>
      ))}
    </div>
  );
}
