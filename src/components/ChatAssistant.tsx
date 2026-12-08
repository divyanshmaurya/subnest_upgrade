// The SubNest assistant: a chat panel available on every workspace screen, with a hands-free
// voice mode. Text goes through the `chat` task (Gemini with the same data tools as Ask);
// voice records the microphone, transcribes it with Gemini, answers, and reads the answer
// aloud with a Gemini voice. If Gemini is unavailable the browser's own speech engines stand in.

import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { askAI, useAIMode } from '../lib/askAI';
import { buildAskInput } from '../lib/askData';
import { CHAT_INTRO } from '../lib/chatFallback';
import {
  browserRecognizer,
  canRecognizeWithBrowser,
  canRecord,
  canSpeakWithBrowser,
  playWav,
  recordUtterance,
  speakWithBrowser,
  toSpeech,
  unlockAudio,
  type Playback,
} from '../lib/voice';
import { useDeal } from '../state/DealState';
import { useLeasing } from '../state/LeasingState';
import { useWorkspace } from '../state/Workspace';
import { useMarket } from '../market/MarketState';
import type { AskTurn } from '../../shared/askTools';
import type { AskAnswer } from '../../shared/types';
import { MiniMarkdown } from './MiniMarkdown';
import { Badge, StatusIcon, Spinner, cx } from './ui';

interface Msg {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  via?: 'voice' | 'text';
  answer?: AskAnswer;
  mode?: 'live' | 'fallback';
  note?: string;
  error?: boolean;
  pending?: boolean;
}

type Phase = 'off' | 'starting' | 'listening' | 'transcribing' | 'thinking' | 'speaking';

const STARTERS = [
  'How is the pipeline looking?',
  'Best value-add office deals in Brooklyn',
  'What is the cap rate at the asking price?',
  'Which leases expire in 2027?',
  'What does debt yield mean?',
];

const PHASE_LABEL: Record<Phase, string> = {
  off: '',
  starting: 'Starting the microphone…',
  listening: 'Listening…',
  transcribing: 'Got it, reading what you said…',
  thinking: 'Checking the data…',
  speaking: 'Speaking. Tap to interrupt.',
};

function Glyph({ name, className = 'size-4' }: { name: 'chat' | 'mic' | 'send' | 'close' | 'speaker' | 'stop' | 'wave'; className?: string }) {
  const p = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <svg viewBox="0 0 20 20" className={cx('shrink-0', className)} aria-hidden="true">
      {name === 'chat' && <path {...p} d="M4 4.5h12a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5H9l-3.5 3v-3H4A1.5 1.5 0 0 1 2.5 13V6A1.5 1.5 0 0 1 4 4.5Z" />}
      {name === 'mic' && (
        <>
          <rect {...p} x="7.25" y="2.5" width="5.5" height="10" rx="2.75" />
          <path {...p} d="M4.5 9.5a5.5 5.5 0 0 0 11 0M10 15v2.5" />
        </>
      )}
      {name === 'send' && <path {...p} d="M3.5 10h11M10.5 5.5 15 10l-4.5 4.5" />}
      {name === 'close' && <path {...p} d="m5 5 10 10M15 5 5 15" />}
      {name === 'speaker' && <path {...p} d="M3.5 8v4h3l4 3.5v-11l-4 3.5h-3ZM13.5 7.5a3.5 3.5 0 0 1 0 5M15.5 5.5a6.3 6.3 0 0 1 0 9" />}
      {name === 'stop' && <rect x="5.5" y="5.5" width="9" height="9" rx="1.5" fill="currentColor" />}
      {name === 'wave' && <path {...p} d="M3 10h1.5M6.5 7v6M10 4.5v11M13.5 7v6M16.5 10H17" />}
    </svg>
  );
}

