import { useState } from 'react';
import { useDeal } from '../state/DealState';
import { Badge, Button, Card, Note, ResultNote, StatusIcon } from '../components/ui';
import { MiniMarkdown } from '../components/MiniMarkdown';
import { ApprovalBar } from './ApprovalBar';

export function MemoPanel() {
  const d = useDeal();
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  if (!d.extraction) return null;
  const working = d.memoStatus === 'working';

  const copy = async () => {
    if (!d.memo) return;
    try {
      await navigator.clipboard.writeText(d.memo.text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = d.memo.text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <Card
      title="Investment memo"
      subtitle="The AI writes a one-page draft from the computed metrics and flags only. It never sees the raw document."
      actions={
        <>
          {d.memo && (
            <>
              <Button size="sm" variant="ghost" onClick={() => setEditing((e) => !e)}>
                {editing ? 'Done' : 'Edit'}
              </Button>
              <Button size="sm" variant="secondary" onClick={() => void copy()}>
                {copied ? 'Copied' : 'Copy'}
              </Button>
            </>
          )}
          <Button size="sm" variant="primary" loading={working} onClick={() => void d.draftMemo()}>
            {d.memo ? 'Redraft' : 'Draft investment memo'}
          </Button>
        </>
      }
    >
      {!d.memo && !working && !d.memoError && (
        <p className="text-[13px] text-slate-500">
          Draft a memo after reviewing the flagged items. Edits you make above are included.
        </p>
      )}
      {working && (
        <p className="text-[13px] text-slate-600" role="status">
          Drafting from the computed metrics and flags…
        </p>
      )}
      {d.memoError && <Note tone="bad">{d.memoError}</Note>}
      {d.memo && !working && (
        <>
          <ApprovalBar />
          <div className="mb-3 flex flex-wrap items-center gap-2">
            {d.memo.grounding.ungrounded.length === 0 ? (
              <Badge tone="ok" title="Every number in the draft was found in the metrics passed to the AI.">
                <StatusIcon tone="ok" /> All {d.memo.grounding.checked} numbers trace to computed metrics
              </Badge>
            ) : (
              <Badge tone="warn" title="These numbers were not in the input. Check them before using the memo.">
                <StatusIcon tone="warn" /> {d.memo.grounding.ungrounded.length} number(s) not in the input:{' '}
                {d.memo.grounding.ungrounded.slice(0, 4).join(', ')}
              </Badge>
            )}
            <ResultNote meta={d.memo.meta} />
            {d.memoStale && <Badge tone="info">Inputs changed since this draft · Redraft to update</Badge>}
          </div>
          {editing ? (
            <textarea
              aria-label="Memo text"
              value={d.memo.text}
              onChange={(e) => d.setMemoText(e.target.value)}
              rows={22}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-[12px] leading-relaxed outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
          ) : (
            <div className="rounded-lg border border-slate-200 bg-slate-50/50 px-4 py-3">
              <MiniMarkdown text={d.memo.text} />
            </div>
          )}
          <p className="mt-2 text-[12px] text-slate-500">Draft for an analyst to review. Not investment advice.</p>
        </>
      )}
    </Card>
  );
}
