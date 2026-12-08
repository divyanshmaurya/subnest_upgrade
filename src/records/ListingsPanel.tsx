import { useEffect, useMemo, useRef, useState } from 'react';
import type { Building } from '../../shared/records/types';
import { buildAddressIndex } from '../../shared/addressMatch';
import { medianPpsf, parseListings, type ParsedListing } from '../../shared/listingImport';
import { fmtDate, fmtMoney, fmtMoneyShort } from '../../shared/format';
import { Badge, Button, Card, Note, cx } from '../components/ui';
import { useWorkspace } from '../state/Workspace';
import type { RecordsData } from './useRecordsData';
import { compSales } from './BuildingsTab';
import { dealFromBuilding } from '../pages/MarketHome';

/** Add listings by hand or import a CSV / Excel paste. Matched rows become pipeline deals at Screening. */
export function ListingsPanel({ data, onClose, initial }: { data: RecordsData; onClose: () => void; initial?: Building | null }) {
  const ws = useWorkspace();
  const ref = useRef<HTMLDivElement>(null);
  const idx = useMemo(() => buildAddressIndex(data.buildings), [data.buildings]);
  const comps = useMemo(() => compSales(data), [data]);
  const [text, setText] = useState(initial ? `address,asking price,date,link\n"${initial.address}",,,` : '');
  const [rows, setRows] = useState<ParsedListing[] | null>(null);
  const [added, setAdded] = useState<string[]>([]);
  useEffect(() => {
    ref.current?.focus();
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);

  const compFor = (b: Building) => {
    const since = String(new Date().getFullYear() - 3);
    const same = comps.filter((c) => c.assetClass === b.assetClass && c.date >= since && (!b.submarket || data.byBbl.get(c.bbl)?.submarket === b.submarket));
    return medianPpsf(same);
  };

  const addAll = () => {
    if (!rows) return;
    const done: string[] = [];
    for (const r of rows) {
      if (!r.bbl || r.errors.length) continue;
      const b = data.byBbl.get(r.bbl);
      if (!b) continue;
      const base = dealFromBuilding(b, ws.user.name, 'Acquisition');
      const deal = {
        ...base,
        id: `${base.id}-L${(r.listedOn ?? '').replace(/-/g, '')}`,
        price: r.askingPrice,
        note: `Listed${r.listedOn ? ` ${fmtDate(r.listedOn)}` : ''}${r.askingPrice ? ` at ${fmtMoneyShort(r.askingPrice)}` : ''}${r.note ? ` · ${r.note}` : ''}`,
        listing: { askingPrice: r.askingPrice, listedOn: r.listedOn, sourceUrl: r.sourceUrl },
      };
      ws.saveDeal(deal);
      done.push(r.address);
    }
    if (done.length) ws.log('pipeline', 'Imported listings', `${done.length} listing${done.length === 1 ? '' : 's'}`, done.slice(0, 5).join('; '));
    setAdded(done);
  };

  const matched = rows?.filter((r) => r.bbl && !r.errors.length) ?? [];
  const bad = rows?.filter((r) => !r.bbl || r.errors.length) ?? [];

  return (
    <div className="fixed inset-0 z-[70] flex justify-end" role="dialog" aria-modal="true" aria-label="Add or import listings">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-ink-950/30" onClick={onClose} />
      <div ref={ref} tabIndex={-1} className="relative h-full w-full max-w-[720px] overflow-y-auto bg-slate-50 shadow-2xl outline-none">
        <header className="sticky top-0 z-10 flex items-start gap-3 border-b border-slate-200 bg-white px-4 py-3">
          <div className="min-w-0 flex-1">
            <Badge tone="neutral">Workspace data</Badge>
            <h3 className="mt-1 text-[16px] font-bold text-slate-900">Add or import listings</h3>
            <p className="text-[12px] text-slate-500">Listings and asking prices are licensed data, so SubNest has none until your firm adds them. They stay in your workspace.</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Close">
            ✕
          </button>
        </header>
        <div className="space-y-3 p-3 sm:p-4">
          <Card title="Paste rows" subtitle="A CSV file's text or rows copied from Excel. Columns: address, asking price, date listed, link (a header row is optional).">
            <textarea
              aria-label="Listing rows"
              rows={7}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setRows(null);
                setAdded([]);
              }}
              placeholder={'address,asking price,date,link\n"123 Example Street",45000000,2026-11-02,https://…'}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-[12px] outline-none focus:ring-2 focus:ring-ink-200"
            />
            <div className="mt-2 flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" disabled={!text.trim()} onClick={() => setRows(parseListings(text, idx))}>
                Match to buildings
              </Button>
              <label className="inline-flex cursor-pointer items-center rounded-lg px-3 py-1.5 text-[12.5px] font-semibold text-ink-700 ring-1 ring-slate-300 hover:bg-white">
                Choose a CSV file
                <input
                  type="file"
                  accept=".csv,.tsv,.txt"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void f.text().then((t) => (setText(t), setRows(parseListings(t, idx))));
                  }}
                />
              </label>
            </div>
            <p className="mt-1.5 text-[11.5px] text-slate-500">From Excel, select the cells and paste them here, or save the sheet as CSV.</p>
          </Card>
          {rows && (
            <>
              {added.length > 0 && <Note tone="ok">Added {added.length} to the pipeline at Screening.</Note>}
              <Card title={`${matched.length} matched to a building`} bodyClassName="px-0 py-0">
                {matched.length === 0 ? (
                  <p className="px-5 py-4 text-[12.5px] text-slate-600">No rows matched yet.</p>
                ) : (
                  <table className="w-full text-[12px]">
                    <thead className="bg-slate-50 text-left text-[10.5px] text-slate-500 uppercase">
                      <tr>
                        <th className="px-3 py-1.5 font-medium">Building</th>
                        <th className="px-2 py-1.5 text-right font-medium">Asking</th>
                        <th className="px-2 py-1.5 text-right font-medium">Asking / gross SF</th>
                        <th className="px-3 py-1.5 text-right font-medium">Recorded sales, median / gross SF</th>
                      </tr>
                    </thead>
                    <tbody className="tnum">
                      {matched.map((r) => {
                        const b = data.byBbl.get(r.bbl!)!;
                        const c = compFor(b);
                        const ask = r.askingPrice && b.grossSf ? r.askingPrice / b.grossSf : null;
                        return (
                          <tr key={r.row} className="border-t border-slate-100">
                            <td className="px-3 py-1.5">
                              <b>{b.address}</b>
                              <div className="text-[10.5px] text-slate-500">
                                Row {r.row}: “{r.address}”{r.matchScore != null && r.matchScore < 1 ? ` · match ${Math.round(r.matchScore * 100)}%` : ''}
                              </div>
                            </td>
                            <td className="px-2 py-1.5 text-right">{fmtMoneyShort(r.askingPrice)}</td>
                            <td className="px-2 py-1.5 text-right">{ask ? fmtMoney(Math.round(ask)) : '—'}</td>
                            <td className={cx('px-3 py-1.5 text-right', ask && c ? (ask > c.median ? 'text-rose-800' : 'text-emerald-800') : null)}>
                              {c ? `${fmtMoney(Math.round(c.median))} (${c.n} sales, same class and area, 3 years)` : 'No comparable sales'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </Card>
              {bad.length > 0 && (
                <Card title={`${bad.length} to fix`} subtitle="Edit the text above and match again." bodyClassName="px-0 py-0">
                  <ul className="divide-y divide-slate-100 text-[12px]">
                    {bad.map((r) => (
                      <li key={r.row} className="px-4 py-1.5">
                        Row {r.row}: “{r.address || '(blank)'}” — {r.errors.join('; ')}
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
              <Button variant="primary" disabled={matched.length === 0 || added.length > 0} onClick={addAll}>
                Add {matched.length} to pipeline at Screening
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