function AnswerMeta({ m }: { m: Msg }) {
  const a = m.answer;
  if (!a) return null;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
      {m.mode === 'fallback' && <Badge tone="neutral" title={m.note}>Built-in answer</Badge>}
      {a.toolCalls.length > 0 &&
        (a.grounding.ungrounded.length === 0 ? (
          <Badge tone="ok" title="Every number in the answer appears in the tool results.">
            <StatusIcon tone="ok" /> Numbers checked
          </Badge>
        ) : (
          <Badge tone="warn" title="These numbers do not appear in the tool results. Check them.">
            <StatusIcon tone="warn" /> Check: {a.grounding.ungrounded.slice(0, 2).join(', ')}
          </Badge>
        ))}
      {a.sources.length > 0 && (
        <details className="w-full">
          <summary className="cursor-pointer text-[11.5px] text-slate-500 select-none hover:text-slate-700">
            Data used ({a.sources.length}) · {a.toolCalls.map((t) => t.name).join(', ')}
          </summary>
          <ul className="mt-1 space-y-1 border-l-2 border-slate-200 pl-2.5">
            {a.sources.slice(0, 10).map((s) => (
              <li key={s.id} className="text-[11.5px] leading-snug text-slate-600">
                <span className="font-medium text-slate-700">{s.label}</span> · {s.detail}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function Orb({ phase, level, onTap }: { phase: Phase; level: number; onTap: () => void }) {
  const scale = phase === 'listening' ? 1 + level * 0.45 : 1;
  const tone =
    phase === 'listening' ? 'bg-brass-500' : phase === 'speaking' ? 'bg-ink-700' : phase === 'off' ? 'bg-slate-300' : 'bg-ink-500';
  return (
    <button
      type="button"
      onClick={onTap}
      aria-label={phase === 'speaking' ? 'Interrupt and speak' : phase === 'listening' ? 'Done speaking' : 'Voice status'}
      className="relative grid size-28 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink-600"
    >
      <span
        className={cx('absolute inset-0 rounded-full opacity-20 transition-transform duration-100', tone, (phase === 'thinking' || phase === 'transcribing' || phase === 'starting') && 'animate-pulse')}
        style={{ transform: `scale(${scale * 1.18})` }}
      />
      <span className={cx('absolute inset-3 rounded-full opacity-35 transition-transform duration-100', tone)} style={{ transform: `scale(${scale})` }} />
      <span className={cx('relative grid size-16 place-items-center rounded-full text-white shadow-lg', tone)}>
        {phase === 'speaking' ? <Glyph name="wave" className="size-7" /> : phase === 'thinking' || phase === 'transcribing' ? <Spinner className="size-6" /> : <Glyph name="mic" className="size-7" />}
      </span>
    </button>
  );
}

export function ChatAssistant() {
  const ai = useAIMode();
  const ws = useWorkspace();
  const market = useMarket();
  const deal = useDeal();
  const l = useLeasing();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onOpen = () => {
      setOpen(true);
      setTimeout(() => inputRef.current?.focus(), 50);
    };
    window.addEventListener('subnest:open-assistant', onOpen);
    return () => window.removeEventListener('subnest:open-assistant', onOpen);
  }, []);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const [phase, setPhase] = useState<Phase>('off');
  const [level, setLevel] = useState(0);
  const [interim, setInterim] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [speakReplies, setSpeakReplies] = useState(true);
  const speakRef = useRef(true);
  speakRef.current = speakReplies;
  const nextId = useRef(1);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const msgsRef = useRef<Msg[]>([]);
  msgsRef.current = msgs;
  // Each voice session gets a number; ending voice mode bumps it so pending steps stop.
  const session = useRef(0);
  const stopCurrent = useRef<(() => void) | null>(null);
  const playing = useRef<Playback | null>(null);
  const analyzed = useRef(false);

  const live = ai.isLive;
  const pending = msgs.some((m) => m.pending);
  const voiceOn = phase !== 'off';

  useEffect(() => {
    if (open && !analyzed.current) {
      analyzed.current = true;
      void l.analyzeAll();
    }
  }, [open, l]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [msgs, interim, open]);

  const buildInput = useCallback(
    (question: string, voice: boolean) => {
      const done = msgsRef.current.filter((m) => !m.pending && !m.error);
      const history: AskTurn[] = [];
      for (let i = 0; i < done.length - 1; i++) {
        if (done[i].role === 'user' && done[i + 1].role === 'assistant') history.push({ question: done[i].text, answer: done[i + 1].text.slice(0, 1200) });
      }
      const { input } = buildAskInput(
        question,
        history,
        deal.extraction ? { extraction: deal.extraction, financing: deal.financing, returns: deal.returnsAssumptions } : null,
        l.views,
        l.today,
        { buildings: l.buildings, suites: l.suites },
      );
      return {
        ...input,
        history: history.slice(-6),
        voice,
        data: {
          ...input.data,
          pipeline: ws.deals.map((d) => ({
            name: d.name,
            stage: d.stage,
            submarket: d.submarket,
            assetType: d.assetType,
            owner: d.owner,
            price: d.price,
            noi: d.noi,
            rsf: d.rsf,
            occupancy: d.occupancy,
            leveredIrr: d.leveredIrr,
            holdYears: d.holdYears,
            approval: ws.approvals[d.id]?.status ?? null,
          })),
          market: { marketId: market.marketId, buyBox: market.buyBox },
        },
      };
    },
    [deal.extraction, deal.financing, deal.returnsAssumptions, l.views, l.today, ws.deals, ws.approvals, market.marketId, market.buyBox],
  );

  /** Sends one user turn and returns the assistant's reply text (or null on failure). */
  const send = useCallback(
    async (question: string, via: 'voice' | 'text'): Promise<string | null> => {
      const q = question.trim().slice(0, 600);
      if (!q) return null;
      const uid = nextId.current++;
      const aid = nextId.current++;
      const input = buildInput(q, via === 'voice');
      setMsgs((ms) => [...ms, { id: uid, role: 'user', text: q, via }, { id: aid, role: 'assistant', text: '', pending: true }]);
      try {
        const res = await askAI({ task: 'chat', input });
        setMsgs((ms) => ms.map((m) => (m.id === aid ? { ...m, pending: false, text: res.data.answer, answer: res.data, mode: res.mode, note: res.note } : m)));
        return res.data.answer;
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Something went wrong.';
        setMsgs((ms) => ms.map((m) => (m.id === aid ? { ...m, pending: false, error: true, text: msg } : m)));
        return null;
      }
    },
    [buildInput],
  );

  const speak = useCallback(
    async (answer: string, sid: number | null) => {
      const words = toSpeech(answer);
      if (!words) return;
      playing.current?.stop();
      let pb: Playback | null = null;
      if (live) {
        try {
          const res = await askAI({ task: 'speak', input: { text: words } });
          if (sid !== null && sid !== session.current) return;
          pb = await playWav(res.data.audio);
        } catch {
          pb = null;
        }
      }
      if (!pb && canSpeakWithBrowser()) pb = speakWithBrowser(words);
      if (!pb) return;
      playing.current = pb;
      stopCurrent.current = pb.stop;
      await pb.done;
      if (playing.current === pb) playing.current = null;
    },
    [live],
  );

  const endVoice = useCallback(() => {
    session.current++;
    stopCurrent.current?.();
    stopCurrent.current = null;
    playing.current?.stop();
    playing.current = null;
    setPhase('off');
    setLevel(0);
    setInterim('');
  }, []);

  /** Listen for one utterance and return the words (empty string if nothing was said). */
  const listen = useCallback(
    async (sid: number): Promise<string> => {
      if (live && canRecord()) {
        setPhase('starting');
        const h = await recordUtterance({ onLevel: setLevel });
        if (sid !== session.current) {
          h.cancel();
          return '';
        }
        stopCurrent.current = h.stop;
        setPhase('listening');
        const rec = await h.result;
        setLevel(0);
        if (sid !== session.current || !rec.hadSpeech) return '';
        setPhase('transcribing');
        const res = await askAI({ task: 'transcribe', input: { audio: rec.audio, mimeType: rec.mimeType } });
        return res.data.text;
      }
      if (canRecognizeWithBrowser()) {
        setPhase('listening');
        const r = browserRecognizer((t) => sid === session.current && setInterim(t));
        stopCurrent.current = r.stop;
        const words = await r.result;
        setInterim('');
        return words;
      }
      throw new Error(live ? 'This browser cannot record audio.' : 'The AI voice service is unavailable, and this browser has no built-in speech recognition. Try Chrome, Edge or Safari, or type your question.');
    },
    [live],
  );

  const voiceLoop = useCallback(
    async (sid: number) => {
      let empty = 0;
      while (sid === session.current) {
        let words = '';
        try {
          words = await listen(sid);
        } catch (e) {
          if (sid !== session.current || (e instanceof Error && e.name === 'AbortError')) return;
          const msg = e instanceof Error ? e.message : 'Voice failed.';
          setVoiceError(/denied|blocked|not ?allowed|permission/i.test(msg) ? 'Microphone access was blocked. Allow it in the browser’s site settings and try again.' : msg);
          endVoice();
          return;
        }
        if (sid !== session.current) return;
        if (!words.trim()) {
          empty++;
          if (empty >= 2) {
            setVoiceError('I didn’t hear anything, so I stopped listening. Tap the microphone to talk again.');
            endVoice();
            return;
          }
          continue;
        }
        empty = 0;
        setPhase('thinking');
        const reply = await send(words, 'voice');
        if (sid !== session.current) return;
        if (reply && speakRef.current) {
          setPhase('speaking');
          await speak(reply, sid);
        }
      }
    },
    [listen, send, speak, endVoice],
  );

  const startVoice = () => {
    unlockAudio();
    playing.current?.stop();
    setVoiceError(null);
    const sid = ++session.current;
    void voiceLoop(sid);
  };

  /** Tapping the orb: while speaking, interrupt and listen; while listening, finish the turn. */
  const onOrb = () => {
    if (phase === 'speaking') {
      stopCurrent.current?.();
      playing.current?.stop();
    } else if (phase === 'listening') {
      stopCurrent.current?.();
    }
  };

  // Close the panel or sign out mid-conversation: stop the microphone and any audio.
  useEffect(() => {
    if (!open) endVoice();
  }, [open, endVoice]);
  useEffect(() => () => endVoice(), [endVoice]);

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!text.trim() || pending) return;
    const q = text;
    setText('');
    void send(q, 'text');
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  const voiceEngine = live ? 'Gemini voice' : 'Browser voice (AI unavailable)';

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          setTimeout(() => inputRef.current?.focus(), 50);
        }}
        className="fixed right-4 bottom-4 z-40 inline-flex h-12 items-center gap-2 rounded-full bg-ink-800 pr-4 pl-3.5 text-[13.5px] font-semibold text-white shadow-[0_8px_24px_rgba(13,32,26,0.28)] ring-1 ring-white/10 transition-colors hover:bg-ink-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-600 sm:right-6 sm:bottom-6"
        aria-label="Open the SubNest assistant"
      >
        <span className="grid size-7 place-items-center rounded-full bg-brass-500">
          <Glyph name="chat" className="size-4" />
        </span>
        Assistant
      </button>
    );
  }

  return (
    <section
      role="dialog"
      aria-label="SubNest assistant"
      className="fixed inset-x-2 bottom-2 z-40 flex h-[min(640px,calc(100dvh-1rem))] animate-panel-in flex-col overflow-hidden rounded-2xl bg-white shadow-[0_20px_60px_rgba(13,32,26,0.28)] ring-1 ring-slate-200 sm:inset-x-auto sm:right-6 sm:bottom-6 sm:h-[min(640px,calc(100dvh-3rem))] sm:w-[400px]"
    >
      <header className="flex items-center gap-3 bg-ink-900 px-4 py-3 text-white">
        <span className="grid size-8 place-items-center rounded-full bg-brass-500">
          <Glyph name="chat" className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="font-serif text-[16px] leading-tight">SubNest Assistant</div>
          <div className="flex items-center gap-1.5 text-[11.5px] text-ink-200">
            <span className={cx('size-1.5 rounded-full', live ? 'bg-emerald-400' : 'bg-brass-400')} />
            {live ? 'AI ready' : ai.status === 'checking' ? 'Connecting…' : 'AI unavailable · limited answers'}
          </div>
        </div>
        {msgs.length > 0 && (
          <button
            type="button"
            onClick={() => {
              endVoice();
              setMsgs([]);
            }}
            disabled={pending}
            className="rounded-md px-2 py-1 text-[12px] text-ink-200 hover:bg-white/10 hover:text-white disabled:opacity-50"
          >
            Clear
          </button>
        )}
        <button type="button" onClick={() => setOpen(false)} className="rounded-md p-1.5 text-ink-200 hover:bg-white/10 hover:text-white" aria-label="Close the assistant">
          <Glyph name="close" />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto bg-stone-50/60 px-4 py-4" aria-live="polite">
        <div className="space-y-3">
          <div className="max-w-[88%] rounded-2xl rounded-tl-sm bg-white px-3.5 py-2.5 text-[13.5px] leading-relaxed text-slate-700 ring-1 ring-slate-200">
            {CHAT_INTRO}
          </div>
          {msgs.length === 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {STARTERS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => void send(s, 'text')}
                  className="rounded-full bg-white px-3 py-1.5 text-left text-[12.5px] text-slate-700 ring-1 ring-slate-200 transition-colors hover:bg-ink-50 hover:text-ink-800 hover:ring-ink-200"
                >
                  {s}
                </button>
              ))}
            </div>
          )}
          {msgs.map((m) =>
            m.role === 'user' ? (
              <div key={m.id} className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-ink-800 px-3.5 py-2 text-[13.5px] text-white">
                  {m.via === 'voice' && <Glyph name="mic" className="mr-1 -mt-0.5 inline size-3.5 text-ink-200" />}
                  {m.text}
                </div>
              </div>
            ) : (
              <div key={m.id} className="max-w-[92%]">
                {m.pending ? (
                  <div className="inline-flex items-center gap-2 rounded-2xl rounded-tl-sm bg-white px-3.5 py-2.5 text-[13px] text-slate-500 ring-1 ring-slate-200">
                    <Spinner /> Thinking…
                  </div>
                ) : m.error ? (
                  <div className="rounded-2xl rounded-tl-sm bg-red-50 px-3.5 py-2.5 text-[13px] text-red-800 ring-1 ring-red-200">{m.text}</div>
                ) : (
                  <div className="group rounded-2xl rounded-tl-sm bg-white px-3.5 py-2 text-[13.5px] leading-relaxed text-slate-800 ring-1 ring-slate-200">
                    <MiniMarkdown text={m.text} compact />
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <AnswerMeta m={m} />
                      </div>
                      {(live || canSpeakWithBrowser()) && !voiceOn && (
                        <button
                          type="button"
                          onClick={() => {
                            unlockAudio();
                            void speak(m.text, null);
                          }}
                          className="mt-1 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-ink-700"
                          aria-label="Read this answer aloud"
                          title="Read aloud"
                        >
                          <Glyph name="speaker" className="size-4" />
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ),
          )}
          {interim && (
            <div className="flex justify-end">
              <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-ink-100 px-3.5 py-2 text-[13.5px] text-ink-800 italic">{interim}</div>
            </div>
          )}
          <div ref={endRef} />
        </div>
      </div>

      {voiceOn ? (
        <div className="border-t border-slate-200 bg-white px-4 pt-4 pb-4">
          <div className="flex flex-col items-center gap-2">
            <Orb phase={phase} level={level} onTap={onOrb} />
            <div className="text-[13px] font-medium text-slate-700" role="status">
              {PHASE_LABEL[phase]}
            </div>
            <div className="text-[11.5px] text-slate-500">{voiceEngine}</div>
          </div>
          <div className="mt-3 flex items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-[12.5px] text-slate-600">
              <input type="checkbox" checked={speakReplies} onChange={(e) => setSpeakReplies(e.target.checked)} className="size-4 accent-ink-700" />
              Speak replies
            </label>
            <button
              type="button"
              onClick={endVoice}
              className="inline-flex h-9 items-center gap-2 rounded-full bg-red-600 px-4 text-[13px] font-semibold text-white hover:bg-red-700"
            >
              <Glyph name="stop" className="size-3.5" /> End voice chat
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="border-t border-slate-200 bg-white p-3">
          {voiceError && <p className="mb-2 rounded-md bg-amber-50 px-2.5 py-1.5 text-[12px] text-amber-900 ring-1 ring-amber-200">{voiceError}</p>}
          <div className="flex items-end gap-2">
            <label htmlFor="assistant-input" className="sr-only">
              Message the assistant
            </label>
            <textarea
              id="assistant-input"
              ref={inputRef}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onKeyDown}
              rows={1}
              maxLength={600}
              placeholder="Ask about a deal or lease…"
              className="max-h-28 min-h-10 min-w-0 flex-1 resize-none rounded-xl border border-slate-200 px-3 py-2 text-[14px] outline-none focus:border-ink-400 focus:ring-2 focus:ring-ink-100"
            />
            <button
              type="button"
              onClick={startVoice}
              disabled={pending}
              className="grid size-10 place-items-center rounded-xl bg-brass-50 text-brass-700 ring-1 ring-brass-200 transition-colors ring-inset hover:bg-brass-100 disabled:opacity-50"
              aria-label="Start voice chat"
              title="Voice chat"
            >
              <Glyph name="mic" className="size-5" />
            </button>
            <button
              type="submit"
              disabled={!text.trim() || pending}
              className="grid size-10 place-items-center rounded-xl bg-ink-800 text-white transition-colors hover:bg-ink-900 disabled:bg-ink-300"
              aria-label="Send"
            >
              <Glyph name="send" className="size-5" />
            </button>
          </div>
          <p className="mt-1.5 text-[11px] text-slate-400">Answers come from the workspace data through tested calculators. Sample data, not investment advice.</p>
        </form>
      )}
    </section>
  );
}
