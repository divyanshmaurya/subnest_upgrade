import { CONSOLE_SQL_KEY } from '../lib/sqlConsole';
import { RecordsDataSection } from '../records/RecordsDataSection';
import { useEffect, useState } from 'react';
import { isReadOnlySql, SAVED_QUERIES } from '../../shared/marketQuery';

/** Saved queries over the public records (the sample for-sale tables are not loaded). */
const RECORD_QUERIES = SAVED_QUERIES.filter((q) => q.id.startsWith('pr-'));
import { Badge, Button, Card, Note, PageHeader, cx } from '../components/ui';
import { DICTIONARY } from '../market/dictionary';
import { EngineBadge, formatCell, Skeleton } from '../market/bits';
import { getEngine, loadRecordsIntoEngine, runQuery, useEngineStatus, type QueryResult } from '../market/engine';
import { recordsToSql } from '../../shared/recordsSql';
import { useRecords } from '../records/RecordsState';
import { useRecordsData } from '../records/useRecordsData';

export function DataPage() {
  const engine = useEngineStatus();
  const rec = useRecords();
  const { data: rdata, status: rstatus } = useRecordsData();
  const [recordsReady, setRecordsReady] = useState(false);
  useEffect(() => {
    if (rstatus === 'error') setRecordsReady(true);
    if (!rdata || !rec.manifest || engine.status !== 'ready') return;
    const manifest = rec.manifest;
    loadRecordsIntoEngine(() =>
      recordsToSql({ ...rdata, sources: manifest.sources.filter((s) => s.id !== 'issues'), fetchedAt: manifest.generatedAt }),
    )
      .catch(() => undefined)
      .finally(() => setRecordsReady(true));
  }, [rdata, rstatus, rec.manifest, engine.status]);
  useEffect(() => {
    void getEngine().catch(() => undefined);
  }, []);

  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        eyebrow="Data"
        title="Where every number comes from"
        description="Public records are stored as published, each with its source, the publisher's last update, when SubNest fetched it and the period it describes. This page shows each source's sync status, how complete each field is, what the sync set aside, the schema and a read-only SQL console."
      />

      <RecordsDataSection />

      <SqlConsole recordsReady={recordsReady} />

      <Card title="Data dictionary" subtitle="What each table holds and what its columns mean." bodyClassName="px-0 py-0">
        <div className="divide-y divide-slate-100">
          {DICTIONARY.map((t) => (
            <details key={t.name} className="group px-4 py-2.5 sm:px-5">
              <summary className="flex cursor-pointer list-none items-center gap-3 text-[13.5px]">
                <svg viewBox="0 0 12 12" className="h-3 w-3 shrink-0 text-slate-400 transition-transform group-open:rotate-90" aria-hidden="true">
                  <path d="M4.5 3l3 3-3 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
                <span className="font-mono font-semibold text-slate-900">{t.name}</span>
                <Badge tone={t.group === 'Derived' ? 'brand' : t.group === 'Quality' ? 'warn' : t.group === 'Facts' ? 'info' : 'neutral'}>{t.group}</Badge>
                <span className="hidden truncate text-slate-500 sm:inline">{t.about}</span>
              </summary>
              <p className="mt-2 text-[12.5px] text-slate-600 sm:hidden">{t.about}</p>
              <table className="mt-2 w-full text-[12.5px]">
                <tbody>
                  {t.columns.map((c) => (
                    <tr key={c.name} className="border-t border-slate-100 align-top">
                      <td className="py-1.5 pr-3 font-mono text-slate-800">
                        {c.name} {c.key && <span className="ml-1 rounded bg-slate-100 px-1 text-[10px] font-bold text-slate-500">{c.key}</span>}
                      </td>
                      <td className="py-1.5 pr-3 font-mono whitespace-nowrap text-slate-500">{c.type}</td>
                      <td className="py-1.5 text-slate-600">{c.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          ))}
        </div>
      </Card>

    </div>
  );
}

function SqlConsole({ recordsReady }: { recordsReady: boolean }) {
  const engine = useEngineStatus();
  const [sql, setSql] = useState(() => sessionStorage.getItem(CONSOLE_SQL_KEY) ?? RECORD_QUERIES[0].sql);
  const [active, setActive] = useState(() => (sessionStorage.getItem(CONSOLE_SQL_KEY) ? '' : RECORD_QUERIES[0].id));
  useEffect(() => {
    const onSql = () => {
      const q = sessionStorage.getItem(CONSOLE_SQL_KEY);
      if (!q) return;
      setSql(q);
      setActive('');
      setResult(null);
      setError(null);
      document.getElementById('sql-console')?.scrollIntoView({ block: 'start' });
    };
    window.addEventListener('subnest:console-sql', onSql);
    return () => window.removeEventListener('subnest:console-sql', onSql);
  }, []);
  const [result, setResult] = useState<QueryResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  const run = async (text = sql) => {
    setError(null);
    if (!isReadOnlySql(text)) {
      setError('This console is read-only: one SELECT (or WITH … SELECT) statement at a time.');
      return;
    }
    setRunning(true);
    try {
      setResult(await runQuery(text));
    } catch (e) {
      setResult(null);
      setError(e instanceof Error ? e.message : 'Query failed');
    } finally {
      setRunning(false);
    }
  };

  // Run the first saved query once the engine is ready.
  useEffect(() => {
    if (engine.status === 'ready' && recordsReady && !result && !error) void run(sql);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine.status, recordsReady]);

  return (
    <Card id="sql-console" title="SQL console" subtitle="Read-only Postgres over the tables above, running in your browser (PGlite, Postgres compiled to WebAssembly). Pick a saved query or write your own." actions={<EngineBadge />}>
      <div className="flex flex-wrap gap-1.5">
        {RECORD_QUERIES.map((q) => (
          <button
            key={q.id}
            type="button"
            title={q.why}
            onClick={() => {
              setActive(q.id);
              setSql(q.sql);
              void run(q.sql);
            }}
            className={cx('rounded-full px-3 py-1 text-[12px] font-semibold ring-1 ring-inset', active === q.id ? 'bg-ink-800 text-white ring-ink-800' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50')}
          >
            {q.title}
          </button>
        ))}
      </div>
      <p className="mt-2 text-[12.5px] text-slate-600">{RECORD_QUERIES.find((q) => q.id === active)?.why ?? 'Your query.'}</p>
      <textarea
        value={sql}
        onChange={(e) => {
          setSql(e.target.value);
          setActive('custom');
        }}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            e.preventDefault();
            void run();
          }
        }}
        spellCheck={false}
        aria-label="SQL query"
        rows={8}
        className="mt-2 w-full rounded-lg bg-ink-950 px-3 py-2.5 font-mono text-[12px] leading-relaxed text-ink-50 outline-none focus-visible:ring-2 focus-visible:ring-brass-400"
      />
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <Button variant="primary" size="sm" onClick={() => void run()} loading={running || engine.status === 'loading'} disabled={engine.status === 'error'}>
          Run query
        </Button>
        <span className="text-[12px] text-slate-500">⌘/Ctrl + Enter · read-only transaction, always rolled back</span>
        {result && (
          <span className="tnum ml-auto text-[12px] text-slate-500">
            {result.rows.length.toLocaleString('en-US')} rows · {result.ms} ms
          </span>
        )}
      </div>
      {engine.status === 'error' && (
        <Note tone="warn" className="mt-3">
          The in-browser Postgres engine could not load here ({engine.error}). The rest of SubNest keeps working on typed in-memory queries over the same rows.
        </Note>
      )}
      {error && (
        <Note tone="bad" className="mt-3 font-mono text-[12px]">
          {error}
        </Note>
      )}
      {result && (
        <div className="mt-3 max-h-[420px] overflow-auto rounded-lg ring-1 ring-slate-200">
          <table className="w-full text-[12px]">
            <thead className="sticky top-0 bg-slate-50">
              <tr>
                {result.columns.map((c) => (
                  <th key={c} className="px-2.5 py-1.5 text-left font-mono text-[11px] font-semibold whitespace-nowrap text-slate-600">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.rows.slice(0, 300).map((r, i) => (
                <tr key={i} className="border-t border-slate-100">
                  {result.columns.map((c) => (
                    <td key={c} className="tnum px-2.5 py-1 whitespace-nowrap text-slate-800">
                      {formatCell(r[c])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {result.rows.length > 300 && <p className="border-t border-slate-100 px-3 py-2 text-[12px] text-slate-500">Showing the first 300 rows.</p>}
        </div>
      )}
      {!result && engine.status === 'loading' && <Skeleton className="mt-3 h-40" />}
    </Card>
  );
}
