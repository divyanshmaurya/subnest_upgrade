import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Building, RecordedDocument, SecLoan } from '../../shared/records/types';
import { fmtDate, fmtInt, fmtMoney, fmtMoneyShort } from '../../shared/format';
import { seenBefore } from '../../shared/pipeline';
import { screenConversion } from '../../shared/conversionScreen';
import { nearbyComps, type CompsResult } from '../../shared/comps';
import { SAME_OWNER_LABEL, sameOwnerBuildings } from '../../shared/sameOwner';
import { Badge, Button, cx } from '../components/ui';
import { useWorkspace } from '../state/Workspace';
import type { RecordsData } from './useRecordsData';
import { ACRIS_DOC_URL, cachedDocs, fetchDocs, type LiveDocs } from './liveAcris';
import { useRecords } from './RecordsState';
import { useWatchlist } from './prefs';
import { ASSET_TEXT, bblText, DATASET_URL, docClassText, gsf, unknown, yearsSince } from './text';
import { useAnalytics } from './useAnalytics';
import { AlertBadges, AppraisalBody, FinanceBody, OwnershipTimeline, OwnerBody } from './AnalyticsSections';

export function Fact({ label, children, sub }: { label: string; children: ReactNode; sub?: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-medium tracking-[0.04em] text-slate-500 uppercase">{label}</dt>
      <dd className="tnum mt-0.5 text-[13.5px] font-semibold break-words text-slate-900">{children}</dd>
      {sub && <dd className="text-[11.5px] text-slate-500">{sub}</dd>}
    </div>
  );
}

/** A profile section: its source and date on the right; one plain line when the source has nothing. */
export function Section({ title, source, children, empty }: { title: string; source: ReactNode; children?: ReactNode; empty?: string | null }) {
  return (
    <section className="rounded-xl bg-white px-4 py-3.5 ring-1 ring-slate-200">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h4 className="text-[13.5px] font-bold text-slate-900">{title}</h4>
        <span className="text-[11.5px] text-slate-500">{source}</span>
      </div>
      {empty ? <p className="text-[12.5px] text-slate-600">{empty}</p> : children}
    </section>
  );
}

export function PublicRecordBadge({ href }: { href?: string }) {
  const b = (
    <Badge tone="info" title="Stored as published by the public source">
      Public record
    </Badge>
  );
  return href ? (
    <a href={href} target="_blank" rel="noreferrer" className="inline-flex">
      {b}
    </a>
  ) : (
    b
  );
}

export function SourceLine({ id }: { id: string }) {
  const r = useRecords();
  const s = r.source(id);
  if (!s) return <span>Not loaded yet</span>;
  return (
    <span>
      <a className="underline decoration-slate-300 underline-offset-2 hover:text-slate-700" href={s.url || DATASET_URL(s.dataset)} target="_blank" rel="noreferrer">
        {s.name}
      </a>
      {s.publisherUpdated ? ` · updated ${fmtDate(s.publisherUpdated)}` : ''}
      {s.period ? ` · ${s.period}` : ''}
    </span>
  );
}

