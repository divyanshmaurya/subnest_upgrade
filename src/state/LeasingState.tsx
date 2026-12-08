import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Inquiry, InquiryExtraction, ReplyDraft } from '../../shared/types';
import type { ReplyInput } from '../../shared/aiContract';
import {
  describeSuite,
  formatSlot,
  matchSuites,
  missingInfo,
  requirementOf,
  routeLead,
  scoreLead,
  stageOf,
  tourSlots,
  type LeadScore,
  type Routing,
  type Stage,
  type SuiteMatch,
} from '../../shared/leasing';
import { describeSuiteIn } from '../../shared/leasingFallback';
import { checkNumbersGrounded, type GroundingResult } from '../../shared/grounding';
import { todayInNewYork } from '../../shared/dates';
import { askAI, AIUnavailableError } from '../lib/askAI';
import { usePortfolioOptional } from './Portfolio';
import { availabilities, type Availability } from '../../shared/availabilities';
import type { Building } from '../../shared/types';
import type { ResultMeta } from './DealState';
import { useWorkspaceOptional } from './Workspace';
import { supabase } from '../lib/supabase';
import { inquiryFromShare, type ShareInquiryRow } from '../../shared/sharePage';

export const SENDER_NAME = 'The Leasing Team';

type Status = 'idle' | 'working' | 'error';

export interface ReplyState {
  draft: ReplyDraft;
  text: string;
  meta: ResultMeta;
  grounding: GroundingResult;
}

interface Record_ {
  inquiry: Inquiry;
  analysis?: { extraction: InquiryExtraction; meta: ResultMeta };
  status: Status;
  error?: string;
  reply?: ReplyState;
  replyStatus: Status;
  replyError?: string;
  sentAt?: string;
  archived?: boolean;
}

export interface InquiryView extends Record_ {
  matches: SuiteMatch[];
  score: LeadScore | null;
  routing: Routing | null;
  stage: Stage;
}

interface LeasingContextValue {
  today: string;
  /** Vacant and coming-available suites from the portfolio's rent rolls. */
  suites: Availability[];
  buildings: Building[];
  views: InquiryView[];
  selectedId: string;
  select: (id: string) => void;
  analyze: (id: string) => Promise<void>;
  analyzeAll: () => Promise<void>;
  draftReply: (id: string) => Promise<void>;
  setReplyText: (id: string, text: string) => void;
  approveSend: (id: string) => void;
  archive: (id: string) => void;
  addCustom: (text: string) => string;
}

const LeasingContext = createContext<LeasingContextValue | null>(null);

export function inquiryText(q: Inquiry): string {
  return `From: ${q.from}\nSubject: ${q.subject}\n\n${q.body}`;
}

