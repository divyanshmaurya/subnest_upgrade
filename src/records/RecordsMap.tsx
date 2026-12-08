import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { NYC_OUTLINES } from '../market/outlines';

export interface MapPoint {
  id: string;
  lat: number;
  lng: number;
  color: string;
  label: string;
}

const CENTER: [number, number] = [40.758, -73.982];

/**
 * Buildings on a canvas map, clustered by screen grid below street zoom so thousands of points
 * never become thousands of DOM nodes.
 */
export function RecordsMap({ points, selectedId, onSelect, legend }: { points: MapPoint[]; selectedId: string | null; onSelect: (id: string) => void; legend?: { color: string; label: string }[] }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const renderer = useRef<L.Canvas | null>(null);
  const [zoom, setZoom] = useState(13);
  const [offline, setOffline] = useState(false);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  useEffect(() => {
    if (!el.current) return;
    const m = L.map(el.current, { center: CENTER, zoom: 13, preferCanvas: true });
    renderer.current = L.canvas({ padding: 0.3 });
    let errors = 0;
    // OpenStreetMap's standard tiles: no key needed (the CARTO basemaps now require one). Greyed in CSS so the dots read.
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      className: 'subnest-tiles',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
    });
    tiles.on('tileerror', () => ++errors >= 3 && setOffline(true));
    tiles.on('tileload', () => {
      errors = 0;
      setOffline(false);
    });
    tiles.addTo(m);
    layer.current = L.layerGroup().addTo(m);
    m.on('zoomend moveend', () => setZoom(m.getZoom() + Math.random() * 1e-6));
    map.current = m;
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      m.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    const m = map.current;
    if (!m || !offline) return;
    const g = L.layerGroup(NYC_OUTLINES.map((s) => L.polygon(s.rings, { color: '#9d968a', weight: 1.2, fillColor: '#f0ede6', fillOpacity: 1, interactive: false }))).addTo(m);
    g.eachLayer((l) => (l as L.Polygon).bringToBack());
    return () => {
      g.remove();
    };
  }, [offline]);

  useEffect(() => {
    const m = map.current;
    const g = layer.current;
    if (!m || !g) return;
    g.clearLayers();
    const z = Math.round(zoom);
    if (z < 15 && points.length > 300) {
      // Grid clusters in screen space.
      const cell = 44;
      const cells = new Map<string, { n: number; lat: number; lng: number; ids: string[]; color: string }>();
      for (const p of points) {
        const pt = m.project([p.lat, p.lng], z);
        const k = `${Math.floor(pt.x / cell)}:${Math.floor(pt.y / cell)}`;
        const c = cells.get(k);
        if (c) {
          c.n++;
          c.lat += p.lat;
          c.lng += p.lng;
          if (c.ids.length < 4) c.ids.push(p.label);
        } else cells.set(k, { n: 1, lat: p.lat, lng: p.lng, ids: [p.label], color: p.color });
      }
      for (const c of cells.values()) {
        const lat = c.lat / c.n;
        const lng = c.lng / c.n;
        if (c.n === 1) {
          L.circleMarker([lat, lng], { renderer: renderer.current!, radius: 5, color: '#fff', weight: 1.2, fillColor: c.color, fillOpacity: 0.9 })
            .bindTooltip(c.ids[0], { direction: 'top' })
            .addTo(g);
          continue;
        }
        L.circleMarker([lat, lng], { renderer: renderer.current!, radius: Math.min(22, 7 + Math.sqrt(c.n) * 1.6), color: '#fff', weight: 2, fillColor: '#1b3e33', fillOpacity: 0.82 })
          .bindTooltip(`${c.n} buildings. Zoom in to see each.`, { direction: 'top' })
          .on('click', () => m.setView([lat, lng], Math.min(17, z + 2)))
          .addTo(g);
      }
      return;
    }
    const ordered = [...points].sort((a, b) => Number(a.id === selectedId) - Number(b.id === selectedId));
    for (const p of ordered) {
      const sel = p.id === selectedId;
      L.circleMarker([p.lat, p.lng], { renderer: renderer.current!, radius: sel ? 9 : 6, color: sel ? '#0d201a' : '#fff', weight: sel ? 3 : 1.2, fillColor: p.color, fillOpacity: 0.92 })
        .bindTooltip(p.label, { direction: 'top' })
        .on('click', () => onSelectRef.current(p.id))
        .addTo(g);
    }
  }, [points, selectedId, zoom]);

  return (
    <div className="relative isolate h-full overflow-hidden rounded-xl ring-1 ring-slate-200">
      <div ref={el} className="h-full w-full bg-stone-100" role="application" aria-label="Map of buildings. Use the table for keyboard access." />
      {legend && legend.length > 0 && (
        <div className="pointer-events-none absolute bottom-2 left-2 z-[500] flex flex-wrap gap-x-3 gap-y-1 rounded-md bg-white/90 px-2 py-1 text-[11px] text-slate-700 shadow-sm ring-1 ring-slate-200">
          {legend.map((l) => (
            <span key={l.label} className="flex items-center gap-1">
              <span className="size-2.5 rounded-full" style={{ background: l.color }} />
              {l.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
