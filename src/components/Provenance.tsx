// Every number in the app can say where it came from: an exact source quote or a formula.
// Hover on desktop, tap on touch; Escape or a tap elsewhere closes it.

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Confidence } from '../../shared/types';
import { cx } from './ui';

export type Provenance =
  | {
      kind: 'quote';
      label: string;
      quote: string;
      confidence?: Confidence;
      /** Was the quote found verbatim in the document? */
      found?: boolean;
      note?: string;
      editedFrom?: string;
    }
  | { kind: 'formula'; label: string; formula: string; calc?: string }
  | { kind: 'text'; label: string; text: string };

let closeOthers: ((id: string) => void)[] = [];

export function Num({ prov, children, className }: { prov: Provenance; children: ReactNode; className?: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const hoverTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    const fn = (other: string) => {
      if (other !== id) {
        setOpen(false);
        setPinned(false);
      }
    };
    closeOthers.push(fn);
    return () => {
      closeOthers = closeOthers.filter((f) => f !== fn);
    };
  }, [id]);

  const show = useCallback(() => {
    closeOthers.forEach((f) => f(id));
    setOpen(true);
  }, [id]);

  const close = useCallback(() => {
    setOpen(false);
    setPinned(false);
  }, []);

  return (
    <>
      <button
        ref={anchor}
        type="button"
        aria-expanded={open}
        aria-describedby={open ? `${id}-pop` : undefined}
        className={cx(
          'cursor-help rounded-sm text-left underline decoration-slate-400 decoration-dotted underline-offset-[3px] hover:decoration-slate-700 focus-visible:outline-2 focus-visible:outline-blue-600',
          className,
        )}
        onPointerEnter={(e) => {
          if (e.pointerType !== 'mouse') return;
          window.clearTimeout(hoverTimer.current);
          hoverTimer.current = window.setTimeout(show, 120);
        }}
        onPointerLeave={(e) => {
          if (e.pointerType !== 'mouse') return;
          window.clearTimeout(hoverTimer.current);
          if (!pinned) hoverTimer.current = window.setTimeout(() => setOpen(false), 180);
        }}
        onClick={() => {
          if (open && pinned) close();
          else {
            show();
            setPinned(true);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') close();
        }}
      >
        {children}
      </button>
      {open && (
        <Popover
          id={`${id}-pop`}
          anchor={anchor.current}
          prov={prov}
          onClose={close}
          onEnter={() => window.clearTimeout(hoverTimer.current)}
          onLeave={() => {
            if (!pinned) hoverTimer.current = window.setTimeout(() => setOpen(false), 180);
          }}
        />
      )}
    </>
  );
}

function Popover({
  id,
  anchor,
  prov,
  onClose,
  onEnter,
  onLeave,
}: {
  id: string;
  anchor: HTMLElement | null;
  prov: Provenance;
  onClose: () => void;
  onEnter: () => void;
  onLeave: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);

  useLayoutEffect(() => {
    if (!anchor || !ref.current) return;
    const r = anchor.getBoundingClientRect();
    const vw = window.innerWidth;
    const width = Math.min(340, vw - 16);
    const h = ref.current.offsetHeight;
    let left = r.left + r.width / 2 - width / 2;
    left = Math.max(8, Math.min(left, vw - width - 8));
    const below = r.bottom + 8;
    const top = below + h > window.innerHeight - 8 && r.top - h - 8 > 8 ? r.top - h - 8 : below;
    setPos({ top, left, width });
  }, [anchor]);

  useEffect(() => {
    const onDoc = (e: PointerEvent) => {
      if (ref.current?.contains(e.target as Node) || anchor?.contains(e.target as Node)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const onScroll = () => onClose();
    document.addEventListener('pointerdown', onDoc);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    window.addEventListener('resize', onScroll);
    return () => {
      document.removeEventListener('pointerdown', onDoc);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, { capture: true });
      window.removeEventListener('resize', onScroll);
    };
  }, [anchor, onClose]);

  return createPortal(
    <div
      ref={ref}
      id={id}
      role="tooltip"
      onPointerEnter={onEnter}
      onPointerLeave={onLeave}
      style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, width: pos?.width ?? 320 }}
      className="fixed z-50 rounded-lg border border-slate-200 bg-white p-3 text-left text-[13px] leading-snug text-slate-700 shadow-lg"
    >
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="font-semibold text-slate-900">{prov.label}</span>
        <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
          {prov.kind === 'quote' ? 'Source quote' : prov.kind === 'formula' ? 'Calculated' : 'Source'}
        </span>
      </div>
      {prov.kind === 'quote' && (
        <>
          {prov.quote ? (
            <blockquote className="border-l-2 border-slate-300 pl-2 font-mono text-[12px] break-words text-slate-800">“{prov.quote}”</blockquote>
          ) : (
            <p className="text-slate-500">No quote returned for this value.</p>
          )}
          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[12px]">
            {prov.confidence && (
              <span className={prov.confidence === 'high' ? 'text-emerald-800' : 'text-amber-800'}>
                Confidence: {prov.confidence}
              </span>
            )}
            {prov.found !== undefined && (
              <span className={prov.found ? 'text-emerald-800' : 'text-rose-700'}>
                {prov.found ? '✓ Found verbatim in the document' : '⚠ Not found in the document'}
              </span>
            )}
          </div>
          {prov.note && <p className="mt-1.5 text-[12px] text-amber-900">{prov.note}</p>}
          {prov.editedFrom !== undefined && (
            <p className="mt-1.5 text-[12px] text-blue-800">Edited by you. Extracted value was {prov.editedFrom}.</p>
          )}
        </>
      )}
      {prov.kind === 'formula' && (
        <>
          <p>{prov.formula}</p>
          {prov.calc && <p className="mt-1.5 rounded bg-slate-50 px-2 py-1 font-mono text-[12px] break-words text-slate-800">{prov.calc}</p>}
          <p className="mt-1.5 text-[11px] text-slate-500">Computed in TypeScript, not by the AI.</p>
        </>
      )}
      {prov.kind === 'text' && <p>{prov.text}</p>}
    </div>,
    document.body,
  );
}
