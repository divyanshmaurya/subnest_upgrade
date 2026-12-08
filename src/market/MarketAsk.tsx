import { useMemo, useState } from 'react';
import { filterChips, parseContextFor, SORT_LABEL, SUGGESTED_QUERIES } from '../../shared/marketParse';
import { EMPTY_FILTER, type ListingFilter } from '../../shared/marketQuery';
import { area, moneyShort, perArea } from '../../shared/marketUnits';
import { askAI, AIUnavailableError, useAIMode } from '../lib/askAI';
import { Button, ResultNote, Spinner, cx } from '../components/ui';
import { useWorkspace } from '../state/Workspace';
import { useMarket } from './MarketState';

/**
 * Plain-English search. The AI (or the offline parser) returns a filter object only; the chips
 * below are that filter, editable, and the SQL beside the results is built from it by code.
 */
export function MarketAsk({ current, onApply }: { current: ListingFilter; onApply: (f: ListingFilter) => void }) {
  const m = useMarket();
  const ws = useWorkspace();
  const mode = useAIMode();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [meta, setMeta] = useState<{ mode: 'live' | 'fallback'; note?: string } | null>(null);
  const [unmatched, setUnmatched] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  const ctx = useMemo(() => (m.dataset ? parseContextFor(m.dataset) : null), [m.dataset]);
  const suggestions = SUGGESTED_QUERIES.filter((q) => q.market === m.marketId);

  const chips = useMemo(
    () =>
      ctx
        ? filterChips(current, ctx, {
            money: (n) => moneyShort(n, m.units),
            perArea: (n) => perArea(n, m.units),
            area: (n) => area(n, m.units),
          })
        : [],
    [current, ctx, m.units],
  );

  const run = async (q: string) => {
    const question = q.trim();
    if (!question || !ctx) return;
    setText(question);
    setBusy(true);
    setError(null);
    try {
      const r = await askAI({ task: 'parseMarketQuery', input: { text: question, context: ctx } });
      setMeta({ mode: r.mode, note: r.note });
      setUnmatched(r.data.unmatched);
      setAsked(question);
      onApply(r.data.filter);
      window.setTimeout(() => document.getElementById('market-results')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
      ws.log('market', 'Plain-English search', question, `${r.mode === 'live' ? 'Parsed by live AI' : 'Parsed offline'} into ${filterChips(r.data.filter, ctx, { money: String, perArea: String, area: String }).length} filters`);
    } catch (e) {
      setError(e instanceof AIUnavailableError ? e.message : 'Search failed. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const sortIsDefault = current.sort === 'fit' && current.sortDir === 'desc';

  return (
    <section className="rounded-xl bg-white p-3 ring-1 ring-slate-200 sm:p-4" aria-label="Plain-English search">
      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          void run(text);
        }}
      >
        <label htmlFor="market-ask" className="sr-only">
          Search listings in plain English
        </label>
        <input
          id="market-ask"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={m.marketId === 'london' ? 'e.g. Office in Canary Wharf with a loan maturing in the next 12 months' : 'e.g. Retail in Brooklyn under $30M priced below comps'}
          maxLength={300}
          className="h-10 min-w-0 flex-1 rounded-lg bg-white px-3 text-[14px] ring-1 ring-slate-300 outline-none placeholder:text-slate-400 focus:ring-2 focus:ring-ink-500"
        />
        <Button type="submit" variant="primary" disabled={busy || !text.trim() || !ctx}>
          {busy ? <Spinner /> : null}
          Search
        </Button>
      </form>

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <span className="text-[11.5px] text-slate-500">Try:</span>
        {suggestions.map((q, i) => (
          <button
            key={q.text}
            type="button"
            disabled={busy}
            onClick={() => void run(q.text)}
            className={cx('rounded-full bg-slate-100 px-2.5 py-1 text-left text-[12px] text-slate-700 hover:bg-ink-50 hover:text-ink-800 disabled:opacity-50', i >= 3 && 'hidden sm:inline-block')}
          >
            {q.text}
          </button>
        ))}
      </div>

      {(chips.length > 0 || !sortIsDefault || asked) && (
        <div className="mt-3 border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11.5px] font-semibold text-slate-600">{asked ? 'Filters from your question:' : 'Filters:'}</span>
            {chips.map((c) => (
              <span key={c.key} className="inline-flex items-center gap-1 rounded-full bg-ink-50 py-0.5 pr-1 pl-2.5 text-[12px] font-medium text-ink-900 ring-1 ring-ink-100">
                {c.label}
                <button type="button" aria-label={`Remove ${c.label}`} onClick={() => onApply(c.without(current))} className="flex h-4 w-4 items-center justify-center rounded-full text-ink-600 hover:bg-ink-200">
                  ×
                </button>
              </span>
            ))}
            {chips.length === 0 && <span className="text-[12px] text-slate-500">none, so every listing matches</span>}
            <span className="text-[12px] text-slate-500">
              · sorted by {SORT_LABEL[current.sort]}
              {current.sortDir === 'asc' ? ', low to high' : ', high to low'}
            </span>
            <button
              type="button"
              className="ml-1 text-[12px] font-semibold text-slate-600 hover:text-slate-900 hover:underline"
              onClick={() => {
                onApply(EMPTY_FILTER);
                setAsked(null);
                setMeta(null);
                setUnmatched([]);
              }}
            >
              Clear all
            </button>
          </div>
          {unmatched.length > 0 && (
            <p className={cx('mt-1.5 text-[12px] text-amber-800')}>
              Not used as a filter: {unmatched.map((w) => `“${w}”`).join(', ')}. Add it with the filter panel if it matters.
            </p>
          )}
          {asked && (
            <p className="mt-1.5 text-[11.5px] text-slate-500">
              The {mode.isLive && meta?.mode === 'live' ? 'AI' : 'parser'} produced only these filters. The SQL below is built from them by code, with parameters, and every result is computed from the database.
            </p>
          )}
          {meta && <ResultNote meta={meta} />}
        </div>
      )}
      {error && <p className="mt-2 text-[12.5px] text-rose-700">{error}</p>}
    </section>
  );
}
