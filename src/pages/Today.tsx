import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Changes, ChangeItem } from '../../shared/records/types';
import { fmtDate } from '../../shared/format';
import { Badge, Card, PageHeader } from '../components/ui';
import { Skeleton } from '../market/bits';
import { useWorkspace } from '../state/Workspace';
import { useRecords } from '../records/RecordsState';
import { useRecordsData, type RecordsData } from '../records/useRecordsData';
import { usePref, useWatchlist } from '../records/prefs';
import { useTargets } from '../records/TargetsTab';
import { TOP_N } from '../../shared/targetSignals';
import { usePortfolioOptional } from '../state/Portfolio';
import { useLeasing } from '../state/LeasingState';
import { fmtMoneyShort } from '../../shared/format';
import { useAnalytics } from '../records/useAnalytics';
import { useLater } from '../records/AnalyticsTabs';
import { recentSellers } from '../../shared/recentSellers';

export interface TodayExtraCard {
  key: string;
  title: string;
  count: number | null;
  items: ReactNode[];
  empty: string;
  link?: { label: string; onClick: () => void };
}

const KIND_TEXT: Record<ChangeItem['kind'], string> = { document: 'Recorded document', loan: 'Loan report', lien: 'Lien notice', filing: 'Job filing', facade: 'Facade filing' };

/** The default workspace page: what changed and what is waiting, each card with a count, the top three and a link. */
export function Today({ go, extra = [] }: { go: (tab: string, query?: string) => void; extra?: TodayExtraCard[] }) {
  const ws = useWorkspace();
  const rec = useRecords();
  const { data } = useRecordsData();
  const [changes, setChanges] = useState<Changes | null | undefined>(undefined);
  useEffect(() => {
    if (rec.status === 'ready') void rec.changes().then(setChanges);
  }, [rec]);
  const waiting = ws.deals.filter((d) => ws.approvals[d.id]?.status === 'submitted');

  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        eyebrow="Today"
        title={`Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 18 ? 'afternoon' : 'evening'}, ${ws.user.name.split(' ')[0]}`}
        description={rec.manifest ? `Public records checked ${fmtDate(rec.manifest.generatedAt)}${changes?.since ? `; changes since ${fmtDate(changes.since)}` : ''}.` : 'Loading the public records…'}
      />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {data ? <RecordCards data={data} changes={changes} go={go} /> : [0, 1].map((i) => <Skeleton key={i} className="h-48" />)}
        {data && <AnalyticsCards data={data} go={go} />}
        <TodayCard
          title="Waiting for an IC decision"
          count={waiting.length}
          items={waiting.slice(0, 3).map((d) => (
            <span key={d.id}>
              <b>{d.name}</b> · submitted {fmtDate(ws.approvals[d.id]?.submittedAt?.slice(0, 10) ?? null)}{ws.approvals[d.id]?.submittedBy ? ` by ${ws.approvals[d.id]?.submittedBy}` : ''}
            </span>
          ))}
          empty="No deal is waiting for a decision."
          link={{ label: 'Open the pipeline', onClick: () => go('pipeline') }}
        />
        <PortfolioCards go={go} />
        <InquiryCard go={go} />
        {extra.map(({ key, ...c }) => (
          <TodayCard key={key} {...c} />
        ))}
      </div>
    </div>
  );
}

