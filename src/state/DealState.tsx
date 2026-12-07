import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { FieldKey, FieldValue, FinancingInputs, MemoExtraction, RentRollRow } from '../../shared/types';
import { computeDealMetrics, crossChecks, reviewFlags, type DealMetrics, type ReviewFlags } from '../../shared/deal';
import { buildMemoInput } from '../../shared/memo';
import { analyzeReturns, DEFAULT_RETURNS, type ReturnsAnalysis, type ReturnsAssumptions } from '../../shared/returns';
import { checkNumbersGrounded, type GroundingResult } from '../../shared/grounding';
import { todayInNewYork } from '../../shared/dates';
import { MAX_INPUT_CHARS } from '../../shared/aiContract';
import { askAI, AIUnavailableError } from '../lib/askAI';
import { SAMPLE_MEMO_TEXT } from '../data/sampleMemo';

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
}

const DealContext = createContext<DealContextValue | null>(null);

export const DEFAULT_FINANCING: FinancingInputs = { ltv: 0.6, rate: 0.0625, amortYears: 30 };

export function DealProvider({ children }: { children: ReactNode }) {
  const [sourceText, setSourceText] = useState('');
  const [sourceLabel, setSourceLabel] = useState('');
  const [extraction, setExtraction] = useState<MemoExtraction | null>(null);
  const [extractionMeta, setExtractionMeta] = useState<ResultMeta | null>(null);
  const [extractStatus, setExtractStatus] = useState<Status>('idle');
  const [extractError, setExtractError] = useState<string | null>(null);
  const [financing, setFinancing] = useState<FinancingInputs>(DEFAULT_FINANCING);
  const [returnsAssumptions, setReturnsAssumptions] = useState<ReturnsAssumptions>(DEFAULT_RETURNS);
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
        setExtractStatus('idle');
      } catch (err) {
        setExtractStatus('error');
        setExtractError(
          err instanceof AIUnavailableError ? err.message : 'Something went wrong while reading the document. Try again.',
        );
      }
    },
    [sourceText, setSource],
  );

  const loadSample = useCallback(() => runExtraction(SAMPLE_MEMO_TEXT, 'Sample offering memo (fictional)'), [runExtraction]);

  const updateField = useCallback((key: FieldKey, value: FieldValue | null) => {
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
  }, []);

  const updateRow = useCallback((id: string, patch: Partial<RentRollRow>) => {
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
  }, []);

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
    } catch (err) {
      setMemoStatus('error');
      setMemoError(err instanceof AIUnavailableError ? err.message : 'Could not draft the memo. Try again.');
    }
  }, [extraction, metrics, review, financing, returns]);

  const memoStale = useMemo(() => {
    if (!memo || !extraction || !metrics || !review) return false;
    return JSON.stringify(buildMemoInput(extraction, metrics, financing, review, returns)) !== memo.inputKey;
  }, [memo, extraction, metrics, review, financing, returns]);

  const setMemoText = useCallback((t: string) => {
    setMemo((m) => (m ? { ...m, text: t } : m));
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
  };
  return <DealContext.Provider value={value}>{children}</DealContext.Provider>;
}

export function useDeal(): DealContextValue {
  const ctx = useContext(DealContext);
  if (!ctx) throw new Error('useDeal must be used inside DealProvider');
  return ctx;
}
