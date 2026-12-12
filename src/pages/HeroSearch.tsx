import { normalizeOwnerName } from '../../shared/sameOwner';
import { useEffect, useMemo, useState } from 'react';
import { buildAddressIndex, searchBuildings } from '../../shared/addressMatch';
import { screenConversion } from '../../shared/conversionScreen';
import { fmtDate, fmtMoneyShort, fmtPct } from '../../shared/format';
import type { Building } from '../../shared/records/types';
import { RecordsProvider, useRecords } from '../records/RecordsState';
import { useRecordsData, type RecordsData } from '../records/useRecordsData';
import { lastDoc } from '../records/BuildingsTab';
import { ASSET_TEXT, bblText } from '../records/text';

// The product site's hero: a working search of the public records, signed out. The data loads
// only when someone starts typing, so the first paint stays fast.

/** Show an owner name signed out only when it is an entity, never a person's name. */
export function isEntityName(name: string | null | undefined): boolean {
  if (!name || !normalizeOwnerName(name)) return false;
  return /\b(LLC|L\.L\.C|INC|CORP|CORPORATION|CO|COMPANY|LP|L\.P|LLP|TRUST|ASSOC|ASSOCIATES|ASSOCIATION|PARTNERS|PARTNERSHIP|HOLDINGS|REALTY|PROPERTIES|PROPERTY|OWNER|FUND|BANK|AUTHORITY|CITY OF|STATE OF|UNIVERSITY|CHURCH|HOSPITAL|FOUNDATION|DEPT|DEPARTMENT|SOCIETY|CONDOMINIUM|CONDO|COOP|CO-OP|VENTURE|GROUP|LTD|NYC|NEW YORK)\b/i.test(name);
}

export function HeroSearch() {
  const [on, setOn] = useState(false);
  const [q, setQ] = useState('');
  const [enter, setEnter] = useState(0);
  return (
    <div className="w-full max-w-[640px]">
      <label htmlFor="hero-search" className="sr-only">
        Search Manhattan buildings by address
      </label>
      <div className="flex rounded-xl bg-white p-1.5 shadow-[0_10px_30px_-10px_rgba(0,0,0,0.5)] ring-1 ring-white/20 focus-within:ring-2 focus-within:ring-brass-300">
        <input
          id="hero-search"
          value={q}
          onFocus={() => setOn(true)}
          onChange={(e) => {
            setOn(true);
            setQ(e.target.value);
          }}
          onKeyDown={(e) => {
            // Enter opens the first match, so the search works from the keyboard alone.
            if (e.key === 'Enter') {
              e.preventDefault();
              setEnter((n) => n + 1);
            }
          }}
          placeholder="Type a Manhattan address, e.g. 75 Maiden Lane"
          autoComplete="off"
          className="h-11 min-w-0 flex-1 rounded-lg px-3 text-[15.5px] text-slate-900 outline-none placeholder:text-slate-400"
        />
      </div>
      {on && (
        <RecordsProvider>
          <Results q={q} enter={enter} />
        </RecordsProvider>
      )}
    </div>
  );
}