export function LeasingProvider({ children }: { children: ReactNode }) {
  const today = useMemo(() => todayInNewYork(), []);
  // The inbox starts empty and fills from pasted emails. Suites come from the portfolio's rent rolls.
  const [records, setRecords] = useState<Record<string, Record_>>({});
  const [order, setOrder] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const portfolio = usePortfolioOptional();
  const avail = useMemo(() => availabilities(portfolio?.assets ?? [], today), [portfolio?.assets, today]);
  const recordsRef = useRef(records);
  recordsRef.current = records;
  const wsId = useWorkspaceOptional()?.workspace?.id ?? null;

  // Inquiries sent from the public share page: load them, and check again on focus and every minute.
  useEffect(() => {
    if (!supabase || !wsId) return;
    const db = supabase;
    let live = true;
    const pull = async () => {
      const { data, error } = await db.from('share_inquiries').select('id, created_at, name, company, email, size, timing, suite, message').eq('workspace_id', wsId).order('created_at', { ascending: false }).limit(100);
      if (!live || error || !data) return;
      const fresh = (data as ShareInquiryRow[]).map(inquiryFromShare).filter((q) => !recordsRef.current[q.id]);
      if (!fresh.length) return;
      setRecords((r) => {
        const next = { ...r };
        for (const q of fresh) next[q.id] = { inquiry: q, status: 'idle', replyStatus: 'idle' };
        recordsRef.current = next;
        return next;
      });
      setOrder((o) => {
        const ids = new Set(o);
        const add = fresh.map((q) => q.id).filter((id) => !ids.has(id));
        return [...add, ...o];
      });
    };
    void pull();
    const t = window.setInterval(() => void pull(), 60_000);
    const onFocus = () => void pull();
    window.addEventListener('focus', onFocus);
    return () => {
      live = false;
      window.clearInterval(t);
      window.removeEventListener('focus', onFocus);
    };
  }, [wsId]);

  const patch = useCallback((id: string, p: Partial<Record_>) => {
    setRecords((r) => (r[id] ? { ...r, [id]: { ...r[id], ...p } } : r));
  }, []);

  const views = useMemo<InquiryView[]>(
    () =>
      order
        .map((id) => records[id])
        .filter(Boolean)
        .map((rec) => {
          const ex = rec.analysis?.extraction;
          const matches = ex && !ex.isSpam ? matchSuites(requirementOf(ex), avail.suites, avail.buildings) : [];
          const score = ex ? scoreLead(ex, matches, today) : null;
          const routing = score ? routeLead(score.band) : null;
          return { ...rec, matches, score, routing, stage: stageOf(score?.band ?? null, !!rec.sentAt) };
        }),
    [records, order, today, avail],
  );

  const analyze = useCallback(
    async (id: string) => {
      const rec = recordsRef.current[id];
      if (!rec || rec.status === 'working') return;
      patch(id, { status: 'working', error: undefined });
      try {
        const res = await askAI({ task: 'extractInquiry', input: { id, text: inquiryText(rec.inquiry) } });
        patch(id, { status: 'idle', analysis: { extraction: res.data, meta: { mode: res.mode, note: res.note } } });
      } catch (err) {
        patch(id, { status: 'error', error: err instanceof AIUnavailableError ? err.message : 'Could not read this inquiry.' });
      }
    },
    [patch],
  );

  const analyzeAll = useCallback(async () => {
    const pending = Object.values(recordsRef.current).filter((r) => !r.analysis && r.status !== 'working');
    const queue = [...pending];
    const worker = async () => {
      while (queue.length) {
        const next = queue.shift();
        if (next) await analyze(next.inquiry.id);
      }
    };
    await Promise.all([worker(), worker()]);
  }, [analyze]);

  const draftReply = useCallback(
    async (id: string) => {
      const view = views.find((v) => v.inquiry.id === id);
      const ex = view?.analysis?.extraction;
      if (!view || !ex || ex.isSpam || view.replyStatus === 'working') return;
      const slots = tourSlots(today);
      const lang = ex.language.code || 'en';
      const top = view.matches.slice(0, 3);
      const input: ReplyInput = {
        inquiryId: id,
        inquiryText: inquiryText(view.inquiry),
        languageCode: lang,
        languageName: ex.language.name,
        contactName: ex.contactName.value,
        company: ex.company.value,
        routing: view.score?.band === 'hot' ? 'hot' : view.score?.band === 'warm' ? 'warm' : 'cold',
        suites: top.map(describeSuite),
        suitesLocal: top.map((m) => describeSuiteIn(m, lang)),
        tourSlotsEnglish: slots.map((s) => formatSlot(s, 'en-US')),
        tourSlotsLocal: slots.map((s) => formatSlot(s, lang)),
        missingInfo: missingInfo(ex),
        senderName: SENDER_NAME,
      };
      patch(id, { replyStatus: 'working', replyError: undefined });
      try {
        const res = await askAI({ task: 'draftReply', input });
        patch(id, {
          replyStatus: 'idle',
          reply: {
            draft: res.data,
            text: res.data.reply,
            meta: { mode: res.mode, note: res.note },
            grounding: checkNumbersGrounded(`${res.data.reply}\n${res.data.replyEnglish}`, input),
          },
        });
      } catch (err) {
        patch(id, { replyStatus: 'error', replyError: err instanceof AIUnavailableError ? err.message : 'Could not draft a reply.' });
      }
    },
    [views, today, patch],
  );

  const setReplyText = useCallback(
    (id: string, text: string) => {
      setRecords((r) => (r[id]?.reply ? { ...r, [id]: { ...r[id], reply: { ...r[id].reply!, text } } } : r));
    },
    [],
  );

  const approveSend = useCallback((id: string) => patch(id, { sentAt: new Date().toISOString() }), [patch]);
  const archive = useCallback(
    (id: string) => {
      patch(id, { archived: true });
      // A share-page inquiry is stored in the workspace: archiving clears it there too.
      if (id.startsWith('share-') && supabase && wsId) void supabase.from('share_inquiries').delete().eq('workspace_id', wsId).eq('id', id.slice(6));
    },
    [patch, wsId],
  );

  const counter = useRef(0);
  const addCustom = useCallback(
    (text: string) => {
      counter.current += 1;
      const id = `custom-${counter.current}`;
      const firstLine = text.trim().split('\n')[0].slice(0, 70);
      const inquiry: Inquiry = {
        id,
        channel: 'Pasted email',
        from: 'Pasted into SubNest',
        receivedAt: new Date().toISOString(),
        subject: firstLine || 'Inquiry',
        body: text.trim(),
        custom: true,
      };
      setRecords((r) => ({ ...r, [id]: { inquiry, status: 'idle', replyStatus: 'idle' } }));
      setOrder((o) => [id, ...o]);
      setSelectedId(id);
      recordsRef.current = { ...recordsRef.current, [id]: { inquiry, status: 'idle', replyStatus: 'idle' } };
      void analyze(id);
      return id;
    },
    [analyze],
  );

  const value: LeasingContextValue = {
    today,
    suites: avail.suites,
    buildings: avail.buildings,
    views,
    selectedId,
    select: setSelectedId,
    analyze,
    analyzeAll,
    draftReply,
    setReplyText,
    approveSend,
    archive,
    addCustom,
  };
  return <LeasingContext.Provider value={value}>{children}</LeasingContext.Provider>;
}

export function useLeasing(): LeasingContextValue {
  const ctx = useContext(LeasingContext);
  if (!ctx) throw new Error('useLeasing must be used inside LeasingProvider');
  return ctx;
}