function DocRow({ d, b }: { d: RecordedDocument; b: Building }) {
  const ppsf = d.docClass === 'deed' && d.amount && b.grossSf ? d.amount / b.grossSf : null;
  return (
    <li className="py-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-[13px] font-semibold text-slate-900">
          {docClassText(d)}
          <span className="ml-1.5 text-[11.5px] font-normal text-slate-500">{d.docLabel}</span>
        </span>
        <span className="tnum text-[13px] font-semibold text-slate-900">{d.amount ? fmtMoney(d.amount) : 'No amount recorded'}</span>
      </div>
      <div className="mt-0.5 flex flex-wrap items-baseline justify-between gap-x-3 text-[12px] text-slate-600">
        <span>
          {fmtDate(d.recordedOn ?? d.documentDate)}
          {ppsf ? ` · ${fmtMoney(Math.round(ppsf))} per gross SF (city record)` : ''}
        </span>
        <a href={ACRIS_DOC_URL(d.id)} target="_blank" rel="noreferrer" className="font-semibold text-ink-700 hover:underline">
          City document ↗
        </a>
      </div>
      {(d.party1.length > 0 || d.party2.length > 0) && (
        <div className="mt-1 grid gap-x-4 text-[12px] text-slate-700 sm:grid-cols-2">
          {d.party1.length > 0 && (
            <div>
              <span className="text-slate-500">{d.roles[0]}: </span>
              {d.party1.slice(0, 3).join('; ')}
            </div>
          )}
          {d.party2.length > 0 && (
            <div>
              <span className="text-slate-500">{d.roles[1]}: </span>
              {d.party2.slice(0, 3).join('; ')}
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function Documents({ b, snapshot, today }: { b: Building; snapshot: RecordedDocument[]; today: string }) {
  const [live, setLive] = useState<LiveDocs | null>(() => cachedDocs(b.bbl));
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [view, setView] = useState<'timeline' | 'list'>('timeline');
  const load = () => {
    setState('loading');
    fetchDocs(b.bbl).then(
      (d) => {
        setLive(d);
        setState('idle');
      },
      () => setState('error'),
    );
  };
  useEffect(() => {
    if (!cachedDocs(b.bbl)) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [b.bbl]);
  const docs = (live?.docs ?? snapshot).filter((d) => d.docClass !== 'satisfaction' && d.docClass !== 'other');
  const lastMortgage = docs.find((d) => d.docClass === 'mortgage');
  return (
    <Section
      title={view === 'timeline' ? 'Ownership history' : 'Recorded documents'}
      source={
        <span className="flex flex-wrap items-center gap-2">
          <span className="inline-flex rounded-md ring-1 ring-slate-200" role="group" aria-label="Show">
            {(['timeline', 'list'] as const).map((v) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={cx('px-2 py-0.5 font-semibold', view === v ? 'bg-ink-800 text-white' : 'text-slate-600 hover:bg-slate-50', v === 'timeline' ? 'rounded-l-md' : 'rounded-r-md')}>
                {v === 'timeline' ? 'Timeline' : 'All documents'}
              </button>
            ))}
          </span>
          <span>ACRIS · {live ? `fetched ${fmtDate(live.fetchedAt)} ${new Date(live.fetchedAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}` : 'snapshot'}</span>
          <button type="button" onClick={load} disabled={state === 'loading'} className="font-semibold text-ink-700 hover:underline disabled:opacity-50">
            {state === 'loading' ? 'Loading…' : 'Refresh'}
          </button>
        </span>
      }
    >
      {state === 'error' && <p className="mb-2 text-[12px] text-amber-800">The city's records could not be reached just now. Showing {live ? 'the copy saved on this device' : 'what the snapshot holds'}.</p>}
      {state === 'loading' && !live && docs.length === 0 ? (
        <p className="text-[12.5px] text-slate-500">Fetching this lot's deeds and mortgages from the city…</p>
      ) : view === 'timeline' && (live?.docs ?? snapshot).length > 0 ? (
        <>
          <OwnershipTimeline docs={live?.docs ?? snapshot} today={today} />
          {!live && <p className="mt-1 text-[11.5px] text-slate-500">From the snapshot (large deeds and mortgages only). The full history loads from the city when it can be reached.</p>}
        </>
      ) : docs.length === 0 ? (
        <p className="text-[12.5px] text-slate-600">
          No deeds or mortgages are recorded on this lot. The building may be a condominium, where documents sit on unit lots, or it may be recorded under another lot.
        </p>
      ) : (
        <>
          {lastMortgage && (
            <p className="mb-1 text-[12.5px] text-slate-700">
              Years since the last recorded mortgage: <b className="tnum">{yearsSince(lastMortgage.recordedOn ?? lastMortgage.documentDate)}</b>{' '}
              <span className="text-slate-500">(recorded documents do not state a maturity date)</span>
            </p>
          )}
          <ul className="divide-y divide-slate-100">
            {docs.slice(0, 25).map((d) => (
              <DocRow key={d.id} d={d} b={b} />
            ))}
          </ul>
          {docs.length > 25 && <p className="mt-1 text-[12px] text-slate-500">{docs.length - 25} older documents not shown.</p>}
          {!live && <p className="mt-1 text-[11.5px] text-slate-500">Snapshot: large deeds and mortgages only (see Data page for thresholds).</p>}
        </>
      )}
    </Section>
  );
}

export function LoanCard({ l, bbl }: { l: SecLoan; bbl?: string }) {
  const props = bbl ? l.properties.filter((p) => p.bbl === bbl) : l.properties;
  const p = props[0] ?? l.properties[0];
  return (
    <div className="rounded-lg bg-slate-50 px-3 py-2.5 ring-1 ring-slate-200">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-[12.5px] font-semibold text-slate-900">{l.trust}</span>
        <a href={l.filingUrl} target="_blank" rel="noreferrer" className="text-[12px] font-semibold text-ink-700 hover:underline">
          Filing ↗
        </a>
      </div>
      <p className="text-[11.5px] text-slate-500">Loan {l.assetNumber} · reporting period ending {fmtDate(l.periodEnd)}</p>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
        <Fact label="Balance in this trust">{fmtMoneyShort(l.balance)}</Fact>
        <Fact label="Rate">{l.rate != null ? `${(l.rate * 100).toFixed(2)}%` : unknown}</Fact>
        <Fact label="Maturity">{fmtDate(l.maturity)}</Fact>
        <Fact label="Payment status">{l.paymentStatusLabel ?? l.paymentStatus ?? unknown}</Fact>
        <Fact label="Special servicing">{l.specialServicingDate ? `Since ${fmtDate(l.specialServicingDate)}` : 'No transfer reported'}</Fact>
        <Fact label="Servicer">{l.servicer ?? unknown}</Fact>
        {p && (
          <>
            <Fact label="Occupancy (reported)">{p.occupancy != null ? `${Math.round(p.occupancy * 100)}%` : unknown}</Fact>
            <Fact label="NOI (reported)" sub={p.financialsDate ? `as of ${fmtDate(p.financialsDate)}` : undefined}>
              {fmtMoneyShort(p.noi)}
            </Fact>
            <Fact label="Coverage (DSCR)">{p.dscr != null ? `${p.dscr.toFixed(2)}x` : unknown}</Fact>
            <Fact label="Rentable SF (reported)">{p.rentableSf ? fmtInt(p.rentableSf) : unknown}</Fact>
            <Fact label="Valuation" sub={p.valuationDate ? fmtDate(p.valuationDate) : undefined}>
              {fmtMoneyShort(p.valuation)}
            </Fact>
          </>
        )}
      </dl>
      {p && p.tenants.length > 0 && (
        <div className="mt-2 text-[12px] text-slate-700">
          <div className="text-[11px] font-medium tracking-[0.04em] text-slate-500 uppercase">Largest tenants (reported)</div>
          <ul className="mt-0.5 space-y-0.5">
            {p.tenants.map((t, i) => (
              <li key={i} className="tnum flex justify-between gap-3">
                <span className="truncate">{t.name}</span>
                <span className="shrink-0 text-slate-500">
                  {t.sf ? `${fmtInt(t.sf)} SF · ` : ''}lease ends {fmtDate(t.leaseEnd)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Nearby comparable sales (shared/comps.ts): same class, 0.5 mile (1 mile if fewer than 3), last 3 years. */
export function CompsTable({ r, max = 10 }: { r: CompsResult; max?: number }) {
  return (
    <>
      <p className="text-[12.5px] text-slate-700">
        {r.medianPpsf != null ? (
          <>
            Median <b className="tnum">{fmtMoney(Math.round(r.medianPpsf))}</b> per gross SF across <b className="tnum">{r.count}</b> sale{r.count === 1 ? '' : 's'} within {r.radiusMiles} mile since{' '}
            {fmtDate(r.since)}.
          </>
        ) : (
          <>No sale of the same class within {r.radiusMiles} mile since {fmtDate(r.since)} at $1M or more with gross SF on record.</>
        )}
      </p>
      {r.comps.length > 0 && (
        <div className="mt-1.5 overflow-x-auto">
          <table className="w-full min-w-[520px] text-[12.5px]">
            <thead className="text-left text-[11px] text-slate-500 uppercase">
              <tr>
                <th className="py-1 font-medium">Address</th>
                <th className="py-1 font-medium">Date</th>
                <th className="py-1 text-right font-medium">Price</th>
                <th className="py-1 text-right font-medium">Gross SF</th>
                <th className="py-1 text-right font-medium">$/SF</th>
                <th className="py-1 text-right font-medium">Distance</th>
              </tr>
            </thead>
            <tbody className="tnum">
              {r.comps.slice(0, max).map((c) => (
                <tr key={`${c.bbl}-${c.date}-${c.price}`} className="border-t border-slate-100">
                  <td className="py-1 pr-2">{c.address}</td>
                  <td className="py-1">{fmtDate(c.date)}</td>
                  <td className="py-1 text-right">{fmtMoneyShort(c.price)}</td>
                  <td className="py-1 text-right" title={c.sfSource === 'city record' ? 'Gross SF from the city record for the lot' : 'Gross SF from the sale record'}>
                    {fmtInt(c.grossSf)}
                    {c.sfSource === 'city record' ? '*' : ''}
                  </td>
                  <td className="py-1 text-right font-semibold">{fmtMoney(Math.round(c.ppsf))}</td>
                  <td className="py-1 text-right">{c.miles.toFixed(2)} mi</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-1 text-[11.5px] text-slate-500">
        {r.armsLengthNote}
        {r.comps.some((c) => c.sfSource === 'city record') ? ' * Gross SF from the city record for the lot.' : ''}
      </p>
    </>
  );
}

export interface ProfileActions {
  onAddToPipeline?: (b: Building) => void;
  onScreenConversion?: (b: Building) => void;
  onUnderwrite?: (b: Building) => void;
  onAddToPortfolio?: (b: Building) => void;
  onAddListing?: (b: Building) => void;
  inPipeline?: boolean;
  /** Opens the owner scorecard for an owner group. */
  onOpenOwner?: (groupId: string) => void;
  /** Opens the bank scorecard for a lender name as recorded. */
  onOpenLender?: (name: string) => void;
  /** Opens the appraisal assumptions and test results. */
  onAppraisalSetup?: () => void;
}

export function BuildingProfile({ b, data, onClose, actions }: { b: Building; data: RecordsData; onClose: () => void; actions?: ProfileActions }) {
  const ref = useRef<HTMLDivElement>(null);
  const ws = useWorkspace();
  const watch = useWatchlist();
  useEffect(() => {
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const reports = data.reportsByBbl.get(b.bbl) ?? [];
  const loans = data.loansByBbl.get(b.bbl) ?? [];
  const filings = data.filingsByBbl.get(b.bbl) ?? [];
  const facade = data.facadesByBbl.get(b.bbl);
  const viol = data.violationsByBbl.get(b.bbl);
  const store = data.storefrontsByBbl.get(b.bbl);
  const liens = data.liensByBbl.get(b.bbl) ?? [];
  const charge = data.chargesByBbl.get(b.bbl);
  const housing = data.housingByBbl.get(b.bbl) ?? [];
  const conv = useMemo(() => screenConversion(b), [b]);
  const seen = useMemo(() => seenBefore(ws.deals, { bbl: b.bbl, address: b.address }), [ws.deals, b]);
  const maxFar = Math.max(b.residFar ?? 0, b.commFar ?? 0, b.facilFar ?? 0) || null;
  const unused = maxFar && b.builtFar != null && b.lotArea ? Math.max(0, (maxFar - b.builtFar) * b.lotArea) : null;
  const balance = loans.reduce((s, l) => s + (l.balance ?? 0), 0);
  const sameOwner = useMemo(() => sameOwnerBuildings(b, data.buildings, data.docsByBbl), [b, data.buildings, data.docsByBbl]);
  const comps = useMemo(() => nearbyComps(b, data.sales, data.byBbl, new Date().toISOString()), [b, data.sales, data.byBbl]);
  const an = useAnalytics(data);
  const fin = useMemo(() => an.financeOf(b.bbl), [an, b.bbl]);
  const group = useMemo(() => {
    const ids = an.owners().byBbl.get(b.bbl) ?? [];
    return ids.length ? (an.owners().byId.get(ids[0]) ?? null) : null;
  }, [an, b.bbl]);

  return (
    <div className="fixed inset-0 z-[60] flex justify-end" role="dialog" aria-modal="true" aria-label={`Building ${b.address}`}>
      <button type="button" aria-label="Close building profile" className="absolute inset-0 animate-fade-in bg-ink-950/30" onClick={onClose} />
      <div ref={ref} tabIndex={-1} className="relative h-full w-full max-w-[680px] animate-panel-in overflow-y-auto bg-slate-50 shadow-2xl outline-none">
        <header className="sticky top-0 z-10 border-b border-slate-200 bg-white px-4 py-3 sm:px-5">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <PublicRecordBadge />
                <Badge>{ASSET_TEXT(b)}</Badge>
                {watch.watched.has(b.bbl) && <Badge tone="brand">Watching</Badge>}
                {fin && <AlertBadges alerts={fin.alerts} />}
              </div>
              <h3 className="mt-1 text-[17px] leading-snug font-bold text-slate-900">{b.address}</h3>
              <p className="text-[12px] text-slate-500">
                BBL {bblText(b.bbl)} · {b.submarket ? `${b.submarket} (approx.)` : 'Manhattan'}
                {b.zip ? ` · ${b.zip}` : ''}
              </p>
            </div>
            <button type="button" onClick={onClose} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Close">
              ✕
            </button>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => watch.toggle(b.bbl, b.address)} aria-pressed={watch.watched.has(b.bbl)}>
              {watch.watched.has(b.bbl) ? 'Watching ✓' : 'Watch'}
            </Button>
            {actions?.onAddToPipeline && (
              <Button size="sm" variant="primary" onClick={() => actions.onAddToPipeline?.(b)} disabled={actions.inPipeline}>
                {actions.inPipeline ? 'In pipeline ✓' : 'Add to pipeline'}
              </Button>
            )}
            {actions?.onUnderwrite && (
              <Button size="sm" variant="secondary" onClick={() => actions.onUnderwrite?.(b)}>
                Quick underwrite
              </Button>
            )}
            {actions?.onScreenConversion && (
              <Button size="sm" variant="secondary" onClick={() => actions.onScreenConversion?.(b)}>
                Screen for conversion
              </Button>
            )}
            {actions?.onAddListing && (
              <Button size="sm" variant="ghost" onClick={() => actions.onAddListing?.(b)}>
                Add a listing
              </Button>
            )}
            {actions?.onAddToPortfolio && (
              <Button size="sm" variant="secondary" onClick={() => actions.onAddToPortfolio?.(b)}>
                Add to portfolio
              </Button>
            )}
            <a
              className="inline-flex h-8 items-center rounded-lg bg-white px-3 text-[12.5px] font-semibold text-slate-800 ring-1 ring-slate-300 hover:bg-slate-50"
              href={`/app/memo/${b.bbl}`}
              target="_blank"
              rel="noreferrer"
            >
              Building memo
            </a>
            <a className="ml-auto self-center text-[12px] font-semibold text-ink-700 hover:underline" href={`/app/market?bbl=${b.bbl}`}>
              Link to this building
            </a>
          </div>
        </header>

        <div className="space-y-3 px-3 py-3 sm:px-4">
          {seen.length > 0 && (
            <div className="rounded-xl bg-amber-50 px-4 py-3 text-[12.5px] text-amber-950 ring-1 ring-amber-200">
              <b>Seen before.</b>{' '}
              {seen.slice(0, 3).map((d) => (
                <span key={d.id} className="mr-2">
                  {d.name}: {d.stage} on {fmtDate(d.updatedAt)}
                  {d.price ? ` at ${fmtMoneyShort(d.price)}` : ''}
                  {d.outcome ? ` (${d.outcome})` : ''}.
                </span>
              ))}
            </div>
          )}

          <Section title="Facts" source={<SourceLine id="pluto" />}>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
              <Fact label="Gross SF (city record)">{gsf(b.grossSf)}</Fact>
              <Fact label="Year built" sub={b.yearAltered ? `Altered ${b.yearAltered}` : undefined}>
                {b.yearBuilt ?? unknown}
              </Fact>
              <Fact label="Floors">{b.floors ?? unknown}</Fact>
              <Fact label="Building class (city)">{b.bldgClass}</Fact>
              <Fact label="Office / retail SF">
                {gsf(b.officeSf)} / {gsf(b.retailSf)}
              </Fact>
              <Fact label="Residential SF · units">
                {gsf(b.resSf)} · {b.unitsRes ?? 0}
              </Fact>
              <Fact label="Lot" sub={b.lotFront && b.lotDepth ? `${b.lotFront} × ${b.lotDepth} ft` : undefined}>
                {gsf(b.lotArea)}
              </Fact>
              <Fact label="Zoning" sub={[b.overlay, b.specialDistrict].filter(Boolean).join(' · ') || undefined}>
                {b.zoning ?? unknown}
              </Fact>
              <Fact label="Built FAR" sub={`Allowed: res ${b.residFar ?? '—'} · comm ${b.commFar ?? '—'} · fac ${b.facilFar ?? '—'}`}>
                {b.builtFar ?? unknown}
              </Fact>
              <Fact label="Unused floor area" sub="Largest allowed FAR minus built, × lot area">
                {unused != null ? `${fmtInt(Math.round(unused))} SF` : unknown}
              </Fact>
              <Fact label="Landmark / historic district">{[b.landmark, b.historicDistrict].filter(Boolean).join(' · ') || 'Neither'}</Fact>
              <Fact label="Assessed value (city)">{fmtMoneyShort(b.assessedTotal)}</Fact>
              <Fact label="Owner as recorded">{b.owner ?? unknown}</Fact>
            </dl>
          </Section>

          {fin && (
            <Section title="Appraisal" source={<span>Recorded sales, SEC filings, city record · as of {an.today}</span>}>
              <AppraisalBody a={fin.appraisal} onAssumptions={actions?.onAppraisalSetup} />
            </Section>
          )}

          {fin && (
            <Section title="Debt, basis and alerts" source={<span>ACRIS, SEC filings, benchmarking</span>}>
              <FinanceBody f={fin} onLender={actions?.onOpenLender} />
            </Section>
          )}

          <Section title="Owner" source={<span>Latest deed, else the owner of record · linked by name, shared mailing address or by a user</span>}>
            <OwnerBody g={group} b={b} onOpen={actions?.onOpenOwner} />
          </Section>

          <Section
            title="Occupancy and energy"
            source={<SourceLine id="benchmarking" />}
            empty={reports.length === 0 ? 'No benchmarking report for this lot (the city requires one above 25,000 SF; several lots can file under one).' : null}
          >
            <table className="w-full text-[12.5px]">
              <thead className="text-left text-[11px] text-slate-500 uppercase">
                <tr>
                  <th className="py-1 font-medium">Report year</th>
                  <th className="py-1 font-medium">Occupancy (self-reported)</th>
                  <th className="py-1 font-medium">Reported floor area</th>
                  <th className="py-1 font-medium">ENERGY STAR</th>
                </tr>
              </thead>
              <tbody className="tnum">
                {reports.slice(0, 3).map((r) => (
                  <tr key={r.year} className="border-t border-slate-100">
                    <td className="py-1">{r.year}</td>
                    <td className={cx('py-1 font-semibold', r.occupancy != null && r.occupancy <= 75 && 'text-amber-800')}>{r.occupancy != null ? `${r.occupancy}%` : unknown}</td>
                    <td className="py-1">{gsf(r.reportedGfa)}</td>
                    <td className="py-1">{r.energyStar ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {reports[0]?.largestUse && <p className="mt-1 text-[11.5px] text-slate-500">Largest use: {reports[0].largestUse}. Occupancy is the share of floor area reported occupied and operational.</p>}
          </Section>

          <Documents b={b} snapshot={data.docsByBbl.get(b.bbl) ?? []} today={an.today} />

          <Section title="Securitized loan" source={<SourceLine id="sec" />} empty={loans.length === 0 ? (data.loaded.has('sec') ? 'No loan on this building in a public CMBS trust.' : 'SEC loan data has not loaded yet.') : null}>
            {loans.length > 1 && (
              <p className="mb-2 text-[12.5px] text-slate-700">
                Balance in public filings: <b className="tnum">{fmtMoneyShort(balance)}</b> across {loans.length} pieces. It can be part of a larger loan.
              </p>
            )}
            <div className="space-y-2">
              {loans.map((l) => (
                <LoanCard key={l.id} l={l} bbl={b.bbl} />
              ))}
            </div>
          </Section>

          {sameOwner.length > 0 && (
            <Section title="Other buildings with the same owner of record" source={<SourceLine id="pluto" />}>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[480px] text-[12.5px]">
                  <thead className="text-left text-[11px] text-slate-500 uppercase">
                    <tr>
                      <th className="py-1 font-medium">Address</th>
                      <th className="py-1 font-medium">Type</th>
                      <th className="py-1 text-right font-medium">Gross SF</th>
                      <th className="py-1 text-right font-medium">Latest recorded mortgage</th>
                    </tr>
                  </thead>
                  <tbody className="tnum">
                    {sameOwner.map((r) => (
                      <tr key={r.building.bbl} className="border-t border-slate-100">
                        <td className="py-1 pr-2">
                          {r.building.address}
                          {r.matchedOn === 'deed grantee' && <span className="block text-[11px] text-slate-500">Matched on the latest deed's grantee</span>}
                        </td>
                        <td className="py-1">{ASSET_TEXT(r.building)}</td>
                        <td className="py-1 text-right">{gsf(r.building.grossSf)}</td>
                        <td className="py-1 text-right">{r.latestMortgage ? `${r.latestMortgage.amount ? fmtMoneyShort(r.latestMortgage.amount) : 'No amount'} · ${fmtDate(r.latestMortgage.date)}` : 'None in the snapshot'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-1 text-[11.5px] text-slate-500">{SAME_OWNER_LABEL} Mortgages: ACRIS snapshot.</p>
            </Section>
          )}

          <Section title="Nearby comparable sales" source={<SourceLine id="sales" />} empty={!data.loaded.has('sales') ? 'Recorded sales have not loaded yet.' : null}>
            <CompsTable r={comps} />
          </Section>

          <Section
            title="Conversion screen"
            source="PLUTO fields · screening rules"
          >
            <p className="text-[12.5px] text-slate-700">
              {conv.eligible ? (
                <>
                  <b className="text-emerald-800">Passes the City of Yes screen.</b> Physical score <b className="tnum">{conv.score}</b> of 100.
                </>
              ) : (
                <>
                  <b>Does not pass:</b> {conv.failed.join('; ')}.
                </>
              )}
            </p>
            {conv.flags.length > 0 && <p className="mt-1 text-[12px] text-amber-800">{conv.flags.join(' ')}</p>}
            <p className="mt-1 text-[11.5px] text-slate-500">Screening rule. Confirm with counsel.</p>
          </Section>

          <Section
            title="Building department"
            source={<SourceLine id="filings" />}
            empty={filings.length === 0 && !facade && !viol && housing.length === 0 ? 'No job filings in the last 24 months, no facade filing and no open violations on record.' : null}
          >
            <ul className="space-y-1 text-[12.5px] text-slate-700">
              {housing.map((h) => (
                <li key={h.job}>
                  <b>Conversion on file:</b> {h.jobType}, {h.unitsProposed ?? '?'} homes proposed, {h.status}
                  {h.filed ? `, filed ${fmtDate(h.filed)}` : ''} (Housing Database)
                </li>
              ))}
              {filings.slice(0, 6).map((f) => (
                <li key={f.job}>
                  {fmtDate(f.filed)} · {f.jobType}
                  {f.conversion ? ' · converts to homes' : ''} · {f.status ?? 'status unknown'}
                  {f.description ? <span className="text-slate-500"> — {f.description.slice(0, 120)}</span> : null}
                </li>
              ))}
              {facade && (
                <li>
                  Latest facade filing: <b className={cx(facade.status.toUpperCase().includes('UNSAFE') && 'text-rose-800')}>{facade.status}</b>
                  {facade.filed ? ` (${fmtDate(facade.filed)})` : ''}
                </li>
              )}
              {viol && (
                <li>
                  Open ECB violations: <b className="tnum">{viol.open}</b>
                  {viol.openClass1 ? `, ${viol.openClass1} in the most serious class` : ''}
                  {viol.balanceDue ? `, ${fmtMoney(viol.balanceDue)} due` : ''}
                </li>
              )}
            </ul>
          </Section>

          <Section title="Storefronts" source={<SourceLine id="storefronts" />} empty={!store ? 'No storefronts registered for this lot.' : null}>
            {store && (
              <p className="text-[12.5px] text-slate-700">
                {store.year}: {store.storefronts} storefront{store.storefronts === 1 ? '' : 's'}, {store.vacant} reported vacant.
                {store.activities.length > 0 && ` Uses: ${store.activities.slice(0, 4).join(', ')}.`}
                {store.soonestLeaseExpiration && ` Soonest lease expiration: ${fmtDate(store.soonestLeaseExpiration)}.`}
              </p>
            )}
          </Section>

          <Section title="City charges and lien notices" source={<SourceLine id="liens" />} empty={liens.length === 0 && !charge ? 'Not on the latest lien sale notice lists, and no past-due balance of $50,000 or more in the charges snapshot.' : null}>
            <ul className="space-y-1 text-[12.5px] text-slate-700">
              {liens.map((l, i) => (
                <li key={i}>
                  Lien sale list {fmtDate(l.month)}: {l.cycle}
                  {l.waterOnly ? ' (water debt only)' : ''}
                </li>
              ))}
              {charge && (
                <li>
                  Past due: <b className="tnum">{fmtMoney(charge.pastDue)}</b>
                  {charge.extractDate ? ` as of the ${fmtDate(charge.extractDate)} extract` : ''}
                  {charge.paymentPlan ? '. A payment plan is active.' : ''}
                </li>
              )}
            </ul>
          </Section>
        </div>
      </div>
    </div>
  );
}
