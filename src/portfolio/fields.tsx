import { useEffect, useState, type ReactNode } from 'react';
import { toNumber } from '../../shared/normalize';
import { cx } from '../components/ui';

export const inputCls =
  'h-9 w-full min-w-0 rounded-lg bg-white px-2.5 text-[13.5px] text-slate-900 ring-1 ring-slate-300 ring-inset placeholder:text-slate-400 focus:ring-2 focus:ring-ink-600 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500';

export function Field({ label, children, hint, className }: { label: string; children: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <label className={cx('block min-w-0', className)}>
      <span className="mb-1 block text-[11.5px] font-medium text-slate-600">{label}</span>
      {children}
      {hint && <span className="mt-0.5 block text-[11px] text-slate-500">{hint}</span>}
    </label>
  );
}

/**
 * A number box that keeps what the person types and reports a number (or null) when they leave
 * the box. `scale` turns a percent typed as 6.5 into 0.065.
 */
export function NumInput({
  value,
  onChange,
  ariaLabel,
  placeholder,
  scale = 1,
  className,
  disabled,
}: {
  value: number | null | undefined;
  onChange: (v: number | null) => void;
  ariaLabel?: string;
  placeholder?: string;
  scale?: number;
  className?: string;
  disabled?: boolean;
}) {
  const show = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? '' : String(Math.round((v / scale) * 1e6) / 1e6));
  const [text, setText] = useState(show(value));
  useEffect(() => setText(show(value)), [value]);
  const commit = () => {
    const n = toNumber(text.replace(/%$/, ''));
    const next = n == null ? null : n * scale;
    if (next !== (value ?? null)) onChange(next);
    setText(show(next));
  };
  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      placeholder={placeholder}
      disabled={disabled}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      className={cx(inputCls, 'tnum', className)}
    />
  );
}

export function TextInput({ value, onChange, ariaLabel, placeholder, className, type = 'text' }: { value: string; onChange: (v: string) => void; ariaLabel?: string; placeholder?: string; className?: string; type?: 'text' | 'date' }) {
  return <input type={type} aria-label={ariaLabel} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} className={cx(inputCls, className)} />;
}

/** An empty state that says what to add. */
export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white/60 px-4 py-6 text-center">
      <p className="text-[14px] font-semibold text-slate-800">{title}</p>
      {children && <div className="mx-auto mt-1 max-w-xl text-[13px] leading-relaxed text-slate-600">{children}</div>}
      {action && <div className="mt-3 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

export function WorkspaceDataBadge() {
  return (
    <span title="Entered or imported by your team; stored in your workspace" className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[11.5px] font-medium text-slate-700 ring-1 ring-slate-200 ring-inset">
      Workspace data
    </span>
  );
}
