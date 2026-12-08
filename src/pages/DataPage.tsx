import { CONSOLE_SQL_KEY } from '../lib/sqlConsole';
import { useEffect, useMemo, useState } from 'react';
import { getMarketTables } from '../../shared/marketData';
import { MARKET_AS_OF, MARKET_CONFIGS, MARKET_IDS } from '../../shared/marketConfig';
import { INGEST_RULES, type IngestRule } from '../../shared/marketIngest';
import { isReadOnlySql, SAVED_QUERIES } from '../../shared/marketQuery';
import { daysBetween } from '../../shared/dates';
import { fmtDate } from '../../shared/format';
import { Badge, Button, Card, Note, PageHeader, Stat, cx } from '../components/ui';
import { DICTIONARY } from '../market/dictionary';
import { EngineBadge, formatCell, MarketSwitcher, Skeleton } from '../market/bits';
import { getEngine, runQuery, useEngineStatus, type QueryResult } from '../market/engine';
import { useMarket } from '../market/MarketState';
import { money, unitView } from '../../shared/marketUnits';
import type { MarketId } from '../../shared/marketTypes';

type Counts = Record<string, number>;

const TABLES = ['markets', 'submarkets', 'sources', 'owners', 'brokers', 'properties', 'listings', 'price_history', 'sales', 'loans', 'ingest_issues', 'listing_scores'] as const;

function memoryCounts(): Counts {
  const c: Counts = {};
  for (const id of MARKET_IDS) {
    const t = getMarketTables(id);
    const add = (k: string, n: number) => (c[k] = (c[k] ?? 0) + n);
    add('markets', t.markets.length);
    add('submarkets', t.submarkets.length);
    add('sources', t.sources.length);
    add('owners', t.owners.length);
    add('brokers', t.brokers.length);
    add('properties', t.properties.length);
    add('listings', t.listings.length);
    add('price_history', t.priceHistory.length);
    add('sales', t.sales.length);
    add('loans', t.loans.length);
    add('ingest_issues', t.ingestIssues.length);
  }
  return c;
}

