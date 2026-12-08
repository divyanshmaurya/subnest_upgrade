import { useEffect, useMemo, useState } from 'react';
import { fmtDate, fmtInt } from '../../shared/format';
import { Badge, Card, Note, cx } from '../components/ui';
import { Skeleton } from '../market/bits';
import { RECORDS_URL, useRecords } from './RecordsState';
import { useRecordsData, type RecordsData } from './useRecordsData';

function when(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return `${fmtDate(iso)}${iso.length > 10 ? ` ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}` : ''}`;
}

const STATE_TONE = { loaded: 'ok', not_loaded: 'warn', failed: 'bad', skipped: 'neutral' } as const;
const STATE_TEXT = { loaded: 'Loaded', not_loaded: 'Not loaded yet', failed: 'Last run failed (previous data kept)', skipped: 'Skipped this run' } as const;

/** Sync status, sources, coverage and ingest report for the public records. */
export function RecordsDataSection() {
  const r = useRecords();
  const { data } = useRecordsData();
  const [issues, setIssues] = useState<{ rows: { source: string; ref: string; rule: string; detail: string }[] } | null>(null);
  useEffect(() => {
    if (!r.manifest) return;
    const base = r.origin === 'aws' ? `${RECORDS_URL}/records/` : '/data/records/';
    const f = (r.manifest.sources as { id: string; file: string | null }[]).find((s) => s.id === 'issues')?.file ?? 'issues.json';
    fetch(base + f)
      .then((x) => (x.ok ? x.json() : null))
      .then(setIssues)
      .catch(() => setIssues(null));
  }, [r.manifest, r.origin]);

  if (r.status === 'loading') return <Skeleton className="h-64" />;
  if (!r.manifest) return <Note tone="bad">The public-record manifest could not be loaded, from AWS or from the copy bundled with the site.</Note>;
  const sources = r.manifest.sources.filter((s) => s.id !== 'issues');

  return (
    <>
      <Card
        title="Sync status"
        subtitle="Checked hourly. Updated when the publisher updates. Each source changes on its own schedule: daily, monthly or yearly."
        actions={
          <Badge tone={r.origin === 'aws' ? 'ok' : 'neutral'} title={r.awsNote ?? undefined}>
            {r.origin === 'aws' ? 'Using the synced copy on AWS' : 'Using the bundled copy'}
          </Badge>
        }
        bodyClassName="px-0 py-0"
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-[12.5px]">
            <thead className="bg-slate-50 text-left text-[11px] text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-2 font-medium">Source</th>
                <th className="px-3 py-2 font-medium">State</th>
                <th className="px-3 py-2 font-medium">Publisher's last update</th>
                <th className="px-3 py-2 font-medium">Our last check</th>
                <th className="px-3 py-2 font-medium">Our last fetch</th>
                <th className="px-3 py-2 text-right font-medium">Rows</th>
                <th className="px-4 py-2 font-medium">Period · thresholds</th>
              </tr>
            </thead>
            <tbody className="tnum">
              {sources.map((s) => (
                <tr key={s.id} className="border-t border-slate-100 align-top">
                  <td className="px-4 py-2">
                    <a href={s.url} target="_blank" rel="noreferrer" className="font-semibold text-slate-900 hover:underline">
                      {s.name}
                    </a>
                    <div className="text-[11px] text-slate-500">
                      {s.publisher} · <span className="font-mono">{s.dataset}</span>
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    <Badge tone={STATE_TONE[s.state]}>{STATE_TEXT[s.state]}</Badge>
                    {s.note && <div className="mt-1 max-w-[220px] text-[11px] text-slate-500">{s.note}</div>}
                  </td>
                  <td className="px-3 py-2">{when(s.publisherUpdated)}</td>
                  <td className="px-3 py-2">{when(s.lastCheck)}</td>
                  <td className="px-3 py-2">{when(s.lastFetch)}</td>
                  <td className="px-3 py-2 text-right font-semibold">{fmtInt(s.rows)}</td>
                  <td className="max-w-[300px] px-4 py-2 text-[11.5px] text-slate-600">
                    {s.period}
                    {s.thresholds ? <div className="text-slate-500">{s.thresholds}</div> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="border-t border-slate-100 px-4 py-2.5 text-[12px] text-slate-600">
          <b>Where data is kept.</b> Public records sit in SubNest's own storage on AWS (a private S3 bucket behind CloudFront), refreshed by an hourly job, with a copy bundled in the site as a fallback. Workspace data (pipeline, underwriting, portfolio, rent rolls, listings, reports) sits in the workspace database, behind row-level security. Manifest generated {when(r.manifest.generatedAt)}.
        </p>
      </Card>

      {data && <Coverage data={data} />}

      <Card title="Ingest report: public records" subtitle="Rows the sync set aside, with the rule each one failed. Nothing is fixed by guessing." bodyClassName="px-0 py-0">
        {!issues ? (
          <p className="px-5 py-4 text-[12.5px] text-slate-500">No ingest report in this copy.</p>
        ) : issues.rows.length === 0 ? (
          <p className="px-5 py-4 text-[12.5px] text-slate-600">No rows were set aside in the last sync.</p>
        ) : (
          <IssueTable rows={issues.rows} />
        )}
      </Card>

      <Card title="Add a market" subtitle="Each city is a set of adapters behind one interface: check for changes, fetch, normalize, validate, load.">
        <div className="space-y-2 text-[12.5px] leading-relaxed text-slate-700">
          <p>
            New York runs on the adapters in <code className="font-mono text-[11.5px]">shared/records/</code>, one per source, keyed by the city's parcel id (BBL, <code className="font-mono text-[11.5px]">parcel_scheme = 'nyc_bbl'</code>). A second city brings its own parcel scheme and its own adapters; the screens read the same files.
          </p>
          <p className="flex flex-wrap items-center gap-2">
            <b>London</b> <Badge tone="neutral">Planned</Badge> HM Land Registry Price Paid Data (recorded sales) and its UK and overseas companies that own property datasets (corporate ownership), keyed by title number and UPRN.
          </p>
        </div>
      </Card>
    </>
  );
}

function IssueTable({ rows }: { rows: { source: string; ref: string; rule: string; detail: string }[] }) {
  const [shown, setShown] = useState(25);
  const bySource = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rows) m.set(r.source, (m.get(r.source) ?? 0) + 1);
    return [...m.entries()];
  }, [rows]);
  return (
    <div>
      <p className="px-4 pt-3 text-[12px] text-slate-600">
        {bySource.map(([s, n]) => (
          <span key={s} className="mr-3">
            {s}: <b className="tnum">{fmtInt(n)}</b>
          </span>
        ))}
      </p>
      <div className="overflow-x-auto">
        <table className="mt-2 w-full min-w-[620px] text-[12px]">
          <thead className="bg-slate-50 text-left text-[11px] text-slate-500 uppercase">
            <tr>
              <th className="px-4 py-1.5 font-medium">Source</th>
              <th className="px-3 py-1.5 font-medium">Row</th>
              <th className="px-3 py-1.5 font-medium">Rule</th>
              <th className="px-4 py-1.5 font-medium">Detail</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, shown).map((r, i) => (
              <tr key={i} className="border-t border-slate-100">
                <td className="px-4 py-1.5">{r.source}</td>
                <td className="px-3 py-1.5 font-mono text-[11px]">{r.ref}</td>
                <td className="px-3 py-1.5">{r.rule}</td>
                <td className="px-4 py-1.5 text-slate-600">{r.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > shown && (
        <button type="button" className="px-4 py-2 text-[12px] font-semibold text-ink-700 hover:underline" onClick={() => setShown((n) => n + 100)}>
          Show more ({fmtInt(rows.length - shown)} left)
        </button>
      )}
    </div>
  );
}

function Coverage({ data }: { data: RecordsData }) {
  const rows = useMemo(() => {
    const share = <T,>(arr: T[], f: (r: T) => unknown) => (arr.length ? arr.filter((r) => { const v = f(r); return v != null && v !== '' && !(Array.isArray(v) && v.length === 0); }).length / arr.length : 0);
    const b = data.buildings;
    const d = data.documents;
    const rp = data.reports;
    const props = data.loans.flatMap((l) => l.properties);
    return [
      { table: 'properties', field: 'gross SF', n: b.length, share: share(b, (x) => x.grossSf), source: 'PLUTO' },
      { table: 'properties', field: 'year built', n: b.length, share: share(b, (x) => x.yearBuilt), source: 'PLUTO' },
      { table: 'properties', field: 'floors', n: b.length, share: share(b, (x) => x.floors), source: 'PLUTO' },
      { table: 'properties', field: 'zoning', n: b.length, share: share(b, (x) => x.zoning), source: 'PLUTO' },
      { table: 'properties', field: 'building frontage and depth', n: b.length, share: share(b, (x) => (x.bldgFront && x.bldgDepth ? 1 : null)), source: 'PLUTO' },
      { table: 'properties', field: 'owner as recorded', n: b.length, share: share(b, (x) => x.owner), source: 'PLUTO' },
      { table: 'recorded_documents', field: 'amount', n: d.length, share: share(d, (x) => x.amount), source: 'ACRIS' },
      { table: 'recorded_documents', field: 'parties', n: d.length, share: share(d, (x) => (x.party1.length || x.party2.length ? 1 : null)), source: 'ACRIS' },
      { table: 'building_reports', field: 'occupancy', n: rp.length, share: share(rp, (x) => x.occupancy), source: 'Benchmarking' },
      { table: 'building_reports', field: 'ENERGY STAR score', n: rp.length, share: share(rp, (x) => x.energyStar), source: 'Benchmarking' },
      { table: 'securitized_loan_properties', field: 'matched building', n: props.length, share: share(props, (x) => x.bbl), source: 'SEC' },
      { table: 'securitized_loan_properties', field: 'NOI', n: props.length, share: share(props, (x) => x.noi), source: 'SEC' },
      { table: 'securitized_loan_properties', field: 'occupancy', n: props.length, share: share(props, (x) => x.occupancy), source: 'SEC' },
    ];
  }, [data]);
  return (
    <Card title="Coverage" subtitle="How much of each field the publisher filled. Zero, for a year or a dimension, counts as unknown." bodyClassName="px-0 py-0">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-[12.5px]">
          <thead className="bg-slate-50 text-left text-[11px] text-slate-500 uppercase">
            <tr>
              <th className="px-4 py-1.5 font-medium">Table</th>
              <th className="px-3 py-1.5 font-medium">Field</th>
              <th className="px-3 py-1.5 text-right font-medium">Rows</th>
              <th className="px-3 py-1.5 font-medium">Filled</th>
              <th className="px-4 py-1.5 font-medium">Source</th>
            </tr>
          </thead>
          <tbody className="tnum">
            {rows.map((r) => (
              <tr key={r.table + r.field} className="border-t border-slate-100">
                <td className="px-4 py-1.5 font-mono text-[11.5px]">{r.table}</td>
                <td className="px-3 py-1.5">{r.field}</td>
                <td className="px-3 py-1.5 text-right">{fmtInt(r.n)}</td>
                <td className="px-3 py-1.5">
                  <span className="flex items-center gap-2">
                    <span className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
                      <span className={cx('block h-full rounded-full', r.share > 0.9 ? 'bg-emerald-600' : r.share > 0.5 ? 'bg-ink-600' : 'bg-amber-500')} style={{ width: `${Math.round(r.share * 100)}%` }} />
                    </span>
                    {r.n ? `${Math.round(r.share * 100)}%` : '—'}
                  </span>
                </td>
                <td className="px-4 py-1.5 text-slate-600">{r.source}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
