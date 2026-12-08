import { useEffect, useRef, type ReactNode } from 'react';
import type { ScoredListing } from '../../shared/marketAnalytics';
import { isNew } from '../../shared/marketAnalytics';
import type { MarketDataset } from '../../shared/marketDataset';
import { ASSET_LABEL, OWNER_LABEL } from '../../shared/marketTypes';
import { area, money, moneyShort, perArea, type UnitView } from '../../shared/marketUnits';
import { daysBetween, toUtcMs } from '../../shared/dates';
import { fmtDate } from '../../shared/format';
import { Badge, cx } from '../components/ui';
import { FitBadge, SignalChip } from './bits';

const pct = (x: number | null | undefined, d = 1) => (x == null ? '—' : `${(x * 100).toFixed(d)}%`);

function Fact({ label, children, sub }: { label: string; children: ReactNode; sub?: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-medium tracking-[0.04em] text-slate-500 uppercase">{label}</dt>
      <dd className="tnum mt-0.5 truncate text-[13.5px] font-semibold text-slate-900">{children}</dd>
      {sub && <dd className="truncate text-[11.5px] text-slate-500">{sub}</dd>}
    </div>
  );
}

function H({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-2 flex items-baseline justify-between gap-3">
      <h4 className="text-[13px] font-bold tracking-[-0.005em] text-slate-900">{children}</h4>
      {aside && <span className="text-[11.5px] text-slate-500">{aside}</span>}
    </div>
  );
}

