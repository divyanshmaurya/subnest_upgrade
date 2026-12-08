import { useState } from 'react';
import { useDeal } from '../state/DealState';
import { Button, Card, Note, ResultNote } from '../components/ui';
import { MAX_INPUT_CHARS } from '../../shared/aiContract';
import { PdfButton } from './PdfButton';
import { SYNTHETIC_DEALS } from '../data/syntheticDeals';

export function SourcePanel() {
  const d = useDeal();
  const [showText, setShowText] = useState(false);
  const working = d.extractStatus === 'working';
  const hasText = d.sourceText.trim().length > 0;

  return (
    <Card
      title="Offering memo"
      subtitle="Upload a PDF or paste the text of an offering memo or rent roll. The AI extracts each figure with the exact quote it came from."
    >
      <div className="flex flex-wrap items-center gap-2">
        <PdfButton disabled={working} />
        <Button
          variant="ghost"
          onClick={() => setShowText((s) => !s)}
          aria-expanded={showText}
          aria-controls="memo-text"
        >
          {showText ? 'Hide text' : hasText ? 'Show document text' : 'Paste text'}
        </Button>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[12.5px]">
        <span className="text-slate-500">No memo handy? Try a fictional sample:</span>
        <button
          type="button"
          disabled={working}
          onClick={() => void d.loadSample()}
          className="rounded-full px-2.5 py-0.5 font-semibold text-ink-700 ring-1 ring-ink-200 hover:bg-ink-50 disabled:opacity-50"
        >
          The Calloway Building
        </button>
        {SYNTHETIC_DEALS.map((syn) => (
          <button
            key={syn.spec.id}
            type="button"
            disabled={working}
            onClick={() => void d.runExtraction(syn.text, syn.title)}
            className="rounded-full px-2.5 py-0.5 font-semibold text-ink-700 ring-1 ring-ink-200 hover:bg-ink-50 disabled:opacity-50"
          >
            {syn.spec.name}
          </button>
        ))}
      </div>

      {(showText || !d.extraction) && (
        <div className="mt-3">
          <label htmlFor="memo-text" className="mb-1 block text-[13px] font-medium text-slate-700">
            Document text {d.sourceLabel && <span className="font-normal text-slate-500">· {d.sourceLabel}</span>}
          </label>
          <textarea
            id="memo-text"
            value={d.sourceText}
            onChange={(e) => d.setSource(e.target.value, 'Pasted text')}
            placeholder="Paste an offering memo or rent roll here…"
            rows={showText ? 14 : 5}
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-[12px] leading-relaxed text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
          />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12px] text-slate-500 tabular-nums">
              {d.sourceText.length.toLocaleString()} characters
              {d.truncated && ` · only the first ${MAX_INPUT_CHARS.toLocaleString()} are read`}
            </span>
            <Button variant="secondary" size="sm" onClick={() => void d.runExtraction()} loading={working} disabled={!hasText}>
              Extract figures
            </Button>
          </div>
        </div>
      )}

      {d.extraction && !working && (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-slate-600">
          <span>
            Read <span className="font-medium text-slate-800">{d.sourceLabel || 'document'}</span>:{' '}
            {Object.values(d.extraction.fields).filter((f) => f.value != null).length} fields and{' '}
            {d.extraction.rentRoll.length} rent roll rows.
          </span>
          <ResultNote meta={d.extractionMeta} />
        </div>
      )}
      {working && (
        <p className="mt-3 text-[13px] text-slate-600" role="status">
          Extracting figures and source quotes…
        </p>
      )}
      {d.extractError && (
        <Note tone="bad" className="mt-3">
          {d.extractError}
        </Note>
      )}
    </Card>
  );
}
