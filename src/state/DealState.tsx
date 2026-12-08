import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import type { FieldKey, FieldValue, FinancingInputs, MemoExtraction, RentRollRow } from '../../shared/types';
import { computeDealMetrics, crossChecks, reviewFlags, type DealMetrics, type ReviewFlags } from '../../shared/deal';
import { buildMemoInput } from '../../shared/memo';
import { analyzeReturns, DEFAULT_RETURNS, type ReturnsAnalysis, type ReturnsAssumptions } from '../../shared/returns';
import { checkNumbersGrounded, type GroundingResult } from '../../shared/grounding';
import { todayInNewYork } from '../../shared/dates';
import { MAX_INPUT_CHARS } from '../../shared/aiContract';
import { askAI, AIUnavailableError } from '../lib/askAI';
import { SAMPLE_MEMO_TEXT } from '../data/sampleMemo';
import { useWorkspace, type DealDocument } from './Workspace';
import { FIELD_DEFS } from '../../shared/types';
import { strField } from '../../shared/deal';
import { fmtPct } from '../../shared/format';

export interface ResultMeta {
  mode: 'live' | 'fallback';
  note?: string;
}

export interface MemoDraft {
  text: string;
  inputKey: string;
  meta: ResultMeta;
  grounding: GroundingResult;
}

type Status = 'idle' | 'working' | 'error';

interface DealContextValue {
  sourceText: string;
  sourceLabel: string;
  setSource: (text: string, label: string) => void;
  truncated: boolean;
  extraction: MemoExtraction | null;
  extractionMeta: ResultMeta | null;
  extractStatus: Status;
  extractError: string | null;
  runExtraction: (text?: string, label?: string) => Promise<void>;
  loadSample: () => Promise<void>;
  updateField: (key: FieldKey, value: FieldValue | null) => void;
  updateRow: (id: string, patch: Partial<RentRollRow>) => void;
  financing: FinancingInputs;
  setFinancing: (f: FinancingInputs) => void;
  metrics: DealMetrics | null;
  returnsAssumptions: ReturnsAssumptions;
  setReturnsAssumptions: (a: ReturnsAssumptions) => void;
  returns: ReturnsAnalysis | { error: string } | null;
  review: ReviewFlags | null;
  memo: MemoDraft | null;
  memoStatus: Status;
  memoError: string | null;
  memoStale: boolean;
  draftMemo: () => Promise<void>;
  setMemoText: (t: string) => void;
  /** Snapshot of the current underwriting, saved with the pipeline deal. */
  snapshot: () => DealDocument | null;
  /** Reopen a saved underwriting without calling the AI again. */
  restore: (doc: DealDocument) => void;
}

const DealContext = createContext<DealContextValue | null>(null);

export const DEFAULT_FINANCING: FinancingInputs = { ltv: 0.6, rate: 0.0625, amortYears: 30 };

