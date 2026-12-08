// Plain-English search box for Targets, Buildings and Conversions. The AI returns only a filter
// object; it is validated, shown as chips the user can remove, and applied by code.

import { useMemo, useState, type FormEvent } from 'react';
import { EMPTY_QUERY, isEmptyQuery, matchesBuildingQuery, queryChips, removeChip, type BuildingQuery, type QueryFacts } from '../../shared/buildingQuery';
import type { SignalKey } from '../../shared/targetSignals';
import type { Building } from '../../shared/records/types';
import { askAI } from '../lib/askAI';
import { Button, ResultNote } from '../components/ui';
import type { RecordsData } from './useRecordsData';
import { useWorkspace } from '../state/Workspace';

export function PlainSearch({
  submarkets,
  query,
  onQuery,
  examples,
  where,
}: {
  submarkets: string[];
  query: BuildingQuery | null;
  onQuery: (q: BuildingQuery | null) => void;
  examples: string[];
  where: string;
}) {
  const ws = useWorkspace();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [meta, setMeta] = useState<{ mode: 'live' | 'fallback'; note?: string } | null>(null);
  const [unmatched, setUnmatched] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const run = async (t: string) => {
    const q = t.trim().slice(0, 500);
    if (!q) return;
    setText(q);
    setBusy(true);
    setError(null);
    try {
      const r = await askAI({ task: 'parseBuildingQuery', input: { text: q, context: { submarkets } } });
      setMeta({ mode: r.mode, note: r.note });
      setUnmatched(r.data.unmatched);
      onQuery(isEmptyQuery(r.data.query) ? null : r.data.query);
      if (isEmptyQuery(r.data.query)) setError('Nothing in that question maps to a filter. Try a size, area, year, occupancy or signal.');
      ws.log('market', 'Plain-English search', where, q, { coalesce: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Search failed.');
    } finally {
      setBusy(false);
    }
  };
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void run(text);
  };
  const chips = query ? queryChips(query) : [];

  return (
    <div className="rounded-xl bg-white px-3 py-2.5 ring-1 ring-slate-200">
      <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-1 basis-[240px] text-[11.5px] font-medium text-slate-600">
          Search in plain English
          <input
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={examples[0]}
            maxLength={500}
            className="mt-0.5 h-9 w-full rounded-md bg-white px-2.5 text-[13.5px] ring-1 ring-slate-300 focus:ring-2 focus:ring-ink-500 focus:outline-none"
          />
        </label>
        <Button size="sm" type="submit" disabled={busy || !text.trim()}>
          {busy ? 'Reading…' : 'Search'}
        </Button>
        {query && (
          <Button size="sm" variant="ghost" type="button" onClick={() => { onQuery(null); setText(''); setMeta(null); setUnmatched([]); }}>
            Clear
          </Button>
        )}
      </form>
      {!query && !busy && (
        <div className="mt-1.5 flex flex-wrap gap-1 text-[11.5px]">
          {examples.map((x) => (
            <button key={x} type="button" onClick={() => void run(x)} className="rounded-full bg-slate-50 px-2 py-0.5 text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100">
              {x}
            </button>
          ))}
        </div>
      )}
      {chips.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1">
          {chips.map((c) => (
            <span key={c.key} className="inline-flex items-center gap-1 rounded-full bg-ink-50 px-2 py-0.5 text-[11.5px] font-semibold text-ink-800 ring-1 ring-ink-200">
              {c.label}
              <button type="button" aria-label={`Remove ${c.label}`} className="text-ink-600 hover:text-ink-900" onClick={() => { const next = removeChip(query!, c.key); onQuery(isEmptyQuery(next) ? null : next); }}>
                ×
              </button>
            </span>
          ))}
          <ResultNote meta={meta} />
        </div>
      )}
      {unmatched.length > 0 && <p className="mt-1 text-[11.5px] text-amber-800">Not used as a filter: {unmatched.join('; ')}</p>}
      {error && <p className="mt-1 text-[11.5px] text-amber-800">{error}</p>}
    </div>
  );
}

const year = (s: string | null | undefined) => (s ? Number(s.slice(0, 4)) || null : null);

/** The facts a query is checked against, from the loaded records. */
export function useQueryFacts(data: RecordsData) {
  return useMemo(() => {
    const cache = new Map<string, Omit<QueryFacts, 'signals' | 'conversionEligible'>>();
    return (b: Building, signals: ReadonlySet<SignalKey> | null, conversionEligible: boolean | null): QueryFacts => {
      let base = cache.get(b.bbl);
      if (!base) {
        const docs = data.docsByBbl.get(b.bbl) ?? [];
        const last = (cls: string) => docs.filter((d) => d.docClass === cls).reduce<string | null>((m, d) => ((d.documentDate ?? d.recordedOn ?? '') > (m ?? '') ? (d.documentDate ?? d.recordedOn) : m), null);
        const rep = [...(data.reportsByBbl.get(b.bbl) ?? [])].filter((r) => r.occupancy != null).sort((x, y) => y.year - x.year)[0];
        const due = (data.loansByBbl.get(b.bbl) ?? []).map((l) => l.maturity).filter((m): m is string => !!m).sort()[0] ?? null;
        base = { b, occ: rep?.occupancy ?? null, lastSaleYear: year(last('deed')), lastMortgageYear: year(last('mortgage')), loanMaturity: due };
        cache.set(b.bbl, base);
      }
      return { ...base, signals, conversionEligible };
    };
  }, [data]);
}

export function matches(f: QueryFacts, q: BuildingQuery | null): boolean {
  return !q || matchesBuildingQuery(f, q, new Date().toISOString().slice(0, 10));
}

export { EMPTY_QUERY };