function PriceChart({ s, units, asOf }: { s: ScoredListing; units: UnitView; asOf: string }) {
  const f = s.fact;
  const start = f.listing.listedOn;
  const first = f.priceCuts[0]?.oldPrice ?? f.listing.askingPrice;
  const steps: { d: string; p: number }[] = [{ d: start, p: first }, ...f.priceCuts.map((h) => ({ d: h.changedOn, p: h.newPrice }))];
  const t0 = toUtcMs(start);
  const t1 = Math.max(toUtcMs(asOf), t0 + 86_400_000);
  const hi = Math.max(...steps.map((x) => x.p));
  const lo = Math.min(...steps.map((x) => x.p)) * 0.97;
  const W = 480;
  const Hh = 90;
  const x = (d: string) => 8 + ((toUtcMs(d) - t0) / (t1 - t0)) * (W - 16);
  const y = (p: number) => (hi === lo ? Hh / 2 : 10 + (1 - (p - lo) / (hi - lo)) * (Hh - 24));
  let path = `M${x(steps[0].d)},${y(steps[0].p)}`;
  for (let i = 1; i < steps.length; i++) path += ` H${x(steps[i].d)} V${y(steps[i].p)}`;
  path += ` H${x(asOf)}`;
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${Hh}`} className="w-full" role="img" aria-label={`Asking price history: ${steps.length - 1} changes`}>
        <line x1="8" x2={W - 8} y1={Hh - 12} y2={Hh - 12} stroke="#e4dfd5" />
        <path d={path} fill="none" stroke="#2e604e" strokeWidth="2" strokeLinejoin="round" />
        {steps.map((st, i) => (
          <circle key={i} cx={x(st.d)} cy={y(st.p)} r="4" fill={i === 0 ? '#ffffff' : '#bd6a3f'} stroke={i === 0 ? '#2e604e' : '#ffffff'} strokeWidth="2">
            <title>{`${fmtDate(st.d)}: ${money(st.p, units)}`}</title>
          </circle>
        ))}
        <text x="8" y={Hh - 1} fontSize="10" fill="#6f695f">
          Listed {fmtDate(start)}
        </text>
        <text x={W - 8} y={Hh - 1} fontSize="10" fill="#6f695f" textAnchor="end">
          Today {moneyShort(f.listing.askingPrice, units)}
        </text>
      </svg>
      {f.priceCuts.length > 0 && (
        <figcaption className="mt-1 space-y-0.5 text-[12px] text-slate-600">
          {f.priceCuts.map((h) => (
            <div key={h.id} className="tnum flex justify-between gap-3">
              <span>
                {fmtDate(h.changedOn)} <span className="font-mono text-[10.5px] text-slate-400">{h.id}</span>
              </span>
              <span>
                {moneyShort(h.oldPrice, units)} → {moneyShort(h.newPrice, units)} ({pct(h.newPrice / h.oldPrice - 1)})
              </span>
            </div>
          ))}
        </figcaption>
      )}
    </figure>
  );
}

export function ListingDrawer({
  s,
  ds,
  units,
  onClose,
  actions,
}: {
  s: ScoredListing;
  ds: MarketDataset;
  units: UnitView;
  onClose: () => void;
  actions?: ReactNode;
}) {
  const f = s.fact;
  const p = f.property;
  const l = f.listing;
  const ref = useRef<HTMLDivElement>(null);
  const broker = ds.tables.brokers.find((b) => b.id === l.brokerId);
  const source = ds.tables.sources.find((x) => x.id === l.sourceId);

  useEffect(() => {
    ref.current?.focus();
    ref.current?.scrollTo({ top: 0 });
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [f.id, onClose]);

  const groups = ['Mandate', 'Pricing', 'Signals'] as const;
  const c = s.comps;

  return (
    <div className="fixed inset-0 z-[60] flex justify-end" role="dialog" aria-modal="true" aria-label={`Listing ${f.id}`}>
      <button type="button" aria-label="Close listing" className="absolute inset-0 animate-fade-in bg-ink-950/30" onClick={onClose} />
      <div ref={ref} tabIndex={-1} className="relative h-full w-full max-w-[620px] animate-panel-in overflow-y-auto bg-slate-50 shadow-2xl outline-none">
        <header className="sticky top-0 z-10 border-b border-slate-200 bg-white px-4 py-3 sm:px-5">
          <div className="flex items-start gap-3">
            <FitBadge score={s.fit.score} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-slate-500">
                <span className="font-mono">{f.id}</span>
                {isNew(f) && <Badge tone="brand">New since yesterday</Badge>}
                {s.fit.inBuyBox ? <Badge tone="ok">In buy box</Badge> : <Badge>Outside buy box</Badge>}
              </div>
              <h3 className="mt-0.5 truncate font-serif text-[21px] leading-tight font-medium text-slate-900">{p.buildingName ?? p.address}</h3>
              <p className="truncate text-[12.5px] text-slate-600">
                {p.buildingName ? `${p.address} · ` : ''}
                {f.submarket.name}, {f.submarket.district} · {ASSET_LABEL[p.assetClass]}
                {p.buildingClass ? ` · Class ${p.buildingClass}` : ''}
              </p>
            </div>
            <button type="button" onClick={onClose} aria-label="Close" className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900">
              <svg viewBox="0 0 16 16" className="h-4 w-4" aria-hidden="true">
                <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
            </button>
          </div>
          {actions && <div className="mt-3 flex flex-wrap gap-2">{actions}</div>}
        </header>

        <div className="space-y-4 px-4 py-4 sm:px-5">
          {s.signals.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {s.signals.map((h) => (
                <SignalChip key={h.key} k={h.key} title={h.value} />
              ))}
            </div>
          )}

          <section className="rounded-xl bg-white p-4 ring-1 ring-slate-200">
            <H aside={`Source: ${source?.name ?? l.sourceId} · updated ${fmtDate(l.updatedAt)}`}>Facts</H>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
              <Fact label="Asking price">{money(l.askingPrice, units)}</Fact>
              <Fact label={p.assetClass === 'development' ? 'Per buildable area' : 'Price per area'}>{perArea(f.pricePerArea, units)}</Fact>
              <Fact label="Going-in cap rate" sub="NOI ÷ asking price">
                {pct(f.capRate, 2)}
              </Fact>
              <Fact label="NOI in place">{money(l.noiInPlace, units)}</Fact>
              <Fact label="Occupancy">{pct(l.occupancy)}</Fact>
              <Fact label="WALT">{l.waltYears != null ? `${l.waltYears.toFixed(1)} yrs` : '—'}</Fact>
              <Fact label="In-place rent" sub={l.marketRent ? `Market ${perArea(l.marketRent, units, 2)}` : undefined}>
                {perArea(l.inPlaceRent, units, 2)}
              </Fact>
              <Fact label="Rolling in 24 months">{pct(l.rollover24mShare)}</Fact>
              <Fact label="Top tenant">{pct(l.topTenantShare)}</Fact>
              <Fact label="Gross area">{area(p.grossArea, units)}</Fact>
              <Fact label="Lot">{area(p.lotArea, units)}</Fact>
              <Fact label="Built / renovated">{p.yearBuilt ? `${p.yearBuilt}${p.yearRenovated ? ` / ${p.yearRenovated}` : ''}` : '—'}</Fact>
              <Fact label="Zoning" sub={`FAR ${p.builtFar} built of ${p.allowedFar} allowed`}>
                {p.zoning}
              </Fact>
              <Fact label="Floors">{p.floors ?? '—'}</Fact>
              <Fact label="On market" sub={`Listed ${fmtDate(l.listedOn)}`}>
                {f.daysOnMarket} days
              </Fact>
              <Fact label="Owner" sub={OWNER_LABEL[f.owner.ownerType]}>
                {f.owner.name}
              </Fact>
              <Fact label="Broker" sub={broker?.firm}>
                {broker?.name ?? '—'}
              </Fact>
            </dl>
          </section>

          <section className="rounded-xl bg-white p-4 ring-1 ring-slate-200">
            <H aside={`${f.priceCuts.length} cut${f.priceCuts.length === 1 ? '' : 's'}`}>Price history</H>
            <PriceChart s={s} units={units} asOf={ds.asOf} />
          </section>

          <section className="rounded-xl bg-white p-4 ring-1 ring-slate-200">
            <H>Debt on record</H>
            {f.loan ? (
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
                <Fact label="Lender type">{f.loan.lenderType.replace('_', ' ')}</Fact>
                <Fact label="Balance" sub={`${pct(f.loan.balance / l.askingPrice)} of asking`}>
                  {moneyShort(f.loan.balance, units)}
                </Fact>
                <Fact label="Rate">{pct(f.loan.rate, 2)}</Fact>
                <Fact label="Matures" sub={`${daysBetween(ds.asOf, f.loan.maturityDate)} days`}>
                  {fmtDate(f.loan.maturityDate)}
                </Fact>
              </dl>
            ) : (
              <p className="text-[13px] text-slate-500">No recorded mortgage.</p>
            )}
          </section>

          <section className="rounded-xl bg-white p-4 ring-1 ring-slate-200">
            <H aside="Each rule, its threshold and the rows it read">Signals that fired</H>
            {s.signals.length === 0 ? (
              <p className="text-[13px] text-slate-500">None of the eight signals fired for this listing.</p>
            ) : (
              <ul className="space-y-3">
                {s.signals.map((h) => (
                  <li key={h.key} className="rounded-lg bg-slate-50 p-3 ring-1 ring-slate-200">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <SignalChip k={h.key} />
                      <span className="tnum text-[12.5px] font-semibold text-slate-900">{h.value}</span>
                    </div>
                    <p className="mt-1.5 text-[12px] text-slate-600">
                      <span className="font-semibold text-slate-700">Formula:</span> {h.formula}. <span className="font-semibold text-slate-700">Threshold:</span> {h.threshold}.
                    </p>
                    <p className="mt-1 text-[11.5px] text-slate-500">
                      Rows: {h.sources.slice(0, 6).map((x) => `${x.table}.${x.id}`).join(', ')}
                      {h.sources.length > 6 ? ` and ${h.sources.length - 6} more` : ''}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-xl bg-white p-4 ring-1 ring-slate-200">
            <H aside={c ? `${c.comps.length} closed sales${c.relaxed ? ' (rules widened)' : ''}` : undefined}>Comps</H>
            {!c ? (
              <p className="text-[13px] text-slate-500">Fewer than three comparable sales, so no comps-based value.</p>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <Fact label="Comps price per area">{perArea(c.weightedPricePerArea, units)}</Fact>
                  <Fact label="Implied value" sub={`${moneyShort(c.impliedLow, units)} – ${moneyShort(c.impliedHigh, units)}`}>
                    {moneyShort(c.impliedValue, units)}
                  </Fact>
                  <Fact label="Asking vs comps">
                    <span className={cx(c.gap <= -0.15 ? 'text-ink-700' : c.gap >= 0.1 ? 'text-brass-700' : '')}>
                      {pct(Math.abs(c.gap))} {c.gap <= 0 ? 'below' : 'above'}
                    </span>
                  </Fact>
                </div>
                <p className="mt-2 text-[11.5px] text-slate-500">
                  {c.formula}. Same asset class, same or adjacent submarket in the same {ds.id === 'nyc' ? 'borough' : 'district'}, size within ±30%, closed in the last 24 months.
                  {c.weightedCapRate != null && ` Weighted comps cap rate ${pct(c.weightedCapRate, 2)}.`}
                </p>
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full min-w-[480px] text-[12px]">
                    <thead className="text-left text-[10.5px] tracking-[0.05em] text-slate-500 uppercase">
                      <tr className="border-b border-slate-100">
                        <th className="py-1.5 pr-2 font-semibold">Sale</th>
                        <th className="py-1.5 pr-2 font-semibold">Closed</th>
                        <th className="py-1.5 pr-2 text-right font-semibold">Price</th>
                        <th className="py-1.5 pr-2 text-right font-semibold" title="Location-adjusted">Per area*</th>
                        <th className="py-1.5 pr-2 text-right font-semibold">Cap</th>
                        <th className="py-1.5 text-right font-semibold">Similarity</th>
                      </tr>
                    </thead>
                    <tbody>
                      {c.comps.map((x) => (
                        <tr key={x.sale.sale.id} className="border-b border-slate-50 align-top">
                          <td className="py-1.5 pr-2">
                            <div className="font-medium text-slate-900">{x.sale.property.buildingName ?? x.sale.property.address}</div>
                            <div className="text-[11px] text-slate-500">
                              {x.sale.submarket.name} · {area(x.sale.property.grossArea, units)} · {x.sale.sale.id}
                            </div>
                          </td>
                          <td className="tnum py-1.5 pr-2 whitespace-nowrap text-slate-600">{fmtDate(x.sale.sale.closedOn)}</td>
                          <td className="tnum py-1.5 pr-2 text-right text-slate-800">{moneyShort(x.sale.sale.price, units)}</td>
                          <td className="tnum py-1.5 pr-2 text-right text-slate-800" title={`Raw ${perArea(x.sale.pricePerArea, units)} × location ${x.locationAdj.toFixed(3)}`}>
                            {perArea(x.adjustedPricePerArea, units)}
                          </td>
                          <td className="tnum py-1.5 pr-2 text-right text-slate-600">{pct(x.sale.sale.capRate, 2)}</td>
                          <td className="tnum py-1.5 text-right font-semibold text-slate-900">{x.similarity.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="mt-1 text-[11px] text-slate-500">* Comp price per area × (this submarket’s location index ÷ the comp’s). Hover a value for the raw figure.</p>
                </div>
              </>
            )}
          </section>

          <section className="rounded-xl bg-white p-4 ring-1 ring-slate-200">
            <H aside="Every point itemized">Fit score: {s.fit.score} / 100</H>
            <div className="space-y-3">
              {groups.map((g) => {
                const ls = s.fit.lines.filter((x) => x.group === g);
                const sum = ls.reduce((a, x) => a + x.points, 0);
                const max = g === 'Mandate' ? 30 : g === 'Pricing' ? 25 : 45;
                return (
                  <div key={g}>
                    <div className="flex items-center justify-between text-[12px] font-bold text-slate-700">
                      <span>{g}</span>
                      <span className="tnum">
                        {Math.round(sum * 10) / 10} / {max}
                      </span>
                    </div>
                    {ls.length === 0 ? (
                      <p className="text-[12px] text-slate-500">No signals the buy box counts.</p>
                    ) : (
                      <ul className="mt-1 space-y-1">
                        {ls.map((x) => (
                          <li key={x.label} className="grid grid-cols-[1fr_auto] gap-x-3 text-[12px]">
                            <span className="text-slate-700">
                              {x.label} <span className="text-slate-500">· {x.detail}</span>
                            </span>
                            <span className="tnum font-semibold text-slate-900">
                              +{x.points} <span className="font-normal text-slate-400">/ {x.max}</span>
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
          <p className="pb-6 text-center text-[11px] text-slate-500">Fictional sample data. Figures computed by SubNest’s code from the rows shown; not investment advice.</p>
        </div>
      </div>
    </div>
  );
}
