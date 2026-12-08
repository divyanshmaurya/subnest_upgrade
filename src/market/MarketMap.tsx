import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { ScoredListing, StatRow } from '../../shared/marketAnalytics';
import type { MarketDataset } from '../../shared/marketDataset';
import { ASSET_CLASSES, ASSET_LABEL, type AssetClass } from '../../shared/marketTypes';
import { moneyShort, perArea, type UnitView } from '../../shared/marketUnits';
import { cx } from '../components/ui';
import { LONDON_OUTLINES, NYC_OUTLINES, THAMES } from './outlines';

export const CLASS_COLOR: Record<AssetClass, string> = {
  office: '#1f5fa8',
  retail: '#c8364d',
  multifamily: '#1f8a7d',
  mixed_use: '#7d4fc9',
  hotel: '#d18e12',
  industrial: '#5c5c5c',
  development: '#bd6a3f',
};

export type MapLayer = 'dots' | 'heat';

interface Props {
  ds: MarketDataset;
  rows: ScoredListing[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  units: UnitView;
  layer: MapLayer;
  heat: StatRow[];
  heatMetric: 'ppa' | 'cap';
}

function radiusFor(price: number): number {
  // Area-true: radius grows with the square root of price, 3–12 px.
  return Math.max(3, Math.min(12, 2.2 + Math.sqrt(price / 1e6) * 0.9));
}

/** Sequential single-hue ramp (light → dark evergreen) for the heat layer. */
const RAMP = ['#dbe9e2', '#b8d3c6', '#8bb5a2', '#5f957f', '#407862', '#234f40', '#142f27'];

export function MarketMap({ ds, rows, selectedId, onSelect, units, layer, heat, heatMetric }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const dots = useRef<L.LayerGroup | null>(null);
  const outlines = useRef<L.LayerGroup | null>(null);
  const renderer = useRef<L.Canvas | null>(null);
  const outlineRenderer = useRef<L.Canvas | null>(null);
  const [offline, setOffline] = useState(false);
  const [keyOpen, setKeyOpen] = useState(() => typeof window === "undefined" || window.innerWidth >= 640);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  // Create the map once per market.
  useEffect(() => {
    if (!el.current) return;
    const m = L.map(el.current, { center: ds.market.center, zoom: ds.market.zoom, preferCanvas: true, zoomControl: true, attributionControl: true });
    renderer.current = L.canvas({ padding: 0.3 });
    // Offline outlines get their own pane and canvas, under the listing dots (overlayPane is 400).
    m.createPane('outlines').style.zIndex = '350';
    outlineRenderer.current = L.canvas({ padding: 0.3, pane: 'outlines' });
    let errors = 0;
    const tiles = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
    });
    tiles.on('tileerror', () => {
      errors++;
      if (errors >= 3) setOffline(true);
    });
    tiles.on('tileload', () => {
      errors = 0;
      setOffline(false);
    });
    tiles.addTo(m);
    if (!navigator.onLine) setOffline(true);
    dots.current = L.layerGroup().addTo(m);
    outlines.current = L.layerGroup();
    map.current = m;
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      m.remove();
      map.current = null;
    };
  }, [ds.id, ds.market.center, ds.market.zoom]);

  // Offline: draw the bundled outlines so the dots still have a geography.
  useEffect(() => {
    const m = map.current;
    const g = outlines.current;
    if (!m || !g) return;
    g.clearLayers();
    if (!offline) {
      g.remove();
      return;
    }
    const shapes = ds.id === 'nyc' ? NYC_OUTLINES : LONDON_OUTLINES;
    for (const s of shapes) {
      L.polygon(s.rings, { color: '#9d968a', weight: 1.2, fillColor: '#f0ede6', fillOpacity: 1, interactive: false, pane: 'outlines', renderer: outlineRenderer.current! }).addTo(g);
    }
    if (ds.id === 'london') L.polyline(THAMES, { color: '#8fb3c9', weight: 4, interactive: false, pane: 'outlines', renderer: outlineRenderer.current! }).addTo(g);
    g.addTo(m);
  }, [offline, ds.id]);

  // Dots or heat.
  useEffect(() => {
    const g = dots.current;
    if (!g) return;
    g.clearLayers();
    if (layer === 'heat') {
      const vals = heat.map((h) => (heatMetric === 'ppa' ? h.medianAskPerArea : h.medianCapRate)).filter((v): v is number => v != null);
      const lo = Math.min(...vals);
      const hi = Math.max(...vals);
      for (const h of heat) {
        const v = heatMetric === 'ppa' ? h.medianAskPerArea : h.medianCapRate;
        const sm = h.submarketId ? ds.submarketById.get(h.submarketId) : null;
        if (v == null || !sm) continue;
        const t = hi === lo ? 0.5 : (v - lo) / (hi - lo);
        const color = RAMP[Math.min(RAMP.length - 1, Math.floor(t * RAMP.length))];
        L.circle([sm.lat, sm.lng], { radius: ds.id === 'nyc' ? 900 : 1300, color: '#ffffff', weight: 2, fillColor: color, fillOpacity: 0.85, renderer: renderer.current! })
          .bindTooltip(
            `<strong>${sm.name}</strong><br/>${heatMetric === 'ppa' ? `Median ask ${perArea(v, units)}` : `Median sale cap ${(v * 100).toFixed(2)}%`}<br/>${h.inventory} active listings`,
            { direction: 'top' },
          )
          .addTo(g);
      }
      return;
    }
    // Selected last so it draws on top.
    const ordered = [...rows].sort((a, b) => Number(a.fact.id === selectedId) - Number(b.fact.id === selectedId));
    for (const s of ordered) {
      const f = s.fact;
      const sel = f.id === selectedId;
      L.circleMarker([f.property.lat, f.property.lng], {
        renderer: renderer.current!,
        radius: radiusFor(f.listing.askingPrice * units.moneyFactor) + (sel ? 3 : 0),
        color: sel ? '#0d201a' : '#ffffff',
        weight: sel ? 3 : 1.2,
        fillColor: CLASS_COLOR[f.property.assetClass],
        fillOpacity: sel ? 1 : 0.82,
      })
        .bindTooltip(`<strong>${f.property.buildingName ?? f.property.address}</strong><br/>${ASSET_LABEL[f.property.assetClass]} · ${moneyShort(f.listing.askingPrice, units)} · fit ${s.fit.score}`, { direction: 'top' })
        .on('click', () => onSelectRef.current(f.id))
        .addTo(g);
    }
  }, [rows, selectedId, layer, heat, heatMetric, units, ds]);

  // Zoom to the results when a search narrows them; back to the whole market when it clears.
  const lastBounds = useRef('');
  useEffect(() => {
    const m = map.current;
    if (!m || layer !== 'dots') return;
    const all = rows.length >= ds.active.length;
    let key = 'all';
    let b: L.LatLngBounds | null = null;
    if (!all && rows.length > 0) {
      b = L.latLngBounds(rows.map((s) => [s.fact.property.lat, s.fact.property.lng] as [number, number]));
      key = b.toBBoxString();
    }
    if (key === lastBounds.current) return;
    const first = lastBounds.current === '';
    lastBounds.current = key;
    if (first && all) return;
    if (b) m.flyToBounds(b.pad(0.15), { maxZoom: 14, duration: 0.6 });
    else if (all) m.flyTo(ds.market.center, ds.market.zoom, { duration: 0.6 });
  }, [rows, layer, ds]);

  // Pan to the selected listing.
  useEffect(() => {
    const m = map.current;
    const f = selectedId ? ds.factById.get(selectedId) : null;
    if (m && f && !m.getBounds().pad(-0.15).contains([f.property.lat, f.property.lng])) m.panTo([f.property.lat, f.property.lng]);
  }, [selectedId, ds]);

  return (
    <div className="relative isolate z-0 h-full min-h-[320px] overflow-hidden rounded-xl ring-1 ring-slate-200">
      <div ref={el} className="absolute inset-0 z-0 bg-[#eef1ee]" role="region" aria-label={`Map of ${rows.length} listings`} />
      {offline && (
        <div className="absolute top-2 left-1/2 z-[500] -translate-x-1/2 rounded-full bg-white/95 px-3 py-1 text-[11.5px] font-semibold text-slate-700 shadow ring-1 ring-slate-200">
          Map tiles offline · showing bundled outlines
        </div>
      )}
      {!keyOpen ? (
        <button type="button" onClick={() => setKeyOpen(true)} className="absolute bottom-6 left-2 z-[500] rounded-lg bg-white/95 px-2.5 py-1 text-[11.5px] font-semibold text-slate-700 shadow ring-1 ring-slate-200">
          Key
        </button>
      ) : (
        <div className="absolute bottom-6 left-2 z-[500]">
          <button type="button" aria-label="Hide the key" onClick={() => setKeyOpen(false)} className="absolute -top-2 -right-2 z-10 flex h-5 w-5 items-center justify-center rounded-full bg-white text-[11px] text-slate-500 shadow ring-1 ring-slate-200 hover:text-slate-900">
            ×
          </button>
          {layer === 'dots' ? (
            <div className="rounded-lg bg-white/95 px-2.5 py-2 text-[11px] shadow ring-1 ring-slate-200">
              <div className="grid grid-cols-2 gap-x-3 gap-y-0.5">
                {ASSET_CLASSES.map((c) => (
                  <span key={c} className="flex items-center gap-1.5 text-slate-700">
                    <span className="h-2.5 w-2.5 rounded-full ring-1 ring-white" style={{ background: CLASS_COLOR[c] }} />
                    {ASSET_LABEL[c]}
                  </span>
                ))}
              </div>
              <div className="mt-1 text-slate-500">Dot size = asking price</div>
            </div>
          ) : (
            <div className="rounded-lg bg-white/95 px-2.5 py-2 text-[11px] shadow ring-1 ring-slate-200">
              <div className="text-slate-700">{heatMetric === 'ppa' ? 'Median asking price per area' : 'Median sale cap rate (12 months)'}</div>
              <div className="mt-1 flex items-center gap-1">
                <span className="text-slate-500">Low</span>
                {RAMP.map((c) => (
                  <span key={c} className={cx('h-2.5 w-4')} style={{ background: c }} />
                ))}
                <span className="text-slate-500">High</span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