function Results({ q, enter }: { q: string; enter: number }) {
  const { data, status } = useRecordsData();
  const rec = useRecords();
  const idx = useMemo(() => (data ? buildAddressIndex(data.buildings) : null), [data]);
  const [picked, setPicked] = useState<string | null>(null);
  const hits = idx && q.trim().length >= 3 ? searchBuildings(idx, q, 6) : [];
  const b = picked && data ? data.byBbl.get(picked) ?? null : null;
  const first = hits[0]?.bbl ?? null;
  useEffect(() => {
    if (enter && first) setPicked(first);
    // Only a new Enter press picks; typing alone does not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enter]);

  if (status === 'error') return <p className="mt-3 text-[13px] text-ink-200">The public records could not be loaded right now. Try again in a minute.</p>;
  if (!data)
    return (
      <p className="mt-3 text-[13px] text-ink-200" role="status">
        Loading {rec.manifest ? `${(rec.source('pluto')?.rows ?? 0).toLocaleString('en-US')} buildings` : 'the public records'}…
      </p>
    );
  return (
    <div className="mt-3 space-y-3 text-left">
      {!b && hits.length > 0 && (
        <ul className="overflow-hidden rounded-xl bg-white text-slate-900 ring-1 ring-white/20">
          {hits.map((h) => (
            <li key={h.bbl} className="border-b border-slate-100 last:border-0">
              <button type="button" onClick={() => setPicked(h.bbl)} className="w-full px-4 py-2.5 text-left text-[14px] hover:bg-ink-50 focus-visible:bg-ink-50 focus-visible:outline-none">
                <b>{h.address}</b> <span className="text-[12.5px] text-slate-500">· BBL {bblText(h.bbl)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {!b && q.trim().length >= 3 && hits.length === 0 && (
        <p className="text-[13px] text-ink-200">No match among Manhattan buildings of 20,000 gross SF or more. Try the street number and name, e.g. “1 Penn Plaza”.</p>
      )}
      {b && <Profile b={b} data={data} onBack={() => setPicked(null)} />}
    </div>
  );
}

function Profile({ b, data, onBack }: { b: Building; data: RecordsData; onBack: () => void }) {
  const reports = [...(data.reportsByBbl.get(b.bbl) ?? [])].sort((x, y) => y.year - x.year);
  const occ = reports.find((r) => r.occupancy != null);
  const docs = data.docsByBbl.get(b.bbl);
  const sale = lastDoc(docs, 'deed');
  const mtg = lastDoc(docs, 'mortgage');
  const loan = data.loansByBbl.get(b.bbl)?.[0] ?? null;
  const conv = screenConversion(b);
  const docsLoaded = data.loaded.has('acris');
  const rows: [string, string][] = [
    ['Type', `${ASSET_TEXT(b)} · ${b.grossSf ? `${b.grossSf.toLocaleString('en-US')} gross SF` : 'area not published'}${b.yearBuilt ? ` · built ${b.yearBuilt}` : ''}`],
    ['Reported occupancy', occ ? `${fmtPct((occ.occupancy ?? 0) / 100, 0)} (energy benchmarking, ${occ.year})` : 'Not reported'],
    ['Last recorded sale', !docsLoaded ? 'Recorded documents are not loaded yet' : sale ? `${fmtDate(sale.recordedOn)}${sale.amount ? ` · ${fmtMoneyShort(sale.amount)}` : ''}` : 'None in the snapshot'],
    ['Last recorded mortgage', !docsLoaded ? 'Recorded documents are not loaded yet' : mtg ? `${fmtDate(mtg.recordedOn)}${mtg.amount ? ` · ${fmtMoneyShort(mtg.amount)}` : ''}` : 'None in the snapshot'],
    ['Securitized loan', loan ? `${fmtMoneyShort(loan.balance)} · matures ${fmtDate(loan.maturity)}` : data.loaded.has('sec') ? 'None found in the filings' : 'Loan filings not loaded yet'],
    ['Conversion screen', conv.eligible ? `Passes the City of Yes screen · physical score ${conv.score} of 100` : `Does not pass: ${conv.failed[0] ?? 'see the workspace'}`],
  ];
  if (isEntityName(b.owner)) rows.splice(1, 0, ['Owner (as recorded)', b.owner!]);
  return (
    <article className="rounded-xl bg-white p-4 text-slate-900 ring-1 ring-white/20 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-[17px] font-bold">{b.address}</h3>
          <p className="text-[12px] text-slate-500">
            BBL {bblText(b.bbl)}
            {b.submarket ? ` · ${b.submarket}` : ''}
          </p>
        </div>
        <button type="button" onClick={onBack} className="shrink-0 rounded-md px-2 py-1 text-[12.5px] font-semibold text-ink-700 hover:bg-ink-50">
          ← Results
        </button>
      </div>
      <dl className="mt-3 space-y-1.5 text-[13px]">
        {rows.map(([k, v]) => (
          <div key={k} className="grid grid-cols-[150px_1fr] gap-2">
            <dt className="text-slate-500">{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <a href={`/app/market?bbl=${b.bbl}`} className="inline-flex h-10 items-center rounded-lg bg-ink-900 px-4 text-[13.5px] font-bold text-white hover:bg-ink-800">
          Open in workspace →
        </a>
        <span className="text-[11.5px] text-slate-500">Public records as published, with their source and date. Not investment advice.</span>
      </div>
    </article>
  );
}