export function DataPage() {
  const m = useMarket();
  const engine = useEngineStatus();
  const [counts, setCounts] = useState<Counts | null>(null);
  const [sqlCounts, setSqlCounts] = useState<Counts | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setCounts(memoryCounts()), 20);
    void getEngine().catch(() => undefined);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    if (engine.status !== 'ready' || !m.scored) return;
    const sql = TABLES.map((t) => `SELECT '${t}' AS t, count(*)::int AS n FROM ${t}`).join(' UNION ALL ');
    // Wait a beat so the score rewrite for the current buy box lands first.
    const id = window.setTimeout(() => {
      runQuery(sql)
        .then((r) => setSqlCounts(Object.fromEntries(r.rows.map((x) => [x.t as string, x.n as number]))))
        .catch(() => undefined);
    }, 300);
    return () => window.clearTimeout(id);
  }, [engine.status, m.scored]);

  const nyc = counts ? getMarketTables('nyc') : null;

  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        eyebrow="Data"
        title="How the data is built"
        description="Every listing, sale and loan in SubNest lives in one Postgres schema, designed for any city from day one. This page shows the schema, where each row came from, what the ingest pipeline merged or set aside, and a read-only SQL console over the same tables. All rows are fictional sample data generated with a fixed seed, as of 7 Dec 2026."
        actions={<MarketSwitcher />}
      />

      {!counts || !nyc ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-[74px]" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Active listings" sub="New York + London">
            {(counts.listings - countStatus('in_contract') - countStatus('withdrawn')).toLocaleString('en-US')}
          </Stat>
          <Stat label="Closed sales" sub="Last 36 months">
            {counts.sales.toLocaleString('en-US')}
          </Stat>
          <Stat label="Loans on record" sub="With maturity dates">
            {counts.loans.toLocaleString('en-US')}
          </Stat>
          <Stat label="Feed rows set aside" sub="Merged or quarantined">
            {counts.ingest_issues.toLocaleString('en-US')}
          </Stat>
        </div>
      )}

      <Card title="Schema" subtitle="Twelve tables in four groups. Arrows point from a row to the row it references. Areas and money are in each market’s own unit and currency." actions={<a className="text-[12.5px] font-semibold text-ink-700 hover:underline" href="https://github.com/divyanshmaurya/subnest_upgrade/blob/main/db/schema.sql" target="_blank" rel="noreferrer">db/schema.sql</a>}>
        <SchemaDiagram counts={sqlCounts ?? counts} />
      </Card>

      <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
        <Card
          title="Row counts"
          subtitle="Counted twice: by the TypeScript that generated the rows, and by Postgres after loading them. They must match."
          actions={<EngineBadge />}
          bodyClassName="px-0 py-0"
        >
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-slate-100 text-left text-[11px] tracking-[0.06em] text-slate-500 uppercase">
                <th className="px-4 py-2 font-semibold sm:px-5">Table</th>
                <th className="px-3 py-2 text-right font-semibold">Generated</th>
                <th className="px-4 py-2 text-right font-semibold sm:px-5">In Postgres</th>
              </tr>
            </thead>
            <tbody>
              {TABLES.map((t) => {
                const mem = t === 'listing_scores' ? (m.scored?.length ?? null) : (counts?.[t] ?? null);
                const sql = sqlCounts?.[t];
                const scoreNote = t === 'listing_scores' && m.marketId !== 'nyc';
                return (
                  <tr key={t} className="border-b border-slate-100 last:border-0">
                    <td className="px-4 py-1.5 font-mono text-[12.5px] text-slate-800 sm:px-5">{t}</td>
                    <td className="tnum px-3 py-1.5 text-right text-slate-700">{mem == null ? '…' : mem.toLocaleString('en-US')}</td>
                    <td className="tnum px-4 py-1.5 text-right sm:px-5">
                      {sql == null ? (
                        <span className="text-slate-400">{engine.status === 'error' ? 'n/a' : '…'}</span>
                      ) : (
                        <span className={cx('inline-flex items-center gap-1', sql === mem || scoreNote ? 'text-emerald-700' : 'text-amber-700')}>
                          {sql.toLocaleString('en-US')} {sql === mem ? '✓' : ''}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="border-t border-slate-100 px-4 py-2.5 text-[12px] text-slate-500 sm:px-5">listing_scores holds the open market’s active listings, scored against its buy box.</p>
        </Card>
        <Sources marketId={m.marketId} />
      </div>

      <IngestReport marketId={m.marketId} />

      <SqlConsole />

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

      <AddingAMarket />
    </div>
  );
}

function countStatus(status: string): number {
  return MARKET_IDS.reduce((s, id) => s + getMarketTables(id).listings.filter((l) => l.status === status).length, 0);
}

// ------------------------------------------------------------------ schema diagram

interface Box {
  t: string;
  x: number;
  y: number;
  cols: string[];
  group: 'ref' | 'fact' | 'quality' | 'derived';
}

const BOXES: Box[] = [
  { t: 'markets', x: 10, y: 10, cols: ['currency', 'area_unit'], group: 'ref' },
  { t: 'submarkets', x: 10, y: 140, cols: ['district', 'centroid'], group: 'ref' },
  { t: 'sources', x: 10, y: 290, cols: ['kind', 'last_refreshed'], group: 'quality' },
  { t: 'owners', x: 240, y: 10, cols: ['owner_type'], group: 'ref' },
  { t: 'properties', x: 240, y: 140, cols: ['asset_class', 'gross_area', 'allowed_far'], group: 'fact' },
  { t: 'ingest_issues', x: 240, y: 290, cols: ['action', 'rule', 'raw'], group: 'quality' },
  { t: 'listings', x: 470, y: 10, cols: ['asking_price', 'noi_in_place', 'occupancy'], group: 'fact' },
  { t: 'sales', x: 470, y: 160, cols: ['closed_on', 'price', 'cap_rate'], group: 'fact' },
  { t: 'loans', x: 470, y: 290, cols: ['balance', 'maturity_date'], group: 'fact' },
  { t: 'price_history', x: 700, y: 10, cols: ['old_price', 'new_price'], group: 'fact' },
  { t: 'listing_scores', x: 700, y: 130, cols: ['fit_score', 'signals'], group: 'derived' },
  { t: 'brokers', x: 700, y: 260, cols: ['firm'], group: 'ref' },
];
const W = 190;
const hOf = (b: Box) => 34 + b.cols.length * 16 + 8;

const EDGES: [string, string][] = [
  ['submarkets', 'markets'],
  ['properties', 'submarkets'],
  ['properties', 'owners'],
  ['listings', 'properties'],
  ['sales', 'properties'],
  ['loans', 'properties'],
  ['price_history', 'listings'],
  ['listing_scores', 'listings'],
  ['listings', 'brokers'],
  ['ingest_issues', 'sources'],
  ['properties', 'sources'],
];

const GROUP_STYLE: Record<Box['group'], { fill: string; stroke: string; head: string }> = {
  ref: { fill: '#ffffff', stroke: '#cdc6b8', head: '#f0ede6' },
  fact: { fill: '#ffffff', stroke: '#8bb5a2', head: '#dbe9e2' },
  quality: { fill: '#ffffff', stroke: '#e0a580', head: '#f6e3d7' },
  derived: { fill: '#ffffff', stroke: '#234f40', head: '#234f40' },
};

function anchor(a: Box, b: Box): [number, number] {
  const ax = a.x + W / 2;
  const ay = a.y + hOf(a) / 2;
  const bx = b.x + W / 2;
  const by = b.y + hOf(b) / 2;
  const dx = bx - ax;
  const dy = by - ay;
  if (Math.abs(dx) * hOf(a) > Math.abs(dy) * W) return [dx > 0 ? a.x + W : a.x, ay];
  return [ax, dy > 0 ? a.y + hOf(a) : a.y];
}

function SchemaDiagram({ counts }: { counts: Counts | null }) {
  const by = new Map(BOXES.map((b) => [b.t, b]));
  return (
    <div className="-mx-1 overflow-x-auto pb-1">
      <svg viewBox="0 0 900 380" className="min-w-[760px]" role="img" aria-label="Entity diagram of the market database">
        <defs>
          <marker id="arr" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 0L8 4L0 8z" fill="#6f695f" />
          </marker>
        </defs>
        {EDGES.map(([from, to]) => {
          const a = by.get(from)!;
          const b = by.get(to)!;
          const [x1, y1] = anchor(a, b);
          const [x2, y2] = anchor(b, a);
          const dashed = to === 'sources';
          return <line key={`${from}-${to}`} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#9d968a" strokeWidth="1.3" strokeDasharray={dashed ? '4 3' : undefined} markerEnd="url(#arr)" />;
        })}
        {BOXES.map((b) => {
          const s = GROUP_STYLE[b.group];
          const n = counts?.[b.t];
          return (
            <g key={b.t}>
              <rect x={b.x} y={b.y} width={W} height={hOf(b)} rx="8" fill={s.fill} stroke={s.stroke} strokeWidth="1.4" />
              <path d={`M${b.x} ${b.y + 8}a8 8 0 0 1 8-8h${W - 16}a8 8 0 0 1 8 8v18h-${W}z`} fill={s.head} />
              <text x={b.x + 10} y={b.y + 18} className="font-mono" fontSize="12.5" fontWeight="700" fill={b.group === 'derived' ? '#ffffff' : '#1c1a17'}>
                {b.t}
              </text>
              {n != null && (
                <text x={b.x + W - 10} y={b.y + 18} textAnchor="end" fontSize="11" fill={b.group === 'derived' ? '#dbe9e2' : '#56514a'}>
                  {n.toLocaleString('en-US')} rows
                </text>
              )}
              {b.cols.map((c, i) => (
                <text key={c} x={b.x + 10} y={b.y + 44 + i * 16} className="font-mono" fontSize="11" fill="#56514a">
                  {c}
                </text>
              ))}
            </g>
          );
        })}
      </svg>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 px-1 text-[11.5px] text-slate-500">
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#dbe9e2] ring-1 ring-[#8bb5a2]" />Facts</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#f0ede6] ring-1 ring-[#cdc6b8]" />Reference</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#f6e3d7] ring-1 ring-[#e0a580]" />Data quality</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#234f40]" />Derived by code</span>
        <span>Dashed: every fact row also carries source_id and updated_at.</span>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ sources

function Sources({ marketId }: { marketId: MarketId }) {
  const t = getMarketTables(marketId);
  const KIND: Record<string, string> = { broker_feed: 'Broker feed', public_record: 'Public record', manual: 'Manual entry' };
  return (
    <Card title="Sources and freshness" subtitle={`Feeds for ${MARKET_CONFIGS[marketId].market.name}. Age is counted from the as-of date, ${fmtDate(MARKET_AS_OF)}.`} bodyClassName="px-0 py-0">
      <ul className="divide-y divide-slate-100">
        {t.sources.map((s) => {
          const age = daysBetween(s.lastRefreshed, MARKET_AS_OF);
          return (
            <li key={s.id} className="flex items-start justify-between gap-3 px-4 py-3 sm:px-5">
              <div className="min-w-0">
                <div className="text-[13.5px] font-semibold text-slate-900">{s.name}</div>
                <div className="mt-0.5 text-[12px] text-slate-500">
                  {KIND[s.kind]} · {s.rowsReceived.toLocaleString('en-US')} rows on last refresh
                </div>
              </div>
              <Badge tone={age <= 1 ? 'ok' : age <= 7 ? 'info' : 'warn'}>{age === 0 ? 'Today' : `${age} day${age === 1 ? '' : 's'} old`}</Badge>
            </li>
          );
        })}
      </ul>
      <p className="border-t border-slate-100 px-4 py-2.5 text-[12px] text-slate-500 sm:px-5">
        When two feeds send the same building, the freshest broker feed wins and manual entries come last. Sales and loans come from public records.
      </p>
    </Card>
  );
}

// ------------------------------------------------------------------ ingest report

const SHOW_FIELDS: { k: string; label: string }[] = [
  { k: 'address', label: 'Address' },
  { k: 'sourceId', label: 'Source' },
  { k: 'askingPrice', label: 'Asking price' },
  { k: 'grossArea', label: 'Gross area' },
  { k: 'lat', label: 'Latitude' },
  { k: 'lng', label: 'Longitude' },
  { k: 'occupancy', label: 'Occupancy' },
  { k: 'listedOn', label: 'Listed on' },
  { k: 'submarketId', label: 'Submarket' },
];

const RULE_FIELD: Partial<Record<IngestRule, string[]>> = {
  asking_price_missing: ['askingPrice'],
  area_not_positive: ['grossArea'],
  coordinates_outside_market: ['lat', 'lng'],
  occupancy_out_of_range: ['occupancy'],
  listed_on_in_future: ['listedOn'],
  submarket_unknown: ['submarketId'],
  price_per_area_implausible: ['askingPrice', 'grossArea'],
};

function IngestReport({ marketId }: { marketId: MarketId }) {
  const t = getMarketTables(marketId);
  const units = unitView(MARKET_CONFIGS[marketId].market, false);
  const merged = t.ingestIssues.filter((i) => i.action === 'merged_duplicate');
  const quarantined = t.ingestIssues.filter((i) => i.action === 'quarantined');
  const byRule = useMemo(() => {
    const m = new Map<string, typeof quarantined>();
    for (const q of quarantined) m.set(q.rule, [...(m.get(q.rule) ?? []), q]);
    return [...m].sort((a, b) => b[1].length - a[1].length);
  }, [quarantined]);
  const [pick, setPick] = useState(0);
  const example = merged[pick % Math.max(1, merged.length)];
  const raw = example ? (JSON.parse(example.raw) as Record<string, unknown>) : null;
  const kept = example ? t.listings.find((l) => l.id === example.listingId) : null;
  const keptProp = kept ? t.properties.find((p) => p.id === kept.propertyId) : null;
  const keptRow: Record<string, unknown> | null = kept && keptProp ? { ...keptProp, ...kept } : null;
  const src = (id: unknown) => t.sources.find((s) => s.id === id)?.name ?? String(id);
  const show = (k: string, v: unknown) => (k === 'sourceId' ? src(v) : k === 'askingPrice' ? money(v as number, units) : k === 'grossArea' ? `${formatCell(v)} ${units.areaUnit === 'sf' ? 'SF' : 'sq m'}` : formatCell(v));
  const loaded = t.listings.length;

  return (
    <Card title="Ingest report" subtitle={`Every raw row from ${MARKET_CONFIGS[marketId].market.name}’s feeds is accounted for: loaded, merged into another row, or quarantined with the rule that failed.`}>
      <div className="grid gap-2 sm:grid-cols-4">
        {[
          ['Raw rows received', t.rawReceived, 'text-slate-900'],
          ['Duplicates merged', merged.length, 'text-ink-700'],
          ['Quarantined', quarantined.length, 'text-brass-700'],
          ['Listings loaded', loaded, 'text-emerald-700'],
        ].map(([label, n, c], i) => (
          <div key={label as string} className="relative rounded-lg bg-slate-50 px-3 py-2.5 ring-1 ring-slate-200">
            <div className="text-[11px] font-semibold tracking-[0.06em] text-slate-500 uppercase">{label}</div>
            <div className={cx('tnum mt-0.5 text-[22px] font-semibold', c as string)}>
              {i > 0 && i < 3 ? '− ' : i === 3 ? '= ' : ''}
              {(n as number).toLocaleString('en-US')}
            </div>
          </div>
        ))}
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2 [&>*]:min-w-0">
        <div>
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-[13.5px] font-bold text-slate-900">A duplicate, before and after</h4>
            {merged.length > 1 && (
              <Button size="sm" variant="ghost" onClick={() => setPick((p) => p + 1)}>
                Next example
              </Button>
            )}
          </div>
          {example && raw && keptRow ? (
            <>
              <p className="mt-1 text-[12.5px] text-slate-600">{example.detail}</p>
              <div className="mt-2 overflow-x-auto rounded-lg ring-1 ring-slate-200">
                <table className="w-full min-w-[460px] text-[12.5px]">
                  <thead className="bg-slate-50 text-left text-[11px] tracking-[0.05em] text-slate-500 uppercase">
                    <tr>
                      <th className="px-3 py-1.5 font-semibold">Field</th>
                      <th className="px-3 py-1.5 font-semibold">Kept · {kept!.id}</th>
                      <th className="px-3 py-1.5 font-semibold">Merged · {example.rawId.replace(/^raw-/, '')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {SHOW_FIELDS.filter((f) => f.k !== 'submarketId').map((f) => {
                      const a = show(f.k, keptRow[f.k]);
                      const b = show(f.k, raw[f.k]);
                      return (
                        <tr key={f.k} className="border-t border-slate-100">
                          <td className="px-3 py-1.5 text-slate-500">{f.label}</td>
                          <td className="tnum px-3 py-1.5 text-slate-900">{a}</td>
                          <td className={cx('tnum px-3 py-1.5', a !== b ? 'bg-brass-50 font-semibold text-brass-800' : 'text-slate-500')}>{b}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="mt-1.5 text-[11.5px] text-slate-500">Shaded cells differ from the kept row. Rule: {INGEST_RULES.duplicate_building}.</p>
            </>
          ) : (
            <p className="mt-2 text-[13px] text-slate-500">No duplicates in this market’s feeds.</p>
          )}
        </div>

        <div>
          <h4 className="text-[13.5px] font-bold text-slate-900">Rows quarantined, by rule</h4>
          <ul className="mt-2 divide-y divide-slate-100 rounded-lg ring-1 ring-slate-200">
            {byRule.map(([rule, rows]) => {
              const r0 = JSON.parse(rows[0].raw) as Record<string, unknown>;
              const fields = RULE_FIELD[rule as IngestRule] ?? [];
              return (
                <li key={rule} className="px-3 py-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-mono text-[12px] font-semibold text-slate-900">{rule}</div>
                      <div className="text-[12px] text-slate-600">{INGEST_RULES[rule as IngestRule]}</div>
                    </div>
                    <Badge tone="warn">{rows.length}</Badge>
                  </div>
                  <div className="mt-1 truncate text-[11.5px] text-slate-500" title={rows[0].raw}>
                    e.g. {String(r0.address)}: {fields.map((k) => `${SHOW_FIELDS.find((f) => f.k === k)?.label ?? k} = ${formatCell(r0[k])}`).join(', ')}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </Card>
  );
}

// ------------------------------------------------------------------ SQL console

function SqlConsole() {
  const engine = useEngineStatus();
  const [sql, setSql] = useState(() => sessionStorage.getItem(CONSOLE_SQL_KEY) ?? SAVED_QUERIES[0].sql);
  const [active, setActive] = useState(() => (sessionStorage.getItem(CONSOLE_SQL_KEY) ? '' : SAVED_QUERIES[0].id));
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
    if (engine.status === 'ready' && !result && !error) void run(sql);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine.status]);

  return (
    <Card id="sql-console" title="SQL console" subtitle="Read-only Postgres over the tables above, running in your browser (PGlite, Postgres compiled to WebAssembly). Pick a saved query or write your own." actions={<EngineBadge />}>
      <div className="flex flex-wrap gap-1.5">
        {SAVED_QUERIES.map((q) => (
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
      <p className="mt-2 text-[12.5px] text-slate-600">{SAVED_QUERIES.find((q) => q.id === active)?.why ?? 'Your query.'}</p>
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

// ------------------------------------------------------------------ adding a market

function AddingAMarket() {
  return (
    <Card title="Adding a market" subtitle="The schema is global: a new city is configuration and a feed, not new code.">
      <div className="grid gap-4 md:grid-cols-[1.2fr_1fr] [&>*]:min-w-0">
        <ol className="space-y-2.5 text-[13px] text-slate-700">
          <li>
            <span className="font-semibold text-slate-900">1. One row in markets</span> with its currency and area unit.
            <pre className="mt-1.5 overflow-x-auto rounded-md bg-slate-50 px-2.5 py-1.5 font-mono text-[11.5px] text-slate-800 ring-1 ring-slate-200">
              {`INSERT INTO markets VALUES ('london', 'London', 'GB', 'London', 'GBP', 'sqm');`}
            </pre>
          </li>
          <li>
            <span className="font-semibold text-slate-900">2. Its submarkets</span> with a district and a centroid (a boundary polygon if you have one).
          </li>
          <li>
            <span className="font-semibold text-slate-900">3. A feed in sources.</span> The same ingest rules, comps, signals and fit score run unchanged.
          </li>
        </ol>
        <div className="rounded-lg bg-slate-50 p-3 ring-1 ring-slate-200">
          <div className="text-[11px] font-semibold tracking-[0.06em] text-slate-500 uppercase">Markets loaded</div>
          <ul className="mt-2 space-y-2">
            {MARKET_IDS.map((id) => {
              const t = getMarketTables(id);
              const mk = MARKET_CONFIGS[id].market;
              return (
                <li key={id} className="flex items-center justify-between gap-3 text-[13px]">
                  <span className="font-semibold text-slate-900">{mk.name}</span>
                  <span className="tnum text-slate-600">
                    {t.listings.filter((l) => l.status === 'active').length.toLocaleString('en-US')} listings · {mk.currency} · {mk.areaUnit === 'sf' ? 'square feet' : 'square metres'}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-[12px] text-slate-500">London was generated by the same code path as New York, with a different market row, submarkets and feed.</p>
        </div>
      </div>
    </Card>
  );
}