export function DealProvider({ children }: { children: ReactNode }) {
  const ws = useWorkspace();
  const { log } = ws;
  const [sourceText, setSourceText] = useState('');
  const [sourceLabel, setSourceLabel] = useState('');
  const [extraction, setExtraction] = useState<MemoExtraction | null>(null);
  const [extractionMeta, setExtractionMeta] = useState<ResultMeta | null>(null);
  const [extractStatus, setExtractStatus] = useState<Status>('idle');
  const [extractError, setExtractError] = useState<string | null>(null);
  const [financing, setFinancingRaw] = useState<FinancingInputs>(DEFAULT_FINANCING);
  const [returnsAssumptions, setReturnsRaw] = useState<ReturnsAssumptions>(DEFAULT_RETURNS);
  const [memo, setMemo] = useState<MemoDraft | null>(null);
  const [memoStatus, setMemoStatus] = useState<Status>('idle');
  const [memoError, setMemoError] = useState<string | null>(null);

  const setSource = useCallback((text: string, label: string) => {
    setSourceText(text);
    setSourceLabel(label);
  }, []);

  const runExtraction = useCallback(
    async (text?: string, label?: string) => {
      const doc = (text ?? sourceText).trim();
      if (!doc) {
        setExtractError('Paste some text, upload a PDF or load the sample memo first.');
        setExtractStatus('error');
        return;
      }
      if (text !== undefined) setSource(text, label ?? 'Pasted text');
      setExtractStatus('working');
      setExtractError(null);
      setMemo(null);
      try {
        const res = await askAI({ task: 'extractMemo', input: { text: doc.slice(0, MAX_INPUT_CHARS - 200) } });
        setExtraction(res.data);
        setExtractionMeta({ mode: res.mode, note: res.note });
        log(
          'deal',
          'Extracted offering memo',
          strField(res.data.fields.propertyName) ?? 'Untitled deal',
          `${res.data.rentRoll.length} rent roll rows from ${label ?? sourceLabel ?? 'document'} (${res.mode === 'live' ? 'AI' : 'built-in result'})`,
        );
        setExtractStatus('idle');
      } catch (err) {
        setExtractStatus('error');
        setExtractError(
          err instanceof AIUnavailableError ? err.message : 'Something went wrong while reading the document. Try again.',
        );
      }
    },
    [sourceText, setSource, sourceLabel, log],
  );

  const loadSample = useCallback(() => runExtraction(SAMPLE_MEMO_TEXT, 'Sample offering memo (fictional)'), [runExtraction]);

  const exRef = useRef(extraction);
  exRef.current = extraction;
  const dealName = () => strField(exRef.current?.fields.propertyName) ?? 'Untitled deal';

  const updateField = useCallback((key: FieldKey, value: FieldValue | null) => {
    const prevVal = exRef.current?.fields[key]?.value;
    const label = FIELD_DEFS.find((f) => f.key === key)?.label ?? key;
    log('deal', 'Edited field', dealName(), `${label}: ${prevVal ?? '—'} → ${value ?? '—'}`, { coalesce: true });
    setExtraction((ex) => {
      if (!ex) return ex;
      const prev = ex.fields[key];
      return {
        ...ex,
        fields: {
          ...ex.fields,
          [key]: { ...prev, value, edited: true, originalValue: prev.edited ? prev.originalValue : prev.value },
        },
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [log]);

  const updateRow = useCallback((id: string, patch: Partial<RentRollRow>) => {
    const row = exRef.current?.rentRoll.find((r) => r.id === id);
    log('deal', 'Edited rent roll', dealName(), `Suite ${row?.suite ?? id}: ${Object.keys(patch).join(', ')} changed`, { coalesce: true });
    setExtraction((ex) => {
      if (!ex) return ex;
      return {
        ...ex,
        rentRoll: ex.rentRoll.map((r) => {
          if (r.id !== id) return r;
          const next = { ...r, ...patch, edited: true };
          if (patch.tenant !== undefined) next.vacant = /^vacant$/i.test(patch.tenant.trim());
          return next;
        }),
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [log]);

  const setFinancing = useCallback(
    (f: FinancingInputs) => {
      setFinancingRaw(f);
      log('deal', 'Changed financing', dealName(), `${fmtPct(f.ltv, 0)} LTV, ${fmtPct(f.rate)} rate, ${f.amortYears ? `${f.amortYears}-year amortization` : 'interest-only'}`, { coalesce: true });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [log],
  );

  const setReturnsAssumptions = useCallback(
    (a: ReturnsAssumptions) => {
      setReturnsRaw(a);
      log('deal', 'Changed returns assumptions', dealName(), `${a.holdYears}-year hold, ${fmtPct(a.renewalProb, 0)} renewal, ${a.downtimeMonths} months downtime`, { coalesce: true });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [log],
  );

  const asOfFallback = useMemo(() => todayInNewYork(), []);
  const metrics = useMemo(
    () => (extraction ? computeDealMetrics(extraction, financing, asOfFallback) : null),
    [extraction, financing, asOfFallback],
  );
  const returns = useMemo(
    () => (extraction && metrics ? analyzeReturns(extraction, metrics.asOf, financing, returnsAssumptions) : null),
    [extraction, metrics, financing, returnsAssumptions],
  );
  const review = useMemo(
    () => (extraction ? reviewFlags(extraction, metrics?.checks ?? crossChecks(extraction), sourceText) : null),
    [extraction, metrics, sourceText],
  );

  const draftMemo = useCallback(async () => {
    if (!extraction || !metrics || !review) return;
    const input = buildMemoInput(extraction, metrics, financing, review, returns);
    setMemoStatus('working');
    setMemoError(null);
    try {
      const res = await askAI({ task: 'draftMemo', input });
      setMemo({
        text: res.data.memo,
        inputKey: JSON.stringify(input),
        meta: { mode: res.mode, note: res.note },
        grounding: checkNumbersGrounded(res.data.memo, input),
      });
      setMemoStatus('idle');
      log('memo', 'Drafted investment memo', strField(extraction.fields.propertyName) ?? 'Untitled deal', `${res.mode === 'live' ? 'AI draft' : 'Built-in draft'}; numbers checked against computed metrics`);
    } catch (err) {
      setMemoStatus('error');
      setMemoError(err instanceof AIUnavailableError ? err.message : 'Could not draft the memo. Try again.');
    }
  }, [extraction, metrics, review, financing, returns, log]);

  const memoStale = useMemo(() => {
    if (!memo || !extraction || !metrics || !review) return false;
    return JSON.stringify(buildMemoInput(extraction, metrics, financing, review, returns)) !== memo.inputKey;
  }, [memo, extraction, metrics, review, financing, returns]);

  const setMemoText = useCallback(
    (t: string) => {
      setMemo((m) => (m ? { ...m, text: t } : m));
      log('memo', 'Edited memo text', dealName(), `${t.length.toLocaleString('en-US')} characters`, { coalesce: true });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [log],
  );

  const snapshot = useCallback((): DealDocument | null => {
    if (!extraction) return null;
    return { v: 1, sourceText, sourceLabel, extraction, financing, returnsAssumptions, memo };
  }, [extraction, sourceText, sourceLabel, financing, returnsAssumptions, memo]);

  const restore = useCallback((doc: DealDocument) => {
    setSourceText(doc.sourceText);
    setSourceLabel(doc.sourceLabel);
    setExtraction(doc.extraction as MemoExtraction);
    setExtractionMeta({ mode: 'live', note: 'Saved underwriting' });
    setFinancingRaw((doc.financing as FinancingInputs) ?? DEFAULT_FINANCING);
    setReturnsRaw((doc.returnsAssumptions as ReturnsAssumptions) ?? DEFAULT_RETURNS);
    setMemo((doc.memo as MemoDraft | null) ?? null);
    setExtractStatus('idle');
    setExtractError(null);
    setMemoStatus('idle');
    setMemoError(null);
  }, []);

  const value: DealContextValue = {
    sourceText,
    sourceLabel,
    setSource,
    truncated: sourceText.length > MAX_INPUT_CHARS - 200,
    extraction,
    extractionMeta,
    extractStatus,
    extractError,
    runExtraction,
    loadSample,
    updateField,
    updateRow,
    financing,
    setFinancing,
    metrics,
    returnsAssumptions,
    setReturnsAssumptions,
    returns,
    review,
    memo,
    memoStatus,
    memoError,
    memoStale,
    draftMemo,
    setMemoText,
    snapshot,
    restore,
  };
  return <DealContext.Provider value={value}>{children}</DealContext.Provider>;
}

export function useDeal(): DealContextValue {
  const ctx = useContext(DealContext);
  if (!ctx) throw new Error('useDeal must be used inside DealProvider');
  return ctx;
}
