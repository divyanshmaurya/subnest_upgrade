import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useDeal, type ResultMeta } from '../state/DealState';
import { useLeasing } from '../state/LeasingState';
import { askAI } from '../lib/askAI';
import { buildAskInput } from '../lib/askData';
import { ASK_TOOL_DECLARATIONS, type AskTurn } from '../../shared/askTools';
import { SUGGESTED_QUESTIONS } from '../../shared/askScript';
import { strField } from '../../shared/deal';
import type { AskAnswer, SourceKind, SourceRef, ToolCallTrace } from '../../shared/types';
import { Badge, Button, Card, Note, PageHeader, ResultNote, Spinner, StatusIcon, cx } from '../components/ui';
import { MiniMarkdown } from '../components/MiniMarkdown';
import { BUILDINGS, SUITES } from '../data/portfolio';

interface Msg {
  id: number;
  question: string;
  answer?: AskAnswer;
  meta?: ResultMeta;
  error?: string;
  trimmed?: boolean;
}

const KIND_LABEL: Record<SourceKind, string> = {
  rentRoll: 'Rent roll',
  quote: 'Memo quote',
  formula: 'Formula',
  suite: 'Portfolio suite',
  inquiry: 'Inquiry',
  pipeline: 'Pipeline deal',
  listing: 'Market record',
};

function fmtArg(v: unknown): string {
  if (typeof v === 'number') return Number.isInteger(v) ? v.toLocaleString('en-US') : String(v);
  return typeof v === 'string' ? `"${v}"` : JSON.stringify(v);
}

function ToolCalls({ calls }: { calls: ToolCallTrace[] }) {
  if (!calls.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-[12px] text-slate-500">Tools used:</span>
      {calls.map((c, i) => (
        <code key={i} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11.5px] break-all text-slate-700">
          {c.name}({Object.entries(c.args).map(([k, v]) => `${k}: ${fmtArg(v)}`).join(', ')})
        </code>
      ))}
    </div>
  );
}

