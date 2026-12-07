import { useState } from 'react';
import { useDeal } from '../state/DealState';
import { fingerprint, useWorkspace, type Approval } from '../state/Workspace';
import { slug } from '../../shared/pipeline';
import { strField } from '../../shared/deal';
import { Badge, Button, StatusIcon, cx } from '../components/ui';

function when(iso?: string) {
  return iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
}

/**
 * Investment committee sign-off on the memo. Analysts submit; principals approve or send it
 * back with a comment. A decision applies to the exact memo text: editing or redrafting the
 * memo after a decision puts it back to draft.
 */
export function ApprovalBar() {
  const d = useDeal();
  const ws = useWorkspace();
  const [comment, setComment] = useState('');
  const [mode, setMode] = useState<null | 'changes'>(null);
  if (!d.extraction || !d.memo) return null;
  const name = strField(d.extraction.fields.propertyName) ?? 'Untitled deal';
  const dealId = `deal-${slug(name) || 'untitled'}`;
  const key = fingerprint(d.memo.text);
  const stored = ws.approvals[dealId];
  const changed = !!stored && stored.memoKey !== key && stored.status !== 'draft';
  const a: Approval = stored && !changed ? stored : { status: 'draft', memoKey: key };
  const isPrincipal = ws.user.role === 'Principal';
  const ungrounded = d.memo.grounding.ungrounded.length;
  const now = () => new Date().toISOString();

  const submit = () => {
    ws.setApproval(dealId, { status: 'submitted', memoKey: key, submittedBy: ws.user.name, submittedAt: now() });
    ws.log('approval', 'Submitted memo to IC', name, ungrounded ? `${ungrounded} number(s) not traced to inputs` : 'All numbers traced to computed metrics');
  };
  const decide = (status: 'approved' | 'changes') => {
    ws.setApproval(dealId, { ...a, status, memoKey: key, reviewedBy: ws.user.name, reviewedAt: now(), comment: comment.trim() || undefined });
    ws.log('approval', status === 'approved' ? 'Approved memo' : 'Requested changes', name, comment.trim() || (status === 'approved' ? 'Approved without comment' : 'No comment'));
    setComment('');
    setMode(null);
  };

  const tone = a.status === 'approved' ? 'border-emerald-200 bg-emerald-50/70' : a.status === 'changes' ? 'border-amber-200 bg-amber-50/70' : a.status === 'submitted' ? 'border-ink-200 bg-ink-50/70' : 'border-slate-200 bg-slate-50/70';

  return (
    <div className={cx('mb-4 rounded-lg border px-3.5 py-3', tone)} aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 text-[13px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold tracking-[0.12em] text-slate-500 uppercase">IC approval</span>
            {a.status === 'draft' && <Badge>Draft</Badge>}
            {a.status === 'submitted' && <Badge tone="info">Awaiting review</Badge>}
            {a.status === 'approved' && (
              <Badge tone="ok">
                <StatusIcon tone="ok" /> Approved
              </Badge>
            )}
            {a.status === 'changes' && (
              <Badge tone="warn">
                <StatusIcon tone="warn" /> Changes requested
              </Badge>
            )}
          </div>
          <p className="mt-1 text-slate-600">
            {a.status === 'draft' && (changed ? 'The memo changed after the last decision, so it is back to draft.' : 'Not yet submitted to the investment committee.')}
            {a.status === 'submitted' && `Submitted by ${a.submittedBy} · ${when(a.submittedAt)}`}
            {(a.status === 'approved' || a.status === 'changes') && `${a.reviewedBy} · ${when(a.reviewedAt)}${a.comment ? ` — “${a.comment}”` : ''}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(a.status === 'draft' || a.status === 'changes') && (
            <Button size="sm" variant="primary" onClick={submit} title={ungrounded ? 'Some numbers are not traced to the inputs; reviewers will see that.' : undefined}>
              Submit to IC
            </Button>
          )}
          {a.status === 'submitted' &&
            (isPrincipal ? (
              mode === null && (
                <>
                  <Button size="sm" variant="ghost" onClick={() => setMode('changes')}>
                    Request changes
                  </Button>
                  <Button size="sm" variant="success" onClick={() => decide('approved')}>
                    Approve
                  </Button>
                </>
              )
            ) : (
              <span className="text-[12px] text-slate-500">Switch to a principal in the user menu to review.</span>
            ))}
        </div>
      </div>
      {mode === 'changes' && (
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <label className="sr-only" htmlFor="ic-comment">
            What should change
          </label>
          <input
            id="ic-comment"
            autoFocus
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="What should change? e.g. Reconcile the occupancy figure"
            className="h-8 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-[13px] outline-none focus:border-ink-500 focus:ring-2 focus:ring-ink-100"
          />
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => setMode(null)}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" onClick={() => decide('changes')} disabled={!comment.trim()}>
              Send back
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
