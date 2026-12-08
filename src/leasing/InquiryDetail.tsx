import { useEffect, useState } from 'react';
import { useLeasing, type InquiryView } from '../state/LeasingState';
import { budgetPsf, requirementOf, HOT_THRESHOLD, WARM_THRESHOLD } from '../../shared/leasing';
import { fmtDate, fmtMoney, fmtPsf, fmtSf } from '../../shared/format';
import type { InquiryExtraction, Sourced } from '../../shared/types';
import { Badge, Button, Card, Note, ResultNote, Spinner, StatusIcon, cx } from '../components/ui';
import { Num, type Provenance } from '../components/Provenance';
import { StageBadge } from './Inbox';

function q(label: string, f: Sourced<unknown>): Provenance {
  return { kind: 'quote', label, quote: f.quote, confidence: f.confidence, note: f.note };
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12px] text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-[14px] text-slate-900">{children}</dd>
    </div>
  );
}

function Extracted({ ex }: { ex: InquiryExtraction }) {
  const req = requirementOf(ex);
  const bpsf = budgetPsf(ex);
  const show = (f: Sourced<unknown>, label: string, text: string | null) =>
    f.value == null || text == null ? <span className="text-slate-400">Not stated</span> : <Num prov={q(label, f)}>{text}</Num>;
  const size =
    req.sfMin == null ? null : req.sfMin === req.sfMax ? fmtSf(req.sfMin) : `${req.sfMin.toLocaleString('en-US')}–${fmtSf(req.sfMax)}`;
  const unitLabel = ex.budgetUnit === 'per_month' ? '/month' : ex.budgetUnit === 'per_year' ? '/year' : '/SF/yr';
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
      <Field label="Contact">{show(ex.contactName, 'Contact', ex.contactName.value)}</Field>
      <Field label="Company">{show(ex.company, 'Company', ex.company.value)}</Field>
      <Field label="Industry">{show(ex.industry, 'Industry', ex.industry.value)}</Field>
      <Field label="Headcount">{show(ex.headcount, 'Headcount', ex.headcount.value == null ? null : String(ex.headcount.value))}</Field>
      <Field label="Size needed">{show(ex.sfMin, 'Size needed', size)}</Field>
      <Field label="Budget">
        {ex.budgetAmount.value == null ? (
          <span className="text-slate-400">Not stated</span>
        ) : ex.budgetUnit === 'psf_year' || !ex.budgetUnit ? (
          <Num prov={q('Budget', ex.budgetAmount)}>{fmtPsf(ex.budgetAmount.value)}/SF/yr</Num>
        ) : (
          <>
            <Num prov={q('Budget', ex.budgetAmount)}>
              {fmtMoney(ex.budgetAmount.value)}
              {unitLabel}
            </Num>
            {bpsf != null && (
              <span className="block text-[12px] text-slate-500">
                ={' '}
                <Num prov={{ kind: 'formula', label: 'Budget per SF', formula: `${ex.budgetUnit === 'per_month' ? 'Monthly budget × 12' : 'Annual budget'} ÷ midpoint of size range`, calc: `= ${fmtPsf(bpsf)}/SF/yr` }}>
                  {fmtPsf(bpsf)}/SF/yr
                </Num>
              </span>
            )}
          </>
        )}
      </Field>
      <Field label="Move-in">{show(ex.moveInDate, 'Move-in', ex.moveInDate.value ? fmtDate(ex.moveInDate.value) : null)}</Field>
      <Field label="Term">{show(ex.termYears, 'Lease term', ex.termYears.value == null ? null : `${ex.termYears.value} years`)}</Field>
    </dl>
  );
}