function Sources({ sources }: { sources: SourceRef[] }) {
  if (!sources.length) return null;
  return (
    <details className="group rounded-lg border border-slate-200 bg-slate-50/60" open={sources.length <= 6}>
      <summary className="cursor-pointer list-none px-3 py-2 text-[12px] font-medium text-slate-700 select-none">
        <span className="inline-block transition-transform group-open:rotate-90" aria-hidden="true">
          ›
        </span>{' '}
        Data used ({sources.length})
      </summary>
      <ul className="divide-y divide-slate-200 border-t border-slate-200">
        {sources.map((s) => (
          <li key={s.id} className="px-3 py-2">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <Badge tone={s.kind === 'formula' ? 'info' : 'neutral'}>{KIND_LABEL[s.kind]}</Badge>
              <span className="text-[12.5px] font-medium text-slate-800">{s.label.replace(/^(Rent roll|Inquiry) · /, '')}</span>
            </div>
            <p className={cx('mt-1 text-[12px] break-words text-slate-600', (s.kind === 'quote' || s.kind === 'rentRoll') && 'font-mono text-[11.5px]')}>
              {s.kind === 'quote' || s.kind === 'rentRoll' ? `“${s.detail}”` : s.detail}
            </p>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Answer({ m }: { m: Msg }) {
  if (m.error) return <Note tone="bad">{m.error}</Note>;
  if (!m.answer) {
    return (
      <div className="flex items-center gap-2 text-[13px] text-slate-500">
        <Spinner /> Calling tools and checking the data…
      </div>
    );
  }
  const a = m.answer;
  return (
    <div className="space-y-2.5">
      <div className="text-[14px] leading-relaxed text-slate-800">
        <MiniMarkdown text={a.answer} compact />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <ResultNote meta={m.meta ?? null} />
        {!a.answered ? (
          <Badge tone="neutral">Not answered from the data</Badge>
        ) : a.grounding.ungrounded.length === 0 ? (
          <Badge tone="ok" title="Every number in the answer appears in the tool results.">
            <StatusIcon tone="ok" /> Numbers checked
          </Badge>
        ) : (
          <Badge tone="warn" title="These numbers do not appear in the tool results. Check them.">
            <StatusIcon tone="warn" /> Check: {a.grounding.ungrounded.slice(0, 3).join(', ')}
          </Badge>
        )}
      </div>
      {m.trimmed && <p className="text-[12px] text-amber-800">The rent roll was too long to send whole; some row quotes were left out.</p>}
      <ToolCalls calls={a.toolCalls} />
      <Sources sources={a.sources} />
    </div>
  );
}

function DataPanel() {
  const deal = useDeal();
  const l = useLeasing();
  const analyzed = l.views.filter((v) => v.analysis).length;
  const working = l.views.some((v) => v.status === 'working');
  const name = deal.extraction ? strField(deal.extraction.fields.propertyName) : null;
  return (
    <Card title="What Ask can see" subtitle="Structured app data only, never the raw document.">
      <ul className="space-y-3 text-[13px]">
        <li>
          <div className="font-medium text-slate-800">Offering memo</div>
          {deal.extraction ? (
            <div className="text-slate-600">
              {name ?? 'Untitled property'} · {deal.extraction.rentRoll.length} rent-roll rows
            </div>
          ) : (
            <div className="mt-1 space-y-1.5">
              <div className="text-slate-600">Not loaded</div>
              <Button size="sm" variant="secondary" loading={deal.extractStatus === 'working'} onClick={() => void deal.loadSample()}>
                Load sample memo
              </Button>
            </div>
          )}
        </li>
        <li>
          <div className="font-medium text-slate-800">Leasing portfolio</div>
          <div className="text-slate-600">
            {BUILDINGS.length} buildings · {SUITES.length} vacant suites
          </div>
        </li>
        <li>
          <div className="font-medium text-slate-800">Inquiries</div>
          <div className="flex items-center gap-1.5 text-slate-600">
            {analyzed} of {l.views.length} analyzed {working && <Spinner className="text-slate-400" />}
          </div>
        </li>
      </ul>
      <div className="mt-4 border-t border-slate-100 pt-3">
        <div className="text-[12px] font-medium text-slate-700">Tools the model can call</div>
        <div className="mt-1.5 flex flex-wrap gap-1">
          {ASK_TOOL_DECLARATIONS.map((t) => (
            <code key={t.name} title={t.description} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700">
              {t.name}
            </code>
          ))}
        </div>
        <p className="mt-2 text-[12px] leading-relaxed text-slate-500">
          The tools run the same tested calculators as the other tabs. The model picks the tool and writes the sentence; it never does the math.
        </p>
      </div>
    </Card>
  );
}

export function Ask() {
  const deal = useDeal();
  const l = useLeasing();
  const [messages, setMessages] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const pending = messages.some((m) => !m.answer && !m.error);
  const endRef = useRef<HTMLDivElement>(null);
  const nextId = useRef(1);

  // Inquiry questions need analyzed inquiries; analyze any the Leasing tab has not.
  const { analyzeAll } = l;
  useEffect(() => {
    void analyzeAll();
  }, [analyzeAll]);

  useEffect(() => {
    if (messages.length) endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages]);

  const send = async (question: string) => {
    const q = question.trim();
    if (!q || pending) return;
    const id = nextId.current++;
    const history: AskTurn[] = messages.filter((m) => m.answer).map((m) => ({ question: m.question, answer: m.answer!.answer }));
    const { input, trimmed } = buildAskInput(
      q,
      history,
      deal.extraction ? { extraction: deal.extraction, financing: deal.financing, returns: deal.returnsAssumptions } : null,
      l.views,
      l.today,
    );
    setMessages((ms) => [...ms, { id, question: q, trimmed }]);
    setText('');
    try {
      const res = await askAI({ task: 'ask', input });
      setMessages((ms) => ms.map((m) => (m.id === id ? { ...m, answer: res.data, meta: { mode: res.mode, note: res.note } } : m)));
    } catch (e) {
      setMessages((ms) => ms.map((m) => (m.id === id ? { ...m, error: e instanceof Error ? e.message : 'Something went wrong.' } : m)));
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void send(text);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send(text);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-5">
    <PageHeader
      eyebrow="Research"
      title="Ask SubNest"
      description="Questions answered only from the app’s data, through the same tested calculators, with the rent-roll rows, inquiries and quotes each answer used."
    />
    <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-4">
        {!deal.extraction && (
          <Note tone="warn">
            No offering memo is loaded yet, so deal questions have nothing to answer from.{' '}
            <button type="button" className="font-semibold underline underline-offset-2" onClick={() => void deal.loadSample()}>
              Load the sample memo
            </button>
          </Note>
        )}
        <Card
          title="Conversation"
          subtitle="Each answer lists the tools it called and the data it used."
          actions={
            messages.length > 0 ? (
              <Button size="sm" variant="ghost" disabled={pending} onClick={() => setMessages([])}>
                Clear
              </Button>
            ) : undefined
          }
        >
          <div aria-live="polite" className="space-y-5">
            {messages.length === 0 && (
              <p className="text-[13px] leading-relaxed text-slate-600">
                Ask about your pipeline, the deal open in Deal Desk, the leasing inbox or the market. Every number comes from a data tool, with its source listed.
              </p>
            )}
            {messages.map((m) => (
              <div key={m.id} className="space-y-2.5">
                <div className="flex justify-end">
                  <div className="max-w-[85%] rounded-lg rounded-br-sm bg-ink-800 px-3.5 py-2 text-[14px] text-white">{m.question}</div>
                </div>
                <Answer m={m} />
              </div>
            ))}
            <div ref={endRef} />
          </div>

          <div className="mt-5 flex flex-wrap gap-1.5">
            {SUGGESTED_QUESTIONS.map((s) => (
              <button
                key={s.id}
                type="button"
                disabled={pending}
                onClick={() => void send(s.question)}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-left text-[12.5px] text-slate-700 transition-colors hover:border-ink-300 hover:bg-ink-50 hover:text-ink-800 disabled:opacity-50"
              >
                {s.question}
              </button>
            ))}
          </div>

          <form onSubmit={onSubmit} className="mt-3 flex items-end gap-2">
            <label htmlFor="ask-input" className="sr-only">
              Your question
            </label>
            <textarea
              id="ask-input"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onKeyDown}
              rows={2}
              maxLength={600}
              placeholder="Ask about the memo, the rent roll, the vacant suites or the inquiries…"
              className="min-w-0 flex-1 resize-none rounded-lg border border-slate-200 px-3 py-2 text-[14px] outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
            <Button type="submit" variant="primary" disabled={!text.trim() || pending} loading={pending}>
              Ask
            </Button>
          </form>
        </Card>
      </div>
      <div className="min-w-0 lg:sticky lg:top-20 lg:self-start">
        <DataPanel />
      </div>
    </div>
    </div>
  );
}
