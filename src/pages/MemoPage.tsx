// The building memo at /app/memo/<bbl>: one or two Letter pages from the public records, printed
// (or saved as PDF) with the browser's own print dialog. The content is shared/buildingMemo.ts.
import { useEffect, useMemo } from 'react';
import { buildMemo, type MemoModel } from '../../shared/buildingMemo';
import { Logo } from '../components/Header';
import { useRecords } from '../records/RecordsState';
import { useRecordsData } from '../records/useRecordsData';

/** The printable memo; pure, so the test can render it. */
export function MemoView({ memo }: { memo: MemoModel }) {
  return (
    <article className="memo mx-auto max-w-[7.5in] bg-white px-8 py-7 text-[11.5px] leading-snug text-slate-900 print:max-w-none print:p-0">
      <header className="flex items-start justify-between gap-4 border-b border-slate-300 pb-3">
        <div>
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
            <Logo className="h-4 w-4" /> SubNest
          </div>
          <h1 className="mt-1.5 font-serif text-[22px] leading-tight font-semibold">{memo.address}</h1>
          <p className="text-[11.5px] text-slate-600">{memo.subtitle}</p>
        </div>
        <div className="text-right text-[11px] text-slate-600">
          <div>{memo.date}</div>
          <div>Public records as of {memo.asOf}</div>
        </div>
      </header>

      {memo.sections.map((s) => (
        <section key={s.id} data-section={s.id} data-source={s.source} className="memo-section mt-3.5 break-inside-avoid">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-slate-200 pb-0.5">
            <h2 className="text-[12.5px] font-bold tracking-[0.02em] uppercase">{s.title}</h2>
            <span className="memo-source text-[10px] text-slate-500">Source: {s.source}</span>
          </div>
          {s.id === 'sources' ? (
            <table className="mt-1 w-full text-[10.5px]">
              <tbody>
                {memo.sources.map((r) => (
                  <tr key={r.name} className="border-b border-slate-100 align-top">
                    <td className="py-0.5 pr-2 font-semibold">{r.name}</td>
                    <td className="py-0.5 pr-2">{r.publisher}</td>
                    <td className="py-0.5 pr-2">{r.updated}</td>
                    <td className="py-0.5 pr-2">{r.period}</td>
                    <td className="py-0.5 break-all text-slate-500">{r.url}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <>
              {s.facts.length > 0 && (
                <dl className="mt-1.5 grid grid-cols-2 gap-x-6 gap-y-1">
                  {s.facts.map((f) => (
                    <div key={f.label} className="flex justify-between gap-3 border-b border-dotted border-slate-200 py-0.5">
                      <dt className="text-slate-600">{f.label}</dt>
                      <dd className="tnum text-right font-semibold">{f.value}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {s.table && (
                <table className="tnum mt-2 w-full text-[10.5px]">
                  <thead>
                    <tr className="border-b border-slate-300 text-left text-slate-500">
                      {s.table.columns.map((c) => (
                        <th key={c} className="py-0.5 pr-2 font-medium">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {s.table.rows.map((r, i) => (
                      <tr key={i} className="border-b border-slate-100 align-top">
                        {r.map((c, j) => (
                          <td key={j} className="py-0.5 pr-2">
                            {c}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {s.lines.map((l) => (
                <p key={l} className="mt-1 text-[10.5px] text-slate-500">
                  {l}
                </p>
              ))}
            </>
          )}
        </section>
      ))}
      <footer className="mt-4 border-t border-slate-200 pt-2 text-[10px] text-slate-500">
        Public records as published, with their source and date. Not investment advice. Built by Divyansh Maurya.
      </footer>
    </article>
  );
}

export default function MemoPage({ bbl }: { bbl: string }) {
  const r = useRecords();
  const { data, status } = useRecordsData();
  const memo = useMemo(() => {
    const b = data?.byBbl.get(bbl);
    if (!data || !b) return null;
    return buildMemo({
      building: b,
      manifest: r.manifest,
      documents: data.docsByBbl.get(bbl) ?? [],
      reports: data.reportsByBbl.get(bbl) ?? [],
      loans: data.loansByBbl.get(bbl) ?? [],
      liens: data.liens,
      charges: data.charges,
      storefronts: data.storefronts,
      facades: data.facades,
      violations: data.violations,
      sales: data.sales,
      byBbl: data.byBbl,
      rates: data.rates,
      loaded: data.loaded,
      now: new Date().toISOString(),
    });
  }, [data, bbl, r.manifest]);
  useEffect(() => {
    document.title = memo ? `Building memo — ${memo.address}` : 'Building memo — SubNest';
  }, [memo]);

  return (
    <div className="min-h-dvh bg-slate-100 py-6 print:bg-white print:py-0">
      <div className="no-print mx-auto mb-3 flex max-w-[7.5in] items-center justify-between gap-3 px-2">
        <a href={`/app/market?bbl=${bbl}`} className="text-[13px] font-semibold text-ink-700 hover:underline">
          ← Back to the building
        </a>
        <button type="button" onClick={() => window.print()} disabled={!memo} className="rounded-lg bg-ink-900 px-3.5 py-2 text-[13px] font-semibold text-white hover:bg-ink-800 disabled:opacity-50">
          Print / Save as PDF
        </button>
      </div>
      {memo ? (
        <div className="shadow-sm print:shadow-none">
          <MemoView memo={memo} />
        </div>
      ) : (
        <p className="mx-auto max-w-[7.5in] px-2 text-[13px] text-slate-600">
          {status === 'error' ? 'The public records could not be loaded.' : status === 'loading' ? 'Loading the public records…' : 'No building with this BBL in the Manhattan snapshot.'}
        </p>
      )}
    </div>
  );
}
