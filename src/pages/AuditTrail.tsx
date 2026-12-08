import { useMemo, useState } from 'react';
import { useWorkspace } from '../state/Workspace';
import { auditCsv, type AuditCategory } from '../../shared/audit';
import { Badge, Button, Card, PageHeader, cx } from '../components/ui';

const CATS: { key: AuditCategory | 'all'; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'deal', label: 'Underwriting' },
  { key: 'memo', label: 'Memos' },
  { key: 'approval', label: 'Approvals' },
  { key: 'pipeline', label: 'Pipeline' },
  { key: 'market', label: 'Market' },
  { key: 'export', label: 'Exports' },
  { key: 'workspace', label: 'Sign-ins' },
];

const TONE: Partial<Record<AuditCategory, 'info' | 'ok' | 'warn' | 'neutral' | 'brand'>> = {
  approval: 'ok',
  export: 'warn',
  pipeline: 'info',
  memo: 'brand',
  market: 'info',
};

function when(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export function AuditTrail() {
  const ws = useWorkspace();
  const [cat, setCat] = useState<AuditCategory | 'all'>('all');
  const [q, setQ] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return ws.audit.filter(
      (e) => (cat === 'all' || e.category === cat) && (!needle || `${e.userName} ${e.action} ${e.target} ${e.detail}`.toLowerCase().includes(needle)),
    );
  }, [ws.audit, cat, q]);

  const download = () => {
    const blob = new Blob([auditCsv(list)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SubNest audit trail ${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
    ws.log('export', 'Exported audit trail', 'Audit trail', `${list.length} entries as CSV`);
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        eyebrow="Governance"
        title="Audit trail"
        description="Every extraction, edit, memo draft, approval, stage change and export, with who did it and when. Repeated edits of the same thing within 20 seconds are folded into one line."
        actions={
          <>
            <Button size="sm" onClick={download} disabled={list.length === 0}>
              Export CSV
            </Button>
            {confirmReset ? (
              <span className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    ws.reset();
                    setConfirmReset(false);
                  }}
                >
                  Reset demo data
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmReset(false)}>
                  Cancel
                </Button>
              </span>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => setConfirmReset(true)}>
                Reset workspace…
              </Button>
            )}
          </>
        }
      />
      <Card bodyClassName="p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
          <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Filter by category">
            {CATS.map((c) => (
              <button
                key={c.key}
                type="button"
                role="radio"
                aria-checked={cat === c.key}
                onClick={() => setCat(c.key)}
                className={cx('rounded-full px-3 py-1 text-[12.5px] font-semibold', cat === c.key ? 'bg-ink-800 text-white' : 'text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50')}
              >
                {c.label}
              </button>
            ))}
          </div>
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search people, deals, details"
            aria-label="Search the audit trail"
            className="h-8 w-full rounded-lg border border-slate-300 bg-white px-3 text-[13px] outline-none focus:border-ink-500 focus:ring-2 focus:ring-ink-100 sm:w-64"
          />
        </div>
        {list.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <p className="text-[14px] font-semibold text-slate-800">{ws.audit.length === 0 ? 'Nothing recorded yet' : 'No entries match'}</p>
            <p className="mt-1 text-[13px] text-slate-500">
              {ws.audit.length === 0 ? 'Underwrite the sample memo in Deal Desk, then come back: each step shows up here.' : 'Try another filter or search.'}
            </p>
          </div>
        ) : (
          <ol className="divide-y divide-slate-100">
            {list.map((e) => (
              <li key={e.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 px-4 py-3 sm:grid-cols-[132px_auto_minmax(0,1fr)] sm:px-5">
                <time dateTime={e.at} className="col-span-2 text-[12px] text-slate-500 tnum sm:col-span-1 sm:pt-0.5">
                  {when(e.at)}
                </time>
                <span
                  title={`${e.userName} · ${e.role}`}
                  className="mt-0.5 flex h-7 w-7 items-center justify-center rounded-full bg-ink-100 text-[10.5px] font-bold text-ink-800"
                >
                  {e.userName
                    .split(' ')
                    .map((p) => p[0])
                    .join('')}
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px]">
                    <span className="font-semibold text-slate-900">{e.userName}</span>
                    <span className="text-slate-600">{e.action.charAt(0).toLowerCase() + e.action.slice(1)}</span>
                    <span className="font-semibold text-slate-900">{e.target}</span>
                    <Badge tone={TONE[e.category] ?? 'neutral'}>{CATS.find((c) => c.key === e.category)?.label ?? e.category}</Badge>
                    {e.count && e.count > 1 && <span className="text-[12px] text-slate-500">×{e.count}</span>}
                  </div>
                  <p className="mt-0.5 text-[12.5px] break-words text-slate-500">{e.detail}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </Card>
      <p className="text-[12px] text-slate-500">
        In this demo the trail is kept in your browser. A production deployment would write it to an append-only store on the server.
      </p>
    </div>
  );
}
