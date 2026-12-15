import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { DEFAULT_APPRAISAL, METHOD_LABEL, normalizeAssumptions, type AppraisalAssumptions, type CapView } from '../../shared/appraisal';
import { buildAddressIndex } from '../../shared/addressMatch';
import { addDays } from '../../shared/dates';
import { parseSetups, type SetupParse } from '../../shared/firmSetups';
import { fmtDate, fmtInt, fmtMoney, fmtMoneyShort, fmtPct } from '../../shared/format';
import type { ListColumn } from '../../shared/listExport';
import type { OwnerLink } from '../../shared/ownerGroups';
import { EXCHANGE_CLOSE_DAYS, EXCHANGE_IDENTIFY_DAYS, recentSellers } from '../../shared/recentSellers';
import type { RecordAssetClass } from '../../shared/records/types';
import { ALERT_RULES, backtestAgainstSales, lenderParent, type BuildingFinance, type LenderCard, type OwnerScorecard } from '../../shared/scorecards';
import { Badge, Button, Card, Note, cx } from '../components/ui';
import { Skeleton } from '../market/bits';
import { useWorkspace } from '../state/Workspace';
import { useWorkspaceItems } from '../state/WorkspaceItems';
import { isLenderName } from '../../shared/entityName';
import { AlertBadges, NOT_GRADED, NOT_IN_RECORD, partyText } from './AnalyticsSections';
import { ListExportButton } from './ListExportButton';
import type { Analytics } from './useAnalytics';
import type { RecordsData } from './useRecordsData';
import { ASSET_TEXT, gsf } from './text';

/** Runs a heavy computation after the screen paints; null until it is done. */
export function useLater<T>(fn: () => T, deps: unknown[]): T | null {
  const [v, setV] = useState<{ deps: unknown[]; v: T } | null>(null);
  useEffect(() => {
    let live = true;
    const t = window.setTimeout(() => {
      const r = fn();
      if (live) setV({ deps, v: r });
    }, 20);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return v && v.deps.length === deps.length && v.deps.every((d, i) => d === deps[i]) ? v.v : null;
}

function Tiles({ items }: { items: [string, ReactNode][] }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {items.map(([l, n], i) => (
        <div key={l} className={cx('rounded-xl px-3.5 py-3 ring-1', i === 0 ? 'bg-ink-900 text-white ring-ink-900' : 'bg-white ring-slate-200')}>
          <div className={cx('text-[11.5px] font-medium', i === 0 ? 'text-ink-200' : 'text-slate-500')}>{l}</div>
          <div className="tnum mt-0.5 text-[20px] font-bold">{n}</div>
        </div>
      ))}
    </div>
  );
}

const Loading = ({ label }: { label: string }) => (
  <div className="space-y-2" aria-busy="true" aria-label={label}>
    <Skeleton className="h-16" />
    <Skeleton className="h-80" />
  </div>
);

const money = (v: number | null | undefined) => (v != null ? fmtMoneyShort(v) : NOT_IN_RECORD);
const pct0 = (v: number | null | undefined) => (v != null ? fmtPct(v, 0) : NOT_GRADED);
const th = 'py-1.5 pr-2 font-medium';

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <input
      type="search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      aria-label={placeholder}
      className="h-8 w-full max-w-xs rounded-lg bg-white px-3 text-[12.5px] ring-1 ring-slate-300 outline-none focus:ring-ink-600"
    />
  );
}

// ---------------------------------------------------------------- Call list

type AlertFilter = 'all' | 'belowDebt' | 'belowBasis' | 'highVacancy';

const CALL_COLUMNS: ListColumn<BuildingFinance & { owner: string }>[] = [
  { header: 'Address', value: (r) => r.building.address, width: 32 },
  { header: 'BBL', value: (r) => r.bbl, width: 12 },
  { header: 'Alerts', value: (r) => r.alerts.map((a) => a.label).join('; '), width: 40 },
  { header: 'Severity', value: (r) => r.severity, fmt: 'int' },
  { header: 'Blended appraisal', value: (r) => r.appraisal.value, fmt: 'money' },
  { header: 'Appraisal low', value: (r) => r.appraisal.low, fmt: 'money' },
  { header: 'Appraisal high', value: (r) => r.appraisal.high, fmt: 'money' },
  { header: 'Debt', value: (r) => r.debt?.amount, fmt: 'money' },
  { header: 'Debt source', value: (r) => r.debt?.label, width: 30 },
  { header: 'Loan to value', value: (r) => r.ltv, fmt: 'pct' },
  { header: 'Basis', value: (r) => r.basis?.amount, fmt: 'money' },
  { header: 'Basis date', value: (r) => r.basis?.date },
  { header: 'Vacancy %', value: (r) => r.vacancy?.pct, fmt: 'int' },
  { header: 'Owner', value: (r) => r.owner, width: 30 },
  { header: 'Lender (recorded)', value: (r) => (r.debt?.lenders.length ? partyText(r.debt.lenders, 1, isLenderName) : null), width: 30 },
];