/** The call list and recent sellers, worked out after the page paints. */
function AnalyticsCards({ data, go }: { data: RecordsData; go: (tab: string, query?: string) => void }) {
  const an = useAnalytics(data);
  const calls = useLater(() => an.callList(), [an]);
  const sellers = useLater(() => recentSellers(data.documents, data.byBbl, an.owners(), an.today), [data, an]);
  const open45 = sellers?.rows.filter((r) => r.daysToIdentify >= 0) ?? [];
  return (
    <>
      <TodayCard
        title="Call list"
        count={calls ? calls.length : null}
        items={(calls ?? []).slice(0, 3).map((f) => (
          <button key={f.bbl} type="button" className="text-left hover:underline" onClick={() => go('market', `tab=alerts&bbl=${f.bbl}`)}>
            <b>{f.building.address}</b> · {f.alerts.map((a) => a.label.toLowerCase()).join(', ')}
            {f.debt && f.appraisal.value != null ? ` · ${fmtMoneyShort(f.appraisal.value)} vs ${fmtMoneyShort(f.debt.amount)} debt` : ''}
          </button>
        ))}
        empty={calls ? 'No building has an alert.' : 'Working out appraisals…'}
        link={{ label: 'Open the call list', onClick: () => go('market', 'tab=alerts') }}
      />
      <TodayCard
        title="Sellers inside day 45"
        count={sellers ? open45.length : null}
        items={open45.slice(0, 3).map((r) => (
          <button key={r.ref} type="button" className="text-left hover:underline" onClick={() => go('market', 'tab=sellers')}>
            <b>{r.sellers[0]}</b> sold {r.addresses[0]}
            {r.amount ? ` for ${fmtMoneyShort(r.amount)}` : ''} · day 45 is {fmtDate(r.identifyBy)}
          </button>
        ))}
        empty={sellers ? 'No company sale of $10M+ in the last 45 days.' : 'Loading…'}
        link={{ label: 'Open recent sellers', onClick: () => go('market', 'tab=sellers') }}
      />
    </>
  );
}

function RecordCards({ data, changes, go }: { data: RecordsData; changes: Changes | null | undefined; go: (tab: string, query?: string) => void }) {
  const { watched } = useWatchlist();
  const { result } = useTargets(data);
  const top = useMemo(() => result.ranked.slice(0, TOP_N), [result]);
  const [seenTop, setSeenTop] = usePref<string[]>('today-top', [], (r, f) => (Array.isArray(r) ? (r as string[]) : f));
  const [firstSeen] = useState(seenTop);
  const fresh = firstSeen.length ? top.filter((t) => !firstSeen.includes(t.bbl)) : [];
  useEffect(() => {
    const now = top.map((t) => t.bbl);
    if (now.length && now.join() !== seenTop.join()) setSeenTop(now);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [top]);

  const inBox = useMemo(() => new Set(result.ranked.map((r) => r.bbl)), [result]);
  const items = (changes?.items ?? []).filter((c) => c.kind !== 'document' || (c.bbl && (watched.has(c.bbl) || inBox.has(c.bbl))));
  const label = (c: ChangeItem) => {
    const b = c.bbl ? data.byBbl.get(c.bbl) : null;
    return (
      <button key={`${c.kind}-${c.ref ?? c.label}`} type="button" className="text-left hover:underline" onClick={() => c.bbl && go('market', `bbl=${c.bbl}`)}>
        <Badge tone="neutral">{KIND_TEXT[c.kind]}</Badge> <b>{b?.address ?? c.label}</b>
        {b ? ` · ${c.label}` : ''}
        {c.date ? ` · ${fmtDate(c.date)}` : ''}
        {c.bbl && watched.has(c.bbl) ? ' · watched' : ''}
      </button>
    );
  };
  return (
    <>
      <TodayCard
        title="New in the public record"
        count={changes === undefined ? null : items.length}
        items={items.slice(0, 3).map(label)}
        empty={
          changes === undefined
            ? 'Loading…'
            : !changes || !changes.since
              ? 'This is the first sync, so there is nothing to compare yet. Changes appear after the next hourly check.'
              : 'Nothing new on watched buildings or buildings in your buy box since the last sync.'
        }
        link={{ label: 'Open the Data page', onClick: () => go('data') }}
      />
      <TodayCard
        title={`New in the top ${TOP_N} targets`}
        count={firstSeen.length ? fresh.length : null}
        items={fresh.slice(0, 3).map((t) => (
          <button key={t.bbl} type="button" className="text-left hover:underline" onClick={() => go('market', `tab=targets&bbl=${t.bbl}`)}>
            <b>{t.address}</b> · {t.score} points
          </button>
        ))}
        empty={firstSeen.length ? 'The top targets are the same as on your last visit.' : `Your first visit: ${top.length} targets ranked. New entries show here from now on.`}
        link={{ label: 'Open Targets', onClick: () => go('market', 'tab=targets') }}
      />
    </>
  );
}

export function TodayCard({ title, count, items, empty, link }: Omit<TodayExtraCard, 'key'>) {
  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          {title}
          {count != null && <span className="rounded-full bg-ink-50 px-2 py-0.5 text-[12px] font-bold text-ink-800 tnum">{count}</span>}
        </span>
      }
    >
      {items.length ? <ul className="space-y-1.5 text-[12.5px] text-slate-700">{items.map((it, i) => <li key={i}>{it}</li>)}</ul> : <p className="text-[12.5px] text-slate-500">{empty}</p>}
      {link && (
        <button type="button" onClick={link.onClick} className="mt-3 text-[12.5px] font-semibold text-ink-700 hover:underline">
          {link.label} →
        </button>
      )}
    </Card>
  );
}

