import { useDeal } from '../state/DealState';
import { numField, strField } from '../../shared/deal';
import { fmtDate, fmtSf } from '../../shared/format';
import { Eyebrow } from '../components/ui';
import { KpiStrip } from './KpiStrip';

/** Tear-sheet header for the loaded deal: name, property facts and the headline metrics. */
export function PropertyHeader() {
  const d = useDeal();
  if (!d.extraction || !d.metrics) return null;
  const f = d.extraction.fields;
  const name = strField(f.propertyName);
  const stories = numField(f.stories);
  const rsf = numField(f.rentableSf);
  const built = strField(f.yearBuilt);
  const facts = [
    strField(f.address),
    strField(f.submarket),
    strField(f.buildingClass),
    stories != null ? `${stories} stories` : null,
    built ? `Built / renovated ${built}` : null,
  ].filter(Boolean) as string[];
  const tenants = d.extraction.rentRoll.filter((r) => !r.vacant).length;

  return (
    <section aria-labelledby="deal-name" className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_1px_2px_rgba(26,26,24,0.04)]">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3 px-4 pt-5 pb-4 sm:px-6">
        <div className="min-w-0">
          <Eyebrow>{/^Public record/.test(d.sourceLabel) ? 'Built from the public record' : 'Offering memorandum'}</Eyebrow>
          <h2 id="deal-name" className="mt-1 font-serif text-[26px] leading-tight font-medium tracking-[-0.015em] text-slate-900 sm:text-[30px]">
            {name ?? 'Extracted deal'}
          </h2>
          {facts.length > 0 && (
            <p className="mt-1.5 text-[13px] leading-relaxed text-slate-600">
              {facts.map((x, i) => (
                <span key={i}>
                  {i > 0 && <span className="px-1.5 text-slate-300" aria-hidden="true">·</span>}
                  {x}
                </span>
              ))}
            </p>
          )}
        </div>
        <dl className="flex gap-6 text-[12px]">
          <div>
            <dt className="text-slate-500">Rent roll as of</dt>
            <dd className="tnum mt-0.5 font-medium text-slate-900">{fmtDate(d.metrics.asOf)}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Tenants</dt>
            <dd className="tnum mt-0.5 font-medium text-slate-900">{tenants}</dd>
          </div>
          {rsf != null && (
            <div>
              <dt className="text-slate-500">Rentable area</dt>
              <dd className="tnum mt-0.5 font-medium text-slate-900">{fmtSf(rsf)}</dd>
            </div>
          )}
        </dl>
      </div>
      <KpiStrip />
    </section>
  );
}