export function CallListTab({ an, onOpen, onOwner }: { an: Analytics; onOpen: (bbl: string) => void; onOwner: (id: string) => void }) {
  const rows = useLater(() => an.callList(), [an]);
  const owners = useLater(() => an.owners(), [an]);
  const [filter, setFilter] = useState<AlertFilter>('all');
  const [q, setQ] = useState('');
  const [n, setN] = useState(50);
  const shown = useMemo(() => {
    if (!rows) return [];
    const ql = q.trim().toUpperCase();
    return rows
      .filter((r) => filter === 'all' || r.alerts.some((a) => a.key === filter))
      .filter((r) => !ql || r.building.address.includes(ql) || (r.debt?.lenders ?? []).some((l) => l.includes(ql)))
      .map((r) => {
        const gid = owners?.byBbl.get(r.bbl)?.[0];
        return { ...r, owner: gid ? (owners!.byId.get(gid)?.name ?? '') : '', gid };
      });
  }, [rows, owners, filter, q]);
  if (!rows) return <Loading label="Working out every building's appraisal and alerts" />;
  const count = (k: AlertFilter) => rows.filter((r) => r.alerts.some((a) => a.key === k)).length;
  return (
    <div className="space-y-3">
      <Tiles
        items={[
          ['Buildings to call', fmtInt(rows.length)],
          ['Appraisal below debt (double)', fmtInt(count('belowDebt'))],
          ['Appraisal below basis', fmtInt(count('belowBasis'))],
          [`Occupancy ${ALERT_RULES.maxOccupancyPct}% or less`, fmtInt(count('highVacancy'))],
        ]}
      />
      <div className="flex flex-wrap items-center gap-2">
        {(['all', 'belowDebt', 'belowBasis', 'highVacancy'] as AlertFilter[]).map((k) => (
          <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)} className={cx('rounded-full px-3 py-1 text-[12.5px] font-semibold ring-1', filter === k ? 'bg-ink-800 text-white ring-ink-800' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50')}>
            {k === 'all' ? 'All alerts' : k === 'belowDebt' ? 'Below debt' : k === 'belowBasis' ? 'Below basis' : 'High vacancy'}
          </button>
        ))}
        <span className="ml-auto w-full sm:w-auto">
          <SearchBox value={q} onChange={setQ} placeholder="Filter by address or lender" />
        </span>
      </div>
      <Card
        title="Call list"
        subtitle="Ranked by alert weight (appraisal below debt counts double), then by whether the whole appraisal range is below, then by the shortfall. Every number opens to its working on the building page."
        actions={<ListExportButton list="Call list" columns={CALL_COLUMNS} rows={shown.slice(0, n)} sources={['pluto', 'acris', 'benchmarking', 'sec', 'sales']} />}
        bodyClassName="px-0 py-0"
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-[12.5px]">
            <thead className="bg-slate-50 text-left text-[10.5px] text-slate-500 uppercase">
              <tr>
                <th className={cx(th, 'pl-4')}>#</th>
                <th className={th}>Building</th>
                <th className={th}>Alerts</th>
                <th className={cx(th, 'text-right')}>Appraisal</th>
                <th className={cx(th, 'text-right')}>Debt</th>
                <th className={cx(th, 'text-right')}>LTV</th>
                <th className={cx(th, 'text-right')}>Basis</th>
                <th className={cx(th, 'text-right')}>Vacancy</th>
                <th className={th}>Owner · lender</th>
              </tr>
            </thead>
            <tbody className="tnum divide-y divide-slate-100">
              {shown.slice(0, n).map((r, i) => (
                <tr key={r.bbl} className="align-top">
                  <td className="py-2 pr-2 pl-4 text-slate-400">{i + 1}</td>
                  <td className="py-2 pr-2">
                    <button type="button" onClick={() => onOpen(r.bbl)} className="text-left font-semibold text-slate-900 hover:underline">
                      {r.building.address}
                    </button>
                    <div className="text-[11px] text-slate-500">
                      {ASSET_TEXT(r.building)} · {gsf(r.building.grossSf)}
                    </div>
                  </td>
                  <td className="py-2 pr-2">
                    <AlertBadges alerts={r.alerts} small />
                  </td>
                  <td className="py-2 pr-2 text-right">
                    {money(r.appraisal.value)}
                    <div className="text-[10.5px] text-slate-400">
                      {r.appraisal.low != null ? `${fmtMoneyShort(r.appraisal.low)}–${fmtMoneyShort(r.appraisal.high)}` : ''}
                    </div>
                  </td>
                  <td className="py-2 pr-2 text-right">
                    {money(r.debt?.amount)}
                    <div className="text-[10.5px] text-slate-400">{r.debt ? (r.debt.source === 'sec' ? 'SEC filings' : 'Recorded, as originated') : ''}</div>
                  </td>
                  <td className={cx('py-2 pr-2 text-right font-semibold', r.ltv != null && r.ltv > 1 && 'text-rose-800')}>{pct0(r.ltv)}</td>
                  <td className="py-2 pr-2 text-right">{money(r.basis?.amount)}</td>
                  <td className="py-2 pr-2 text-right">{r.vacancy ? `${Math.round(r.vacancy.pct)}%` : '—'}</td>
                  <td className="py-2 pr-4 text-[11.5px]">
                    {r.gid ? (
                      <button type="button" className="text-left font-semibold text-ink-700 hover:underline" onClick={() => onOwner(r.gid!)}>
                        {r.owner}
                      </button>
                    ) : (
                      <span className="text-slate-400">Not a company</span>
                    )}
                    {r.debt?.lenders.length ? <div className="text-slate-500">{partyText(r.debt.lenders, 1, isLenderName)}</div> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {shown.length > n && (
          <div className="border-t border-slate-100 px-4 py-2">
            <Button size="sm" variant="ghost" onClick={() => setN(n + 100)}>
              Show 100 more of {fmtInt(shown.length - n)}
            </Button>
          </div>
        )}
      </Card>
      <Note tone="info">
        Appraisals are screening values from public data with wide ranges (see Appraisal setup for how they test against real sales). Recorded mortgages are amounts as originated, not today&apos;s balance. An alert is a reason to look, not a finding.
      </Note>
    </div>
  );
}

// ---------------------------------------------------------------- Owners

function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10.5px] font-medium tracking-[0.04em] text-slate-500 uppercase">{label}</dt>
      <dd className="tnum mt-0.5 text-[14px] font-bold text-slate-900">{value}</dd>
      {sub && <dd className="text-[11px] text-slate-500">{sub}</dd>}
    </div>
  );
}

const covered = (t: { known: number }, of: number) => (t.known < of ? `${t.known} of ${of} buildings` : undefined);

function OwnerCardView({ s, an, onOpen, onClose }: { s: OwnerScorecard; an: Analytics; onOpen: (bbl: string) => void; onClose: () => void }) {
  const ws = useWorkspace();
  const items = useWorkspaceItems();
  const [linkQ, setLinkQ] = useState('');
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const owners = an.owners();
  const candidates = useMemo(() => {
    const q = linkQ.trim().toUpperCase();
    if (q.length < 3) return [];
    const mine = new Set(s.group.companies.map((c) => c.name));
    return [...owners.byCompany.keys()].filter((n) => !mine.has(n) && n.includes(q)).slice(0, 8);
  }, [linkQ, owners, s.group.companies]);
  const save = async (link: Omit<OwnerLink, 'id' | 'by' | 'at'>) => {
    const err = await items.saveLink({ ...link, id: `${link.kind}:${link.a}${link.b ? `|${link.b}` : ''}`.slice(0, 200), by: ws.user.name || ws.user.email, at: new Date().toISOString() });
    setMsg(err ?? (link.kind === 'merge' ? 'Linked. The scorecards are recalculated.' : 'Marked as separate. The scorecards are recalculated.'));
    if (!err) {
      setLinkQ('');
      setNote('');
    }
  };
  const g = s.group;
  const myLinks = items.links.filter((l) => g.companies.some((c) => c.name === l.a || c.name === l.b));
  return (
    <Card
      title={g.name}
      subtitle={`Owner scorecard · ${g.companies.length} compan${g.companies.length === 1 ? 'y' : 'ies'} · linked by ${g.basis.join(', ')}`}
      actions={
        <Button size="sm" variant="ghost" onClick={onClose}>
          Close
        </Button>
      }
    >
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
        <Stat label="Buildings" value={fmtInt(s.buildings)} sub={gsf(s.sf)} />
        <Stat label="Debt" value={s.debt.known ? fmtMoneyShort(s.debt.total) : NOT_IN_RECORD} sub={covered(s.debt, s.buildings)} />
        <Stat label="Debt per SF" value={s.debtPsf != null ? fmtMoney(Math.round(s.debtPsf)) : NOT_IN_RECORD} sub="Over buildings with debt" />
        <Stat label="Loan to value" value={pct0(s.ltv)} sub="Over buildings with both" />
        <Stat label="Appraisal" value={s.appraisal.known ? fmtMoneyShort(s.appraisal.total) : NOT_GRADED} sub={covered(s.appraisal, s.buildings)} />
        <Stat label="Equity value" value={s.equityValue.known ? fmtMoneyShort(s.equityValue.total) : NOT_GRADED} sub={covered(s.equityValue, s.buildings)} />
        <Stat label="Basis" value={s.basis.known ? fmtMoneyShort(s.basis.total) : NOT_IN_RECORD} sub={covered(s.basis, s.buildings)} />
        <Stat label="Equity invested" value={s.equityInvested.known ? fmtMoneyShort(s.equityInvested.total) : NOT_IN_RECORD} sub={covered(s.equityInvested, s.buildings)} />
        <Stat label="Reported NOI" value={s.noi.known ? fmtMoneyShort(s.noi.total) : NOT_IN_RECORD} sub={s.noi.known ? `${s.noi.known} building${s.noi.known === 1 ? '' : 's'}, SEC or firm setups` : undefined} />
        <Stat label="Vacancy" value={s.vacancy ? `${Math.round(s.vacancy.pct)}%` : NOT_IN_RECORD} sub={s.vacancy ? `Floor-area weighted, ${gsf(s.vacancy.sf)} reporting` : undefined} />
        <Stat label="Alerts" value={fmtInt(s.alerts.belowDebt + s.alerts.belowBasis + s.alerts.highVacancy)} sub={`${s.alerts.belowDebt} below debt · ${s.alerts.belowBasis} below basis · ${s.alerts.highVacancy} vacancy`} />
        <Stat label="Track record" value={`${s.track.filter((t) => t.role === 'bought').length} bought · ${s.track.filter((t) => t.role === 'sold').length} sold`} sub="Deeds of $10M+ since 2021 in the snapshot" />
      </dl>

      <h5 className="mt-4 mb-1 text-[12.5px] font-bold text-slate-900">Buildings</h5>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-[12px]">
          <thead className="text-left text-[10.5px] text-slate-500 uppercase">
            <tr>
              <th className={th}>Address</th>
              <th className={cx(th, 'text-right')}>Appraisal</th>
              <th className={cx(th, 'text-right')}>Debt</th>
              <th className={cx(th, 'text-right')}>LTV</th>
              <th className={cx(th, 'text-right')}>Basis</th>
              <th className={th}>Alerts</th>
            </tr>
          </thead>
          <tbody className="tnum divide-y divide-slate-100">
            {s.rows.map((r) => (
              <tr key={r.bbl}>
                <td className="py-1.5 pr-2">
                  <button type="button" onClick={() => onOpen(r.bbl)} className="text-left font-semibold hover:underline">
                    {r.building.address}
                  </button>
                  <span className="ml-1 text-[11px] text-slate-500">{gsf(r.building.grossSf)}</span>
                </td>
                <td className="py-1.5 pr-2 text-right">{money(r.appraisal.value)}</td>
                <td className="py-1.5 pr-2 text-right">{money(r.debt?.amount)}</td>
                <td className="py-1.5 pr-2 text-right">{pct0(r.ltv)}</td>
                <td className="py-1.5 pr-2 text-right">{money(r.basis?.amount)}</td>
                <td className="py-1.5">
                  <AlertBadges alerts={r.alerts} small />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {s.track.length > 0 && (
        <>
          <h5 className="mt-4 mb-1 text-[12.5px] font-bold text-slate-900">Track record</h5>
          <ul className="divide-y divide-slate-100 text-[12px]">
            {s.track.slice(0, 20).map((t) => (
              <li key={t.ref} className="tnum flex flex-wrap justify-between gap-x-3 py-1">
                <span>
                  <Badge tone={t.role === 'sold' ? 'info' : 'neutral'}>{t.role === 'sold' ? 'Sold' : 'Bought'}</Badge> {fmtDate(t.date)} · {t.bbls.map((b) => an.finance.byBbl.get(b)?.address ?? b).join(', ')}
                  <span className="text-slate-500"> · {t.role === 'sold' ? 'to' : 'from'} {partyText(t.counterparty, 1)}</span>
                </span>
                <span className="font-semibold">
                  {t.amount != null ? fmtMoneyShort(t.amount) : 'No price'}
                  {t.heldYears != null && <span className="ml-1 font-normal text-slate-500">held {t.heldYears} yrs{t.gain != null ? `, ${t.gain >= 0 ? '+' : ''}${fmtMoneyShort(t.gain)}` : ''}</span>}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      <h5 className="mt-4 mb-1 text-[12.5px] font-bold text-slate-900">Companies in this owner</h5>
      <ul className="space-y-1 text-[12px]">
        {g.companies.map((c) => (
          <li key={c.name} className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {c.display} <span className="text-slate-500">· {c.bbls.length} building{c.bbls.length === 1 ? '' : 's'}</span>
            </span>
            {g.companies.length > 1 && (
              <button type="button" className="text-[11.5px] font-semibold text-ink-700 hover:underline" onClick={() => void save({ kind: 'separate', a: c.name, b: null, note: 'Split out of a linked owner' })}>
                Not the same owner
              </button>
            )}
          </li>
        ))}
      </ul>
      <div className="mt-3 rounded-lg bg-slate-50 p-3 ring-1 ring-slate-200">
        <label className="text-[12px] font-semibold text-slate-800" htmlFor="link-owner">
          Link another company to this owner
        </label>
        <p className="text-[11.5px] text-slate-500">For a link the public record cannot show. Saved for the firm and written to the audit trail.</p>
        <div className="mt-1.5 flex flex-wrap gap-2">
          <input id="link-owner" value={linkQ} onChange={(e) => setLinkQ(e.target.value)} placeholder="Company name, 3 letters or more" className="h-8 min-w-[220px] flex-1 rounded-lg bg-white px-3 text-[12.5px] ring-1 ring-slate-300" />
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why (optional)" maxLength={200} className="h-8 min-w-[160px] flex-1 rounded-lg bg-white px-3 text-[12.5px] ring-1 ring-slate-300" aria-label="Why they are the same owner" />
        </div>
        {candidates.length > 0 && (
          <ul className="mt-1.5 flex flex-wrap gap-1">
            {candidates.map((n) => (
              <li key={n}>
                <button type="button" className="rounded-full bg-white px-2.5 py-1 text-[11.5px] font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-ink-50" onClick={() => void save({ kind: 'merge', a: g.companies[0].name, b: n, note })}>
                  + {n}
                </button>
              </li>
            ))}
          </ul>
        )}
        {msg && <p className="mt-1.5 text-[12px] text-slate-700">{msg}</p>}
        {myLinks.length > 0 && (
          <ul className="mt-2 space-y-0.5 text-[11.5px] text-slate-600">
            {myLinks.map((l) => (
              <li key={l.id} className="flex flex-wrap justify-between gap-2">
                <span>
                  {l.kind === 'merge' ? `Linked ${l.a} + ${l.b}` : `Marked ${l.a} as separate`} · {l.by} · {fmtDate(l.at)}
                  {l.note ? ` · ${l.note}` : ''}
                </span>
                <button type="button" className="font-semibold text-ink-700 hover:underline" onClick={() => void items.removeLink(l.id).then((e) => setMsg(e ?? 'Removed.'))}>
                  Undo
                </button>
              </li>
            ))}
          </ul>
        )}
        {items.local && <p className="mt-1.5 text-[11.5px] text-amber-800">Saved on this device only until the workspace_items table is added in Supabase.</p>}
      </div>
    </Card>
  );
}

const OWNER_COLUMNS: ListColumn<OwnerScorecard>[] = [
  { header: 'Owner', value: (s) => s.group.name, width: 36 },
  { header: 'Companies', value: (s) => s.group.companies.length, fmt: 'int' },
  { header: 'Buildings', value: (s) => s.buildings, fmt: 'int' },
  { header: 'Gross SF', value: (s) => s.sf, fmt: 'int' },
  { header: 'Debt', value: (s) => (s.debt.known ? s.debt.total : null), fmt: 'money' },
  { header: 'Debt per SF', value: (s) => s.debtPsf, fmt: 'psf' },
  { header: 'Loan to value', value: (s) => s.ltv, fmt: 'pct' },
  { header: 'Appraisal', value: (s) => (s.appraisal.known ? s.appraisal.total : null), fmt: 'money' },
  { header: 'Equity value', value: (s) => (s.equityValue.known ? s.equityValue.total : null), fmt: 'money' },
  { header: 'Basis', value: (s) => (s.basis.known ? s.basis.total : null), fmt: 'money' },
  { header: 'Equity invested', value: (s) => (s.equityInvested.known ? s.equityInvested.total : null), fmt: 'money' },
  { header: 'Reported NOI', value: (s) => (s.noi.known ? s.noi.total : null), fmt: 'money' },
  { header: 'Vacancy %', value: (s) => (s.vacancy ? s.vacancy.pct : null), fmt: 'int' },
  { header: 'Alerts', value: (s) => s.alerts.belowDebt + s.alerts.belowBasis + s.alerts.highVacancy, fmt: 'int' },
  { header: 'Linked by', value: (s) => s.group.basis.join(', '), width: 30 },
];

export function OwnersTab({ an, selected, onSelect, onOpen }: { an: Analytics; selected: string | null; onSelect: (id: string | null) => void; onOpen: (bbl: string) => void }) {
  const owners = useLater(() => an.owners(), [an]);
  const [q, setQ] = useState('');
  const [multi, setMulti] = useState(true);
  const list = useMemo(() => {
    if (!owners) return [];
    const ql = q.trim().toUpperCase();
    return owners.groups.filter((g) => (!multi || g.bbls.length > 1 || ql) && (!ql || g.companies.some((c) => c.name.includes(ql) || c.display.toUpperCase().includes(ql)))).slice(0, 50);
  }, [owners, q, multi]);
  const cards = useLater(() => list.map((g) => an.ownerCard(g.id)!).filter(Boolean), [an, list]);
  const sel = useMemo(() => (selected && owners?.byId.has(selected) ? an.ownerCard(selected) : null), [an, owners, selected]);
  if (!owners) return <Loading label="Grouping owners" />;
  const multiCount = owners.groups.filter((g) => g.bbls.length > 1).length;
  return (
    <div className="space-y-3">
      <Tiles
        items={[
          ['Owners (companies, grouped)', fmtInt(owners.groups.length)],
          ['Owning 2 or more buildings', fmtInt(multiCount)],
          ['Linked by shared mailing address', fmtInt(owners.groups.filter((g) => g.basis.includes('shared mailing address')).length)],
          ['Linked by a user', fmtInt(owners.groups.filter((g) => g.basis.includes('linked by a user')).length)],
        ]}
      />
      {!owners.addressData && (
        <Note tone="info">Mailing-address links start with the next records sync, which keeps an address fingerprint for company parties on deeds and mortgages. Until then owners are linked by recorded name and by users.</Note>
      )}
      {selected && sel && <OwnerCardView s={sel} an={an} onOpen={onOpen} onClose={() => onSelect(null)} />}
      {selected && !sel && <Note tone="warn">That owner is no longer a group (its links changed).</Note>}
      <Card
        title="Owners"
        subtitle="The current owner of each building is the buyer on its latest recorded deed, else the owner of record. Companies are grouped by name and shared mailing address; people are not listed."
        actions={
          <span className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1 text-[12px] text-slate-600">
              <input type="checkbox" checked={multi} onChange={(e) => setMulti(e.target.checked)} /> 2+ buildings
            </label>
            <SearchBox value={q} onChange={setQ} placeholder="Find an owner" />
            {cards && <ListExportButton list="Owners" columns={OWNER_COLUMNS} rows={cards} sources={['pluto', 'acris', 'benchmarking', 'sec', 'sales']} />}
          </span>
        }
        bodyClassName="px-0 py-0"
      >
        {!cards ? (
          <div className="p-4">
            <Skeleton className="h-60" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-[12.5px]">
              <thead className="bg-slate-50 text-left text-[10.5px] text-slate-500 uppercase">
                <tr>
                  <th className={cx(th, 'pl-4')}>Owner</th>
                  <th className={cx(th, 'text-right')}>Buildings</th>
                  <th className={cx(th, 'text-right')}>Gross SF</th>
                  <th className={cx(th, 'text-right')}>Debt</th>
                  <th className={cx(th, 'text-right')}>LTV</th>
                  <th className={cx(th, 'text-right')}>Equity value</th>
                  <th className={cx(th, 'text-right')}>Vacancy</th>
                  <th className={cx(th, 'pr-4')}>Alerts</th>
                </tr>
              </thead>
              <tbody className="tnum divide-y divide-slate-100">
                {cards.map((s) => (
                  <tr key={s.group.id} className={cx(selected === s.group.id && 'bg-ink-50/60')}>
                    <td className="py-2 pr-2 pl-4">
                      <button type="button" className="text-left font-semibold text-slate-900 hover:underline" onClick={() => onSelect(s.group.id)}>
                        {s.group.name}
                      </button>
                      <div className="text-[11px] text-slate-500">
                        {s.group.companies.length > 1 ? `${s.group.companies.length} companies · ` : ''}
                        {s.group.basis.slice(1).join(', ') || 'recorded name'}
                      </div>
                    </td>
                    <td className="py-2 pr-2 text-right">{fmtInt(s.buildings)}</td>
                    <td className="py-2 pr-2 text-right">{fmtInt(s.sf)}</td>
                    <td className="py-2 pr-2 text-right">{s.debt.known ? fmtMoneyShort(s.debt.total) : '—'}</td>
                    <td className="py-2 pr-2 text-right">{s.ltv != null ? fmtPct(s.ltv, 0) : '—'}</td>
                    <td className="py-2 pr-2 text-right">{s.equityValue.known ? fmtMoneyShort(s.equityValue.total) : '—'}</td>
                    <td className="py-2 pr-2 text-right">{s.vacancy ? `${Math.round(s.vacancy.pct)}%` : '—'}</td>
                    <td className="py-2 pr-4">{s.alerts.belowDebt + s.alerts.belowBasis + s.alerts.highVacancy || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {list.length === 50 && <p className="px-4 py-2 text-[11.5px] text-slate-500">The 50 largest by floor area are shown. Search to find others.</p>}
          </div>
        )}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------- Lenders

const LENDER_COLUMNS: ListColumn<LenderCard>[] = [
  { header: 'Lender', value: (c) => c.key, width: 36 },
  { header: 'Names as recorded', value: (c) => c.names.length, fmt: 'int' },
  { header: 'Buildings (latest recorded mortgage)', value: (c) => c.rows.length, fmt: 'int' },
  { header: 'Exposure, as originated', value: (c) => c.exposure, fmt: 'money' },
  { header: 'Loan to value', value: (c) => c.ltv, fmt: 'pct' },
  { header: 'Buildings with alerts', value: (c) => c.withAlerts, fmt: 'int' },
  { header: 'Share with alerts', value: (c) => (c.rows.length ? c.withAlerts / c.rows.length : null), fmt: 'pct' },
  { header: 'Appraisal below debt', value: (c) => c.alerts.belowDebt, fmt: 'int' },
  { header: 'All mortgages recorded', value: (c) => c.originated.total, fmt: 'money' },
];

export function LendersTab({ an, selected, onSelect, onOpen }: { an: Analytics; selected: string | null; onSelect: (key: string | null) => void; onOpen: (bbl: string) => void }) {
  const cards = useLater(() => an.lenders(), [an]);
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const ql = q.trim().toUpperCase();
    return (cards ?? []).filter((c) => !ql || c.key.includes(ql) || c.names.some((n) => n.toUpperCase().includes(ql)));
  }, [cards, q]);
  if (!cards) return <Loading label="Working out each lender's exposure" />;
  const selKey = selected ? lenderParent(selected) : null;
  const sel = selKey ? cards.find((c) => c.key === selKey) : null;
  const active = cards.filter((c) => c.rows.length > 0);
  return (
    <div className="space-y-3">
      <Tiles
        items={[
          ['Lenders with current exposure', fmtInt(active.length)],
          ['Exposure, as originated', fmtMoneyShort(active.reduce((s, c) => s + c.exposure, 0))],
          ['Buildings behind it', fmtInt(active.reduce((s, c) => s + c.rows.length, 0))],
          ['Of which with alerts', fmtInt(active.reduce((s, c) => s + c.withAlerts, 0))],
        ]}
      />
      {sel && (
        <Card
          title={sel.key}
          subtitle={`Bank scorecard · names as recorded: ${sel.names.slice(0, 4).join('; ')}${sel.names.length > 4 ? `; ${sel.names.length - 4} more` : ''}`}
          actions={
            <Button size="sm" variant="ghost" onClick={() => onSelect(null)}>
              Close
            </Button>
          }
        >
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
            <Stat label="Exposure" value={fmtMoneyShort(sel.exposure)} sub="Latest recorded mortgages, as originated" />
            <Stat label="Loan to value" value={pct0(sel.ltv)} sub="Exposure ÷ blended appraisal" />
            <Stat label="With alerts" value={`${sel.withAlerts} of ${sel.rows.length}`} sub={`${sel.alerts.belowDebt} below debt · ${sel.alerts.belowBasis} below basis · ${sel.alerts.highVacancy} vacancy`} />
            <Stat label="All mortgages recorded" value={fmtMoneyShort(sel.originated.total)} sub={`${fmtInt(sel.originated.known)} documents in the snapshot`} />
          </dl>
          <h5 className="mt-4 mb-1 text-[12.5px] font-bold text-slate-900">The buildings behind these numbers</h5>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-[12px]">
              <thead className="text-left text-[10.5px] text-slate-500 uppercase">
                <tr>
                  <th className={th}>Address</th>
                  <th className={cx(th, 'text-right')}>Mortgage</th>
                  <th className={th}>Recorded</th>
                  <th className={cx(th, 'text-right')}>Appraisal</th>
                  <th className={cx(th, 'text-right')}>LTV</th>
                  <th className={th}>Alerts</th>
                </tr>
              </thead>
              <tbody className="tnum divide-y divide-slate-100">
                {sel.rows.map((r) => (
                  <tr key={r.bbl}>
                    <td className="py-1.5 pr-2">
                      <button type="button" onClick={() => onOpen(r.bbl)} className="text-left font-semibold hover:underline">
                        {r.building.address}
                      </button>
                    </td>
                    <td className="py-1.5 pr-2 text-right">{fmtMoneyShort(r.debt!.amount)}</td>
                    <td className="py-1.5 pr-2">{fmtDate(r.debt!.asOf)}</td>
                    <td className="py-1.5 pr-2 text-right">{money(r.appraisal.value)}</td>
                    <td className="py-1.5 pr-2 text-right">{pct0(r.ltv)}</td>
                    <td className="py-1.5">
                      <AlertBadges alerts={r.alerts} small />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {selected && !sel && <Note tone="warn">No lender matches {selected}.</Note>}
      <Card
        title="Lenders"
        subtitle="Each building's latest recorded mortgage, rolled up to the lender's name without agency wording or legal suffixes. Exposure is as originated; securitized loans are under Debt."
        actions={
          <span className="flex items-center gap-2">
            <SearchBox value={q} onChange={setQ} placeholder="Find a lender" />
            <ListExportButton list="Lenders" columns={LENDER_COLUMNS} rows={list.slice(0, 200)} sources={['acris', 'sec', 'benchmarking', 'pluto', 'sales']} />
          </span>
        }
        bodyClassName="px-0 py-0"
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-[12.5px]">
            <thead className="bg-slate-50 text-left text-[10.5px] text-slate-500 uppercase">
              <tr>
                <th className={cx(th, 'pl-4')}>Lender</th>
                <th className={cx(th, 'text-right')}>Buildings</th>
                <th className={cx(th, 'text-right')}>Exposure</th>
                <th className={cx(th, 'text-right')}>LTV</th>
                <th className={cx(th, 'text-right')}>With alerts</th>
                <th className={cx(th, 'pr-4 text-right')}>All recorded</th>
              </tr>
            </thead>
            <tbody className="tnum divide-y divide-slate-100">
              {list.slice(0, 60).map((c) => (
                <tr key={c.key} className={cx(sel?.key === c.key && 'bg-ink-50/60')}>
                  <td className="py-2 pr-2 pl-4">
                    <button type="button" onClick={() => onSelect(c.key)} className="text-left font-semibold text-slate-900 hover:underline">
                      {c.key}
                    </button>
                    {c.names.length > 1 && <span className="ml-1 text-[11px] text-slate-500">{c.names.length} names</span>}
                  </td>
                  <td className="py-2 pr-2 text-right">{c.rows.length || '—'}</td>
                  <td className="py-2 pr-2 text-right">{c.exposure ? fmtMoneyShort(c.exposure) : '—'}</td>
                  <td className="py-2 pr-2 text-right">{c.ltv != null ? fmtPct(c.ltv, 0) : '—'}</td>
                  <td className={cx('py-2 pr-2 text-right', c.rows.length > 0 && c.withAlerts / c.rows.length >= 0.25 && 'font-semibold text-rose-800')}>{c.rows.length ? `${c.withAlerts} (${fmtPct(c.withAlerts / c.rows.length, 0)})` : '—'}</td>
                  <td className="py-2 pr-4 text-right">{fmtMoneyShort(c.originated.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------- Recent sellers

export function SellersTab({ data, an, onOpen, onOwner }: { data: RecordsData; an: Analytics; onOpen: (bbl: string) => void; onOwner: (id: string) => void }) {
  const r = useLater(() => recentSellers(data.documents, data.byBbl, an.owners(), an.today), [data, an]);
  if (!r) return <Loading label="Finding recent sellers" />;
  type Row = (typeof r.rows)[number];
  const cols: ListColumn<Row>[] = [
    { header: 'Seller', value: (x) => x.sellers.join('; '), width: 36 },
    { header: 'Address', value: (x) => x.addresses.join('; '), width: 32 },
    { header: 'Sale date', value: (x) => x.date },
    { header: 'Price', value: (x) => x.amount, fmt: 'money' },
    { header: 'Days since sale', value: (x) => x.daysSince, fmt: 'int' },
    { header: `Day ${EXCHANGE_IDENTIFY_DAYS} (identify by)`, value: (x) => x.identifyBy },
    { header: `Day ${EXCHANGE_CLOSE_DAYS} (close by)`, value: (x) => x.closeBy },
    { header: 'Buyer', value: (x) => x.buyers.join('; '), width: 30 },
    { header: 'Seller still owns (buildings)', value: (x) => x.seller?.buildings ?? 0, fmt: 'int' },
    { header: 'ACRIS document', value: (x) => x.ref },
  ];
  const open45 = r.rows.filter((x) => x.daysToIdentify >= 0).length;
  return (
    <div className="space-y-3">
      <Tiles
        items={[
          ['Company sellers, last 180 days', fmtInt(r.rows.length)],
          [`Inside day ${EXCHANGE_IDENTIFY_DAYS}`, fmtInt(open45)],
          ['Proceeds recorded', fmtMoneyShort(r.rows.reduce((s, x) => s + (x.amount ?? 0), 0))],
          ['Sellers who still own buildings', fmtInt(r.rows.filter((x) => x.seller).length)],
        ]}
      />
      <Note tone="info">
        The record shows a sale; it does not show whether the seller is doing a 1031 exchange. The dates are the ones that would apply if it were: {EXCHANGE_IDENTIFY_DAYS} days from the sale to name a replacement, {EXCHANGE_CLOSE_DAYS} days to close.
        {r.byPeople ? ` ${r.byPeople} sale${r.byPeople === 1 ? '' : 's'} by individuals are counted but not listed.` : ''}
      </Note>
      <Card title="Recent sellers" subtitle="Deeds of $10M or more in the last 180 days, newest first." actions={<ListExportButton list="Recent sellers" columns={cols} rows={r.rows} sources={['acris', 'pluto']} />} bodyClassName="px-0 py-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] text-[12.5px]">
            <thead className="bg-slate-50 text-left text-[10.5px] text-slate-500 uppercase">
              <tr>
                <th className={cx(th, 'pl-4')}>Seller</th>
                <th className={th}>Building sold</th>
                <th className={cx(th, 'text-right')}>Price</th>
                <th className={th}>Sold</th>
                <th className={th}>Day {EXCHANGE_IDENTIFY_DAYS}</th>
                <th className={th}>Day {EXCHANGE_CLOSE_DAYS}</th>
                <th className={cx(th, 'pr-4')}>Still owns</th>
              </tr>
            </thead>
            <tbody className="tnum divide-y divide-slate-100">
              {r.rows.map((x) => (
                <tr key={x.ref} className="align-top">
                  <td className="py-2 pr-2 pl-4 font-semibold text-slate-900">
                    {x.sellers.slice(0, 2).join('; ')}
                    <div className="text-[11px] font-normal text-slate-500">to {partyText(x.buyers.length ? x.buyers : ['(an individual)'], 1)}</div>
                  </td>
                  <td className="py-2 pr-2">
                    {x.bbls.map((b, i) => (
                      <button key={b} type="button" onClick={() => onOpen(b)} className="block text-left hover:underline">
                        {x.addresses[i]}
                      </button>
                    ))}
                  </td>
                  <td className="py-2 pr-2 text-right">{x.amount != null ? fmtMoneyShort(x.amount) : '—'}</td>
                  <td className="py-2 pr-2">
                    {fmtDate(x.date)}
                    <div className="text-[11px] text-slate-500">{x.daysSince} days ago</div>
                  </td>
                  <td className={cx('py-2 pr-2', x.daysToIdentify >= 0 && x.daysToIdentify <= 14 && 'font-semibold text-amber-800')}>
                    {fmtDate(x.identifyBy)}
                    <div className="text-[11px] text-slate-500">{x.daysToIdentify >= 0 ? `${x.daysToIdentify} days left` : 'passed'}</div>
                  </td>
                  <td className="py-2 pr-2">
                    {fmtDate(x.closeBy)}
                    <div className="text-[11px] text-slate-500">{x.daysToClose >= 0 ? `${x.daysToClose} days left` : 'passed'}</div>
                  </td>
                  <td className="py-2 pr-4">
                    {x.seller ? (
                      <button type="button" className="text-left font-semibold text-ink-700 hover:underline" onClick={() => onOwner(x.seller!.id)}>
                        {x.seller.buildings} building{x.seller.buildings === 1 ? '' : 's'}
                        <div className="text-[11px] font-normal text-slate-500">{gsf(x.seller.sf)}</div>
                      </button>
                    ) : (
                      <span className="text-slate-400">None found</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------- Appraisal setup

function NumField({ label, value, onChange, step = 1, suffix }: { label: string; value: number; onChange: (v: number) => void; step?: number; suffix?: string }) {
  return (
    <label className="block text-[12px] text-slate-700">
      {label}
      <span className="mt-0.5 flex items-center gap-1">
        <input type="number" step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="tnum h-8 w-full rounded-lg bg-white px-2 text-[12.5px] ring-1 ring-slate-300" />
        {suffix && <span className="shrink-0 text-slate-500">{suffix}</span>}
      </span>
    </label>
  );
}

const CLASS_LABEL = (c: RecordAssetClass) => ASSET_TEXT({ assetClass: c, subtype: null });

function SetupsLedger({ data }: { data: RecordsData }) {
  const items = useWorkspaceItems();
  const ws = useWorkspace();
  const [text, setText] = useState('');
  const [parsed, setParsed] = useState<SetupParse | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const index = useMemo(() => buildAddressIndex(data.buildings), [data.buildings]);
  return (
    <Card title="The firm's setups" subtitle="Income and expenses the firm has for buildings, by year. Private to the workspace. The latest year is used as the building's NOI and wins over SEC figures; every setup also tests the income formula.">
      {items.local && <Note tone="warn">Saved on this device only until the workspace_items table is added in Supabase (supabase/schema.sql).</Note>}
      <label className="mt-2 block text-[12px] font-semibold text-slate-800" htmlFor="setups-paste">
        Paste rows from a spreadsheet
      </label>
      <p className="text-[11.5px] text-slate-500">A header row with: address (or BBL), year, revenue, expenses, and optionally occupancy and note.</p>
      <textarea
        id="setups-paste"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setParsed(null);
          setMsg(null);
        }}
        rows={4}
        placeholder={'Address\tYear\tRevenue\tExpenses\tOccupancy\n100 Example Avenue\t2025\t12,000,000\t5,000,000\t92%'}
        className="mt-1 w-full rounded-lg bg-white p-2 font-mono text-[12px] ring-1 ring-slate-300"
      />
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" disabled={!text.trim()} onClick={() => setParsed(parseSetups(text, index, data.byBbl))}>
          Check rows
        </Button>
        {parsed && parsed.rows.length > 0 && (
          <Button
            size="sm"
            variant="primary"
            onClick={async () => {
              const err = await items.saveSetups(parsed.rows);
              setMsg(err ?? `Saved ${parsed.rows.length} setup${parsed.rows.length === 1 ? '' : 's'}. Appraisals are recalculated.`);
              if (!err) {
                setText('');
                setParsed(null);
              }
            }}
          >
            Save {parsed.rows.length} setup{parsed.rows.length === 1 ? '' : 's'}
          </Button>
        )}
        {msg && <span className="text-[12px] text-slate-700">{msg}</span>}
      </div>
      {parsed && (
        <div className="mt-2 text-[12px]">
          {parsed.rows.length > 0 && (
            <p className="text-slate-700">
              Ready: {parsed.rows.map((r) => `${r.address} ${r.year} (NOI ${fmtMoneyShort(r.revenue - r.expenses)})`).slice(0, 5).join('; ')}
              {parsed.rows.length > 5 ? '; …' : ''}
            </p>
          )}
          {parsed.errors.map((e) => (
            <p key={e.line} className="text-amber-800">
              {e.line ? `Line ${e.line}: ` : ''}
              {e.message}
            </p>
          ))}
        </div>
      )}
      {items.setups.length > 0 && (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[620px] text-[12px]">
            <thead className="text-left text-[10.5px] text-slate-500 uppercase">
              <tr>
                <th className={th}>Building</th>
                <th className={th}>Year</th>
                <th className={cx(th, 'text-right')}>Revenue</th>
                <th className={cx(th, 'text-right')}>Expenses</th>
                <th className={cx(th, 'text-right')}>NOI</th>
                <th className={cx(th, 'text-right')}>Occupancy</th>
                <th className={th}>Note</th>
                <th className={th} />
              </tr>
            </thead>
            <tbody className="tnum divide-y divide-slate-100">
              {items.setups.map((s) => (
                <tr key={s.id}>
                  <td className="py-1.5 pr-2">{s.address}</td>
                  <td className="py-1.5 pr-2">{s.year}</td>
                  <td className="py-1.5 pr-2 text-right">{fmtMoneyShort(s.revenue)}</td>
                  <td className="py-1.5 pr-2 text-right">{fmtMoneyShort(s.expenses)}</td>
                  <td className="py-1.5 pr-2 text-right font-semibold">{fmtMoneyShort(s.revenue - s.expenses)}</td>
                  <td className="py-1.5 pr-2 text-right">{s.occupancy != null ? `${Math.round(s.occupancy)}%` : '—'}</td>
                  <td className="py-1.5 pr-2 text-slate-500">{s.note}</td>
                  <td className="py-1.5 text-right">
                    {(items.local || ws.user.isAdmin) && (
                      <button type="button" className="text-[11.5px] font-semibold text-ink-700 hover:underline" onClick={() => void items.removeSetup(s.id).then((e) => e && setMsg(e))}>
                        Remove
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export function AppraisalSetupTab({ data, an }: { data: RecordsData; an: Analytics }) {
  const [a, setA] = useState<AppraisalAssumptions>(an.assumptions);
  useEffect(() => setA(an.assumptions), [an.assumptions]);
  const backtest = useLater(() => backtestAgainstSales(an.all(), addDays(an.today, -730)), [an]);
  const set = <K extends keyof AppraisalAssumptions>(k: K, v: AppraisalAssumptions[K]) => setA({ ...a, [k]: v });
  const setR = (k: keyof AppraisalAssumptions['replacement'], v: number) => setA({ ...a, replacement: { ...a.replacement, [k]: v } });
  const dirty = JSON.stringify(a) !== JSON.stringify(an.assumptions);
  const cap = an.appraisal.capIndex;
  const f = an.appraisal.formula;
  const capRows = [...cap.byClass.entries()].sort((x, y) => y[1].n - x[1].n);
  return (
    <div className="space-y-3">
      <Card
        title="Appraisal assumptions"
        subtitle="Saved for you and logged. Every building's appraisal, alert and scorecard is recalculated with them."
        actions={
          <span className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => setA(DEFAULT_APPRAISAL)}>
              Defaults
            </Button>
            <Button size="sm" variant="primary" disabled={!dirty} onClick={() => an.setAssumptions(normalizeAssumptions(a), JSON.stringify(a))}>
              Save
            </Button>
          </span>
        }
      >
        <div className="grid gap-4 lg:grid-cols-3">
          <fieldset className="space-y-2">
            <legend className="text-[12px] font-bold text-slate-900">Blend weights</legend>
            {(['comps', 'income', 'replacement'] as const).map((k) => (
              <NumField key={k} label={METHOD_LABEL[k]} value={Math.round(a.weights[k] * 100)} onChange={(v) => set('weights', { ...a.weights, [k]: Math.max(0, Math.min(100, v)) / 100 })} suffix="%" />
            ))}
            <p className="text-[11px] text-slate-500">Rescaled over the methods each building can be graded on.</p>
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="text-[12px] font-bold text-slate-900">Comparable sales and income</legend>
            <NumField label="Sales wanted" value={a.compsTarget} onChange={(v) => set('compsTarget', v)} />
            <NumField label="Window" value={a.compsYears} onChange={(v) => set('compsYears', v)} suffix="years" />
            <NumField label="Neighborhood" value={a.neighborhoodMiles} step={0.1} onChange={(v) => set('neighborhoodMiles', v)} suffix="miles" />
            <NumField label="Similar income profile within" value={Math.round(a.incomeBand * 100)} onChange={(v) => set('incomeBand', v / 100)} suffix="%" />
            <label className="block text-[12px] text-slate-700">
              Cap rate
              <select value={a.capView} onChange={(e) => set('capView', e.target.value as CapView)} className="mt-0.5 h-8 w-full rounded-lg bg-white px-2 text-[12.5px] ring-1 ring-slate-300">
                <option value="conservative">Conservative (75th percentile)</option>
                <option value="mid">Mid (median)</option>
                <option value="aggressive">Aggressive (25th percentile)</option>
              </select>
            </label>
          </fieldset>
          <fieldset className="grid grid-cols-2 content-start gap-2">
            <legend className="col-span-2 text-[12px] font-bold text-slate-900">Replacement cost</legend>
            <NumField label="Office, $/SF" value={a.replacement.officePsf} onChange={(v) => setR('officePsf', v)} />
            <NumField label="Retail, $/SF" value={a.replacement.retailPsf} onChange={(v) => setR('retailPsf', v)} />
            <NumField label="Residential, $/SF" value={a.replacement.residentialPsf} onChange={(v) => setR('residentialPsf', v)} />
            <NumField label="Other, $/SF" value={a.replacement.otherPsf} onChange={(v) => setR('otherPsf', v)} />
            <NumField label="Land, $/buildable SF" value={a.replacement.landPerBuildableSf} onChange={(v) => setR('landPerBuildableSf', v)} />
            <NumField label="Useful life" value={a.replacement.lifeYears} onChange={(v) => setR('lifeYears', v)} suffix="yrs" />
          </fieldset>
        </div>
      </Card>

      <div className="grid gap-3 xl:grid-cols-2">
        <Card title="Cap-rate index" subtitle={`NOI ÷ appraised value reported in SEC filings for Manhattan buildings${cap.from ? `, valuations ${fmtDate(cap.from)} to ${fmtDate(cap.to)}` : ''}. ${cap.excluded} pairs outside 2–15% left out.`}>
          <table className="w-full text-[12.5px]">
            <thead className="text-left text-[10.5px] text-slate-500 uppercase">
              <tr>
                <th className={th}>Type</th>
                <th className={cx(th, 'text-right')}>Buildings</th>
                <th className={cx(th, 'text-right')}>Aggressive</th>
                <th className={cx(th, 'text-right')}>Mid</th>
                <th className={cx(th, 'text-right')}>Conservative</th>
              </tr>
            </thead>
            <tbody className="tnum divide-y divide-slate-100">
              {capRows.map(([c, s]) => (
                <tr key={c}>
                  <td className="py-1.5">{CLASS_LABEL(c)}</td>
                  <td className="py-1.5 text-right">{s.n}</td>
                  <td className="py-1.5 text-right">{fmtPct(s.p25)}</td>
                  <td className="py-1.5 text-right font-semibold">{fmtPct(s.median)}</td>
                  <td className="py-1.5 text-right">{fmtPct(s.p75)}</td>
                </tr>
              ))}
              {cap.all && (
                <tr className="font-semibold">
                  <td className="py-1.5">All types</td>
                  <td className="py-1.5 text-right">{cap.all.n}</td>
                  <td className="py-1.5 text-right">{fmtPct(cap.all.p25)}</td>
                  <td className="py-1.5 text-right">{fmtPct(cap.all.median)}</td>
                  <td className="py-1.5 text-right">{fmtPct(cap.all.p75)}</td>
                </tr>
              )}
            </tbody>
          </table>
          <p className="mt-1.5 text-[11.5px] text-slate-500">Types with fewer than 5 buildings use the all-types figures. Most valuations date from when the loan was made, not today.</p>
        </Card>

        <Card title="Income from the assessed value" subtitle="For buildings without a reported NOI: assessed value × the median NOI ÷ assessed value of buildings of the same type. Tested by predicting each building's NOI from all the others.">
          <table className="w-full text-[12.5px]">
            <thead className="text-left text-[10.5px] text-slate-500 uppercase">
              <tr>
                <th className={th}>Tested on</th>
                <th className={cx(th, 'text-right')}>Buildings</th>
                <th className={cx(th, 'text-right')}>Median error</th>
                <th className={cx(th, 'text-right')}>Within 20%</th>
              </tr>
            </thead>
            <tbody className="tnum divide-y divide-slate-100">
              {[f.overall, ...f.bySource, ...f.byVacancy].map((r, i) => (
                <tr key={`${r.label}-${i}`} className={cx(i === 0 && 'font-semibold')}>
                  <td className="py-1.5">{r.label}</td>
                  <td className="py-1.5 text-right">{r.n}</td>
                  <td className="py-1.5 text-right">{r.medianError != null ? fmtPct(r.medianError, 0) : '—'}</td>
                  <td className="py-1.5 text-right">{r.within20 != null ? fmtPct(r.within20, 0) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1.5 text-[11.5px] text-slate-500">
            Ratios: {[...f.byClass.entries()].map(([c, v]) => `${CLASS_LABEL(c)} ${v.ratio.toFixed(3)} (${v.n})`).join(' · ') || 'not enough data'}. An estimated NOI&apos;s range is widened by the median error. The firm&apos;s setups are added to the test as they are saved.
          </p>
        </Card>
      </div>

      <Card title="Tested against real sales" subtitle="Each method's value today ÷ the price of every building that sold in the last two years (one building per deed). A building's own sale is never one of its comps.">
        {!backtest ? (
          <Skeleton className="h-24" />
        ) : (
          <table className="w-full text-[12.5px]">
            <thead className="text-left text-[10.5px] text-slate-500 uppercase">
              <tr>
                <th className={th}>Method</th>
                <th className={cx(th, 'text-right')}>Sales</th>
                <th className={cx(th, 'text-right')}>Median value ÷ price</th>
                <th className={cx(th, 'text-right')}>Middle half</th>
                <th className={cx(th, 'text-right')}>Within 25% of price</th>
              </tr>
            </thead>
            <tbody className="tnum divide-y divide-slate-100">
              {backtest.map((r) => (
                <tr key={r.method} className={cx(r.method === 'blend' && 'font-semibold')}>
                  <td className="py-1.5">{r.method === 'blend' ? 'Blended value' : METHOD_LABEL[r.method]}</td>
                  <td className="py-1.5 text-right">{r.n}</td>
                  <td className="py-1.5 text-right">{r.median != null ? `${r.median.toFixed(2)}×` : '—'}</td>
                  <td className="py-1.5 text-right">{r.p25 != null ? `${r.p25.toFixed(2)}× – ${r.p75!.toFixed(2)}×` : '—'}</td>
                  <td className="py-1.5 text-right">{r.within25 != null ? fmtPct(r.within25, 0) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <SetupsLedger data={data} />
    </div>
  );
}