function ScorePanel({ v }: { v: InquiryView }) {
  if (!v.score || !v.routing) return null;
  const s = v.score;
  const tone = s.band === 'hot' ? 'ok' : s.band === 'warm' ? 'warn' : s.band === 'spam' ? 'bad' : 'neutral';
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-[220px_1fr]">
      <div className="rounded-lg border border-slate-200 p-3">
        <div className="text-[12px] text-slate-500">Lead score</div>
        <div className="mt-0.5 flex items-baseline gap-1">
          <Num
            prov={{
              kind: 'formula',
              label: 'Lead score',
              formula: `Sum of the points on the right (max 100). Hot ≥ ${HOT_THRESHOLD}, warm ≥ ${WARM_THRESHOLD}, otherwise cold. Spam scores 0.`,
              calc: s.reasons.filter((r) => r.points > 0).map((r) => `${r.points}`).join(' + ') + ` = ${s.score}`,
            }}
            className="text-[32px] leading-none font-semibold text-slate-900"
          >
            {s.score}
          </Num>
          <span className="text-[13px] text-slate-500">/ 100</span>
        </div>
        <div className="mt-2 h-1.5 rounded-full bg-slate-100">
          <div
            className={cx('h-full rounded-full', s.band === 'hot' ? 'bg-emerald-600' : s.band === 'warm' ? 'bg-amber-500' : 'bg-slate-400')}
            style={{ width: `${s.score}%` }}
          />
        </div>
        <div className="mt-3">
          <Badge tone={tone}>{s.band === 'hot' ? 'Hot' : s.band === 'warm' ? 'Warm' : s.band === 'cold' ? 'Cold' : 'Spam'}</Badge>
        </div>
        <div className="mt-2 text-[13px] font-semibold text-slate-900">{v.routing.action}</div>
        <p className="text-[12px] text-slate-600">{v.routing.detail}</p>
      </div>
      <ul className="space-y-1 text-[13px]">
        {s.reasons.map((r) => (
          <li key={r.label} className="flex items-center justify-between gap-3 border-b border-slate-100 py-1 last:border-0">
            <span className={cx('flex items-center gap-2', r.points > 0 ? 'text-slate-800' : 'text-slate-400')}>
              <span className={r.points > 0 ? 'text-emerald-700' : 'text-slate-300'} aria-hidden="true">
                {r.points > 0 ? '✓' : '–'}
              </span>
              {r.label}
            </span>
            <span className={cx('tabular-nums', r.points > 0 ? 'font-medium text-slate-900' : 'text-slate-400')}>
              +{r.points}
              <span className="text-slate-400">/{r.max}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Matches({ v }: { v: InquiryView }) {
  if (!v.analysis || v.analysis.extraction.isSpam) return null;
  if (v.matches.length === 0)
    return <p className="text-[13px] text-slate-500">No vacant suite is within ±20% of the requested size{requirementOf(v.analysis.extraction).sfMin == null ? ' (no size given)' : ''}.</p>;
  return (
    <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
      {v.matches.map((m) => (
        <li key={m.suite.id} className="rounded-lg border border-slate-200 p-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-[14px] font-semibold text-slate-900">
                Suite {m.suite.suite} · floor {m.suite.floor}
              </div>
              <div className="text-[12px] text-slate-500">{m.building.name}</div>
            </div>
            <Badge tone={m.fit === 'full' ? 'ok' : 'warn'}>
              <StatusIcon tone={m.fit === 'full' ? 'ok' : 'warn'} />
              {m.fit === 'full' ? 'Fits' : 'Partial fit'}
            </Badge>
          </div>
          <ul className="mt-2 space-y-0.5 text-[12px]">
            {[m.size, m.budget, m.availability].map((c) => (
              <li key={c.text} className={cx('flex gap-1.5', c.ok === false ? 'text-amber-900' : 'text-slate-600')}>
                <span aria-hidden="true">{c.ok === true ? '✓' : c.ok === false ? '✗' : '?'}</span>
                {c.text}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

function Reply({ v }: { v: InquiryView }) {
  const l = useLeasing();
  const id = v.inquiry.id;
  const ex = v.analysis?.extraction;
  if (!ex) return null;
  if (ex.isSpam)
    return (
      <Note tone="neutral">
        No reply drafted: flagged as spam ({ex.spamReason}). Suggested action: archive.
        {!v.archived && (
          <Button size="sm" variant="secondary" className="ml-3" onClick={() => l.archive(id)}>
            Archive
          </Button>
        )}
        {v.archived && <span className="ml-2 font-medium">Archived.</span>}
      </Note>
    );
  if (v.replyStatus === 'working' && !v.reply)
    return (
      <p className="flex items-center gap-2 text-[13px] text-slate-600" role="status">
        <Spinner /> Drafting a reply in {ex.language.name}…
      </p>
    );
  if (v.replyStatus === 'error' && !v.reply) return <Note tone="bad">{v.replyError}</Note>;
  if (!v.reply)
    return (
      <Button variant="primary" onClick={() => void l.draftReply(id)}>
        Draft reply
      </Button>
    );
  const r = v.reply;
  const translated = r.draft.languageCode !== 'en' && r.draft.replyEnglish !== r.draft.reply;
  const sent = !!v.sentAt;
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <ResultNote meta={r.meta} />
        {r.grounding.ungrounded.length === 0 ? (
          <Badge tone="ok" title="Every number in the reply appears in the inquiry, the matched suites or the tour times.">
            <StatusIcon tone="ok" /> Numbers checked
          </Badge>
        ) : (
          <Badge tone="warn" title="Check these numbers before sending">
            <StatusIcon tone="warn" /> Check: {r.grounding.ungrounded.slice(0, 3).join(', ')}
          </Badge>
        )}
      </div>
      <div className={cx('grid grid-cols-1 gap-3', translated && 'lg:grid-cols-2')}>
        <div className="flex flex-col">
          <label htmlFor={`reply-${id}`} className="mb-1 block text-[12px] font-medium text-slate-600">
            Reply in {ex.language.name} {r.draft.subject && <span className="font-normal text-slate-500">· Subject: {r.draft.subject}</span>}
          </label>
          <textarea
            id={`reply-${id}`}
            value={r.text}
            disabled={sent}
            onChange={(e) => l.setReplyText(id, e.target.value)}
            rows={14}
            className="min-h-[280px] w-full flex-1 resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-[13px] leading-relaxed text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:bg-slate-50"
          />
        </div>
        {translated && (
          <div>
            <span className="mb-1 block text-[12px] font-medium text-slate-600">English translation for the broker</span>
            <div className="h-[calc(100%-1.5rem)] min-h-[200px] rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[13px] leading-relaxed whitespace-pre-wrap text-slate-700">
              {r.draft.replyEnglish}
            </div>
            {r.text !== r.draft.reply && <p className="mt-1 text-[12px] text-amber-800">Translation shows the original draft, before your edits.</p>}
          </div>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {sent ? (
          <Note tone="ok" className="flex-1">
            <span className="font-semibold">Marked as sent</span> at {new Date(v.sentAt!).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}. SubNest does not send email:
            copy the reply into your mail client.
          </Note>
        ) : (
          <>
            <Button variant="success" onClick={() => l.approveSend(id)}>
              Approve &amp; send
            </Button>
            <Button variant="secondary" loading={v.replyStatus === 'working'} onClick={() => void l.draftReply(id)}>
              Redraft
            </Button>
            <span className="text-[12px] text-slate-500">Approving only marks it sent here. No email leaves the app.</span>
          </>
        )}
      </div>
    </div>
  );
}

export function InquiryDetail() {
  const l = useLeasing();
  const v = l.views.find((x) => x.inquiry.id === l.selectedId);
  const [showMsg, setShowMsg] = useState(true);
  const id = v?.inquiry.id;
  const analyzed = !!v?.analysis;
  const needsReply = !!v?.analysis && !v.analysis.extraction.isSpam && !v.reply && v.replyStatus === 'idle';

  // Selecting an inquiry runs the pipeline: extract, then draft a reply.
  useEffect(() => {
    if (id && v && !analyzed && v.status === 'idle') void l.analyze(id);
  }, [id, analyzed]);
  useEffect(() => {
    if (id && needsReply) void l.draftReply(id);
  }, [id, needsReply]);

  if (!v)
    return <p className="rounded-xl bg-white px-5 py-6 text-[13px] text-slate-500 ring-1 ring-slate-200">Select an inquiry, or paste one, to see its requirement, the matching suites from your portfolio and a drafted reply.</p>;
  const ex = v.analysis?.extraction;

  return (
    <div className="space-y-4">
      <Card
        title={v.inquiry.subject}
        subtitle={
          <>
            {v.inquiry.from} · {v.inquiry.channel}
          </>
        }
        actions={
          <>
            {ex && <Badge tone="info">{ex.language.name}</Badge>}
            <StageBadge stage={v.stage} />
          </>
        }
      >
        <button type="button" className="mb-2 text-[12px] font-medium text-slate-600 hover:underline" onClick={() => setShowMsg((s) => !s)}>
          {showMsg ? 'Hide message' : 'Show message'}
        </button>
        {showMsg && (
          <pre className="max-h-72 overflow-auto rounded-lg bg-slate-50 px-3 py-2 font-sans text-[13px] leading-relaxed whitespace-pre-wrap text-slate-700">
            {v.inquiry.body}
          </pre>
        )}
        {v.status === 'working' && (
          <p className="mt-3 flex items-center gap-2 text-[13px] text-slate-600" role="status">
            <Spinner /> Reading the inquiry…
          </p>
        )}
        {v.status === 'error' && (
          <Note tone="bad" className="mt-3">
            {v.error}{' '}
            <Button size="sm" variant="secondary" onClick={() => void l.analyze(v.inquiry.id)}>
              Try again
            </Button>
          </Note>
        )}
      </Card>

      {ex && (
        <>
          <Card title="What the AI extracted" subtitle={ex.summary} actions={<ResultNote meta={v.analysis!.meta} />}>
            {ex.isSpam ? <p className="text-[13px] text-slate-600">Flagged as spam: {ex.spamReason}</p> : <Extracted ex={ex} />}
          </Card>
          <Card title="Lead score and routing" subtitle="Computed in code from the extracted fields and the suite matches.">
            <ScorePanel v={v} />
          </Card>
          {!ex.isSpam && (
            <Card title="Matching suites" subtitle="Size within ±20%, asking rent within budget, available by the move-in date.">
              <Matches v={v} />
            </Card>
          )}
          <Card
            title="Reply draft"
            subtitle={ex.isSpam ? undefined : `Drafted in ${ex.language.name}, offering three tour times. Edit before approving.`}
          >
            <Reply v={v} />
          </Card>
        </>
      )}
    </div>
  );
}
