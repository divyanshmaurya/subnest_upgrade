import { useEffect, useRef } from 'react';
import { Eyebrow } from './ui';

export const SAFEGUARDS = [
  {
    title: 'The AI extracts, with source quotes',
    short: 'Every figure carries the exact sentence or table row it came from, and the app checks that the quote is really in the document.',
    body: 'Every figure the model pulls from a document comes with the exact sentence or table row it came from and a confidence level. The app checks that each quote really appears in the document.',
  },
  {
    title: 'The code calculates',
    short: 'Cap rate, WALT, rollover, DSCR, target scores, the conversion screen and suite matches are tested TypeScript functions. The model never does arithmetic.',
    body: 'Cap rates, WALT, rollover, DSCR, lead scores and suite matches are computed by tested TypeScript functions, never by the model. Hover or tap any number to see its formula or source.',
  },
  {
    title: 'A person approves',
    short: 'Mismatches and low-confidence values are flagged “Needs review” and stay editable. Replies are drafts until someone approves them.',
    body: 'Mismatches and low-confidence values are marked “Needs review” and are editable. Replies to tenants are drafts: “Approve & send” only marks them sent here, and no email ever leaves the app.',
  },
];

/** "How it works" as a side drawer: the three safeguards. */
export function HowItWorks({ open, onClose }: { open: boolean; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-ink-950/45" onClick={onClose} aria-hidden="true" />
      <section
        id="how-it-works"
        role="dialog"
        aria-modal="true"
        aria-labelledby="how-title"
        className="absolute inset-y-0 right-0 flex w-full max-w-[440px] flex-col bg-white shadow-[-24px_0_48px_-16px_rgba(13,32,26,0.35)]"
      >
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 pt-6 pb-5">
          <div>
            <Eyebrow>How it works</Eyebrow>
            <h2 id="how-title" className="mt-1.5 font-serif text-[24px] leading-tight font-medium text-slate-900">
              Three safeguards
            </h2>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-slate-600">
              The model reads documents and writes sentences. It never does the math, and nothing goes out without a person.
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-mt-1 -mr-2 rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        </header>
        <ol className="flex-1 overflow-y-auto px-6 py-6">
          {SAFEGUARDS.map((s, i) => (
            <li key={s.title} className="relative flex gap-4 pb-7 last:pb-0">
              {i < SAFEGUARDS.length - 1 && <span className="absolute top-9 bottom-1 left-[15px] w-px bg-slate-200" aria-hidden="true" />}
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-brass-300 bg-brass-50 font-serif text-[15px] font-semibold text-brass-700">
                {i + 1}
              </span>
              <div className="pt-1">
                <h3 className="text-[15px] font-semibold text-slate-900">{s.title}</h3>
                <p className="mt-1 text-[13.5px] leading-relaxed text-slate-600">{s.body}</p>
              </div>
            </li>
          ))}
        </ol>
        <footer className="border-t border-slate-200 bg-slate-50 px-6 py-4 text-[12px] leading-relaxed text-slate-500">
          Public records are shown as published, with their source and the date they were checked. Not investment advice.
        </footer>
      </section>
    </div>
  );
}
