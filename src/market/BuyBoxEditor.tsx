import { useEffect, useState } from 'react';
import type { MarketDataset } from '../../shared/marketDataset';
import { DEFAULT_BUY_BOX, SIGNAL_POINTS, type BuyBox } from '../../shared/marketScore';
import { SIGNAL_DEFS, SIGNAL_KEYS } from '../../shared/marketSignals';
import { ASSET_CLASSES, ASSET_LABEL } from '../../shared/marketTypes';
import { AREA_LABEL } from '../../shared/marketUnits';
import { Button } from '../components/ui';

function numIn(v: number | null, scale: number) {
  return v == null ? '' : String(Math.round((v / scale) * 1000) / 1000);
}
function numOut(s: string, scale: number): number | null {
  const t = s.replace(/[,\s$£%]/g, '');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n * scale : null;
}

export function BuyBoxEditor({ ds, box, onSave, onClose }: { ds: MarketDataset; box: BuyBox; onSave: (b: BuyBox) => void; onClose: () => void }) {
  const [b, setB] = useState<BuyBox>(box);
  const [txt, setTxt] = useState({ priceMin: numIn(box.priceMin, 1e6), priceMax: numIn(box.priceMax, 1e6), minCap: numIn(box.minCapRate, 0.01), maxPpa: numIn(box.maxPricePerArea, 1) });
  const districts = [...new Set(ds.tables.submarkets.map((s) => s.district))];
  const cur = ds.market.currency === 'USD' ? '$' : '£';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const tog = <T,>(xs: T[], x: T) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);
  const save = () =>
    onSave({
      ...b,
      assetClasses: b.assetClasses.length ? b.assetClasses : box.assetClasses,
      priceMin: numOut(txt.priceMin, 1e6),
      priceMax: numOut(txt.priceMax, 1e6),
      minCapRate: numOut(txt.minCap, 0.01),
      maxPricePerArea: numOut(txt.maxPpa, 1),
    });
  const input = 'tnum h-8 w-full rounded-md bg-white px-2 text-[13px] ring-1 ring-slate-300 outline-none focus:ring-2 focus:ring-ink-500';

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label="Edit buy box">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-ink-950/40" onClick={onClose} />
      <div className="relative max-h-[92dvh] w-full max-w-[640px] animate-panel-in overflow-y-auto rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
        <header className="sticky top-0 z-10 border-b border-slate-100 bg-white px-5 py-4">
          <h3 className="font-serif text-[22px] font-medium text-slate-900">Buy box</h3>
          <p className="mt-0.5 text-[12.5px] text-slate-600">What you buy and which signals matter. Every listing’s fit score is recomputed when you save, and the change is written to the audit trail.</p>
        </header>
        <div className="space-y-5 px-5 py-4 text-[13px]">
          <fieldset>
            <legend className="mb-1.5 text-[12px] font-bold text-slate-700">Asset classes</legend>
            <div className="flex flex-wrap gap-1.5">
              {ASSET_CLASSES.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={b.assetClasses.includes(c)}
                  onClick={() => setB({ ...b, assetClasses: tog(b.assetClasses, c) })}
                  className={`rounded-full px-3 py-1 text-[12.5px] font-semibold ring-1 ring-inset ${b.assetClasses.includes(c) ? 'bg-ink-800 text-white ring-ink-800' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`}
                >
                  {ASSET_LABEL[c]}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-1.5 text-[12px] font-bold text-slate-700">{ds.id === 'nyc' ? 'Boroughs' : 'Districts'} (none selected = anywhere)</legend>
            <div className="flex flex-wrap gap-1.5">
              {districts.map((d) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={b.districts.includes(d)}
                  onClick={() => setB({ ...b, districts: tog(b.districts, d), submarketIds: [] })}
                  className={`rounded-full px-3 py-1 text-[12.5px] font-semibold ring-1 ring-inset ${b.districts.includes(d) ? 'bg-ink-800 text-white ring-ink-800' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`}
                >
                  {d}
                </button>
              ))}
            </div>
          </fieldset>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <label className="block">
              <span className="mb-1 block text-[12px] font-bold text-slate-700">Min price ({cur}M)</span>
              <input className={input} inputMode="decimal" value={txt.priceMin} onChange={(e) => setTxt({ ...txt, priceMin: e.target.value })} />
            </label>
            <label className="block">
              <span className="mb-1 block text-[12px] font-bold text-slate-700">Max price ({cur}M)</span>
              <input className={input} inputMode="decimal" value={txt.priceMax} onChange={(e) => setTxt({ ...txt, priceMax: e.target.value })} />
            </label>
            <label className="block">
              <span className="mb-1 block text-[12px] font-bold text-slate-700">Min cap rate (%)</span>
              <input className={input} inputMode="decimal" value={txt.minCap} onChange={(e) => setTxt({ ...txt, minCap: e.target.value })} />
            </label>
            <label className="block">
              <span className="mb-1 block text-[12px] font-bold text-slate-700">
                Max {cur}/{AREA_LABEL[ds.market.areaUnit]}
              </span>
              <input className={input} inputMode="decimal" value={txt.maxPpa} onChange={(e) => setTxt({ ...txt, maxPpa: e.target.value })} />
            </label>
          </div>
          <fieldset>
            <legend className="mb-1.5 text-[12px] font-bold text-slate-700">Signals that add points (up to 45 in total)</legend>
            <div className="grid gap-1 sm:grid-cols-2">
              {SIGNAL_KEYS.map((k) => (
                <label key={k} className="flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 hover:bg-slate-50" title={`${SIGNAL_DEFS[k].formula}. Threshold: ${SIGNAL_DEFS[k].threshold}.`}>
                  <input type="checkbox" className="mt-0.5 accent-ink-700" checked={b.signals.includes(k)} onChange={() => setB({ ...b, signals: tog(b.signals, k) })} />
                  <span>
                    <span className="font-semibold text-slate-800">{SIGNAL_DEFS[k].label}</span> <span className="tnum text-slate-500">+{SIGNAL_POINTS[k]}</span>
                    <span className="block text-[11.5px] text-slate-500">{SIGNAL_DEFS[k].threshold}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-[12px] text-slate-600 ring-1 ring-slate-200">
            Score = mandate (asset class 10, location 10, deal size 10) + pricing (cap rate 8, price per area 7, discount to comps 10) + signals (capped at 45).
          </p>
        </div>
        <footer className="sticky bottom-0 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-white px-5 py-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              const d = DEFAULT_BUY_BOX[ds.id];
              setB(d);
              setTxt({ priceMin: numIn(d.priceMin, 1e6), priceMax: numIn(d.priceMax, 1e6), minCap: numIn(d.minCapRate, 0.01), maxPpa: numIn(d.maxPricePerArea, 1) });
            }}
          >
            Reset to default
          </Button>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" onClick={save}>
              Save buy box
            </Button>
          </div>
        </footer>
      </div>
    </div>
  );
}