function PortfolioCards({ go }: { go: (tab: string, query?: string) => void }) {
  const p = usePortfolioOptional();
  if (!p || p.missingTable) return null;
  const today = new Date().toISOString().slice(0, 10);
  const plus = (months: number) => {
    const d = new Date();
    d.setMonth(d.getMonth() + months);
    return d.toISOString().slice(0, 10);
  };
  const y1 = plus(12);
  const y2 = plus(24);
  const leases = p.assets
    .flatMap((a) => a.rentRoll.filter((r) => !r.vacant && r.leaseEnd && r.leaseEnd >= today && r.leaseEnd <= y1).map((r) => ({ a, r })))
    .sort((x, y) => (x.r.leaseEnd ?? '').localeCompare(y.r.leaseEnd ?? ''));
  const loans = p.assets
    .flatMap((a) => a.loans.filter((l) => l.maturity && l.maturity <= y2).map((l) => ({ a, l })))
    .sort((x, y) => (x.l.maturity ?? '').localeCompare(y.l.maturity ?? ''));
  const none = p.assets.length === 0;
  return (
    <>
      <TodayCard
        title="Leases ending within 12 months"
        count={none ? null : leases.length}
        items={leases.slice(0, 3).map(({ a, r }) => (
          <span key={`${a.id}-${r.id}`}>
            <b>{r.tenant}</b> · {a.name} · {r.sf ? `${r.sf.toLocaleString('en-US')} SF` : 'SF not entered'} · {fmtDate(r.leaseEnd)}
          </span>
        ))}
        empty={none ? 'Your portfolio is empty. Add a building from the public record, then paste its rent roll.' : 'No lease in the entered rent rolls ends within 12 months.'}
        link={{ label: 'Open the portfolio', onClick: () => go('portfolio') }}
      />
      <TodayCard
        title="Debt maturing within 24 months"
        count={none ? null : loans.length}
        items={loans.slice(0, 3).map(({ a, l }) => (
          <span key={`${a.id}-${l.id}`}>
            <b>{a.name}</b> · {l.lender || 'Lender not entered'} · {fmtMoneyShort(l.balance)} · {fmtDate(l.maturity)}
          </span>
        ))}
        empty={none ? 'No assets yet, so no debt to track.' : 'No entered loan matures within 24 months.'}
        link={{ label: 'Open the portfolio', onClick: () => go('portfolio') }}
      />
    </>
  );
}

function InquiryCard({ go }: { go: (tab: string, query?: string) => void }) {
  const l = useLeasing();
  const waiting = l.views.filter((v) => !v.sentAt && !v.archived && v.stage !== 'Spam');
  return (
    <TodayCard
      title="Inquiries waiting"
      count={waiting.length}
      items={waiting.slice(0, 3).map((v) => (
        <span key={v.inquiry.id}>
          <b>{v.inquiry.subject}</b> · {v.stage}
        </span>
      ))}
      empty="No inquiry is waiting for a reply."
      link={{ label: 'Open Leasing', onClick: () => go('leasing') }}
    />
  );
}
