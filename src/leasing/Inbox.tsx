import { useLeasing, type InquiryView } from '../state/LeasingState';
import { Badge, Card, Spinner, cx, type Tone } from '../components/ui';
import type { Stage } from '../../shared/leasing';

export const STAGE_TONE: Record<Stage, Tone> = {
  New: 'neutral',
  Hot: 'ok',
  Warm: 'warn',
  Cold: 'neutral',
  Spam: 'bad',
  Replied: 'info',
};

export function StageBadge({ stage }: { stage: Stage }) {
  return <Badge tone={STAGE_TONE[stage]}>{stage}</Badge>;
}

function senderName(from: string): string {
  const m = /^(.*?)\s*<.*>$/.exec(from);
  return (m ? m[1] : from).trim();
}

function timeLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export function Inbox({ onOpen }: { onOpen: (id: string) => void }) {
  const l = useLeasing();
  return (
    <Card title="Inbox" subtitle="Inquiries you have pasted in" bodyClassName="p-0 sm:p-0">
      {l.views.length === 0 && <p className="px-4 py-3 text-[12.5px] text-slate-500">No inquiries yet. Paste a tenant or broker email below to add one.</p>}
      <ul className="divide-y divide-slate-100" role="listbox" aria-label="Inquiries">
        {l.views.map((v: InquiryView) => {
          const selected = v.inquiry.id === l.selectedId;
          return (
            <li key={v.inquiry.id} role="option" aria-selected={selected}>
              <button
                type="button"
                onClick={() => onOpen(v.inquiry.id)}
                className={cx(
                  'block w-full px-4 py-3 text-left transition-colors sm:px-5',
                  selected ? 'bg-ink-50 shadow-[inset_3px_0_0_var(--color-ink-700)]' : 'hover:bg-slate-50',
                  v.archived && 'opacity-60',
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[12px] text-slate-500">
                    {v.inquiry.channel} · {timeLabel(v.inquiry.receivedAt)}
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {v.status === 'working' && <Spinner className="text-slate-400" />}
                    {v.score && v.stage !== 'Spam' && (
                      <span className="text-[12px] font-semibold text-slate-700 tabular-nums">{v.score.score}</span>
                    )}
                    <StageBadge stage={v.stage} />
                  </span>
                </div>
                <div className="mt-0.5 truncate text-[14px] font-medium text-slate-900">{senderName(v.inquiry.from)}</div>
                <div className="truncate text-[13px] text-slate-600">{v.inquiry.subject}</div>
                {v.analysis && v.analysis.extraction.language.code !== 'en' && (
                  <span className="mt-1 inline-block text-[11px] font-medium text-blue-800">{v.analysis.extraction.language.name}</span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
