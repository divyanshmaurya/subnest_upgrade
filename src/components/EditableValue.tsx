import { useEffect, useState } from 'react';
import { toNumber } from '../../shared/normalize';
import { cx } from './ui';

type Kind = 'text' | 'number' | 'date';

/**
 * An input that commits on blur or Enter. Numbers display with thousands separators and
 * accept "$118,000,000", "118M" or "95%".
 */
export function EditableValue({
  value,
  kind,
  onCommit,
  ariaLabel,
  className,
  prefix,
  suffix,
  decimals = 0,
  flagged,
}: {
  value: string | number | null;
  kind: Kind;
  onCommit: (v: string | number | null) => void;
  ariaLabel: string;
  className?: string;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  flagged?: boolean;
}) {
  const display = (v: string | number | null) => {
    if (v == null) return '';
    if (kind === 'number' && typeof v === 'number')
      return v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: Math.max(decimals, 2) });
    return String(v);
  };
  const [draft, setDraft] = useState(display(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setDraft(display(value));
  }, [value, focused]);

  const commit = () => {
    setFocused(false);
    let next: string | number | null;
    if (kind === 'number') next = toNumber(draft);
    else next = draft.trim() === '' ? null : draft.trim();
    const same = next === value || (next == null && value == null);
    if (!same) onCommit(next);
    else setDraft(display(value));
  };

  return (
    <div
      className={cx(
        'flex h-8 items-center rounded-md border bg-white text-[13px] focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-100',
        flagged ? 'border-amber-300' : 'border-slate-200 hover:border-slate-300',
        className,
      )}
    >
      {prefix && <span className="pl-2 text-slate-400">{prefix}</span>}
      <input
        aria-label={ariaLabel}
        type={kind === 'date' ? 'date' : 'text'}
        inputMode={kind === 'number' ? 'decimal' : undefined}
        value={draft}
        onFocus={() => setFocused(true)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') {
            setDraft(display(value));
            (e.target as HTMLInputElement).blur();
          }
        }}
        className={cx(
          'h-full w-full min-w-0 bg-transparent px-2 text-slate-900 outline-none',
          kind === 'number' && 'text-right tabular-nums',
        )}
      />
      {suffix && <span className="pr-2 text-slate-400">{suffix}</span>}
    </div>
  );
}
