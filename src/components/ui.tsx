import type { ButtonHTMLAttributes, ReactNode } from 'react';

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

export function Card({
  title,
  subtitle,
  actions,
  children,
  className,
  bodyClassName,
  id,
}: {
  id?: string;
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section id={id} className={cx('scroll-mt-20 rounded-xl bg-white shadow-[0_1px_2px_rgba(28,26,23,0.04)] ring-1 ring-slate-200', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b border-slate-100 px-4 py-3.5 sm:px-5">
          <div className="min-w-0">
            {title && <h3 className="text-[14.5px] font-bold tracking-[-0.01em] text-slate-900">{title}</h3>}
            {subtitle && <p className="mt-0.5 text-[12.5px] leading-snug text-slate-500">{subtitle}</p>}
          </div>
          {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cx('px-4 py-4 sm:px-5', bodyClassName)}>{children}</div>
    </section>
  );
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'success';

export function Button({
  variant = 'secondary',
  size = 'md',
  className,
  loading,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md'; loading?: boolean }) {
  const styles: Record<Variant, string> = {
    primary: 'bg-ink-800 text-white shadow-[0_1px_2px_rgba(13,32,26,0.25)] hover:bg-ink-900 disabled:bg-ink-300',
    secondary: 'bg-white text-slate-700 ring-1 ring-slate-300 ring-inset hover:bg-slate-50 hover:text-slate-900 disabled:text-slate-400',
    ghost: 'text-slate-700 hover:bg-slate-100 disabled:text-slate-400',
    success: 'bg-emerald-700 text-white hover:bg-emerald-800 disabled:bg-emerald-300',
  };
  return (
    <button
      type="button"
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-lg font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-600 disabled:cursor-not-allowed',
        size === 'sm' ? 'h-8 px-3 text-[13px]' : 'h-9 px-3.5 text-[13.5px]',
        styles[variant],
        className,
      )}
      {...rest}
      disabled={rest.disabled || loading}
    >
      {loading && <Spinner />}
      {children}
    </button>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <svg className={cx('h-4 w-4 animate-spin', className)} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export type Tone = 'neutral' | 'ok' | 'warn' | 'bad' | 'info' | 'brand';

const TONES: Record<Tone, string> = {
  neutral: 'bg-slate-100 text-slate-700 ring-slate-200',
  ok: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  warn: 'bg-amber-50 text-amber-900 ring-amber-200',
  bad: 'bg-rose-50 text-rose-800 ring-rose-200',
  info: 'bg-blue-50 text-blue-800 ring-blue-200',
  brand: 'bg-ink-700 text-white ring-ink-700',
};

export function Badge({ tone = 'neutral', children, className, title }: { tone?: Tone; children: ReactNode; className?: string; title?: string }) {
  return (
    <span
      title={title}
      className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11.5px] leading-4 font-medium ring-1 ring-inset', TONES[tone], className)}
    >
      {children}
    </span>
  );
}

/** Status marks always pair color with an icon and a label. */
export function StatusIcon({ tone }: { tone: 'ok' | 'warn' | 'bad' }) {
  if (tone === 'ok')
    return (
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden="true">
        <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden="true">
      <path d="M8 2.5l6 11H2l6-11z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M8 6.5v3.2M8 11.6v.1" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function NeedsReview({ reasons }: { reasons: string[] }) {
  return (
    <Badge tone="warn" title={reasons.join('\n')}>
      <StatusIcon tone="warn" />
      Needs review
    </Badge>
  );
}

export function Note({ tone = 'neutral', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  const map: Record<Tone, string> = {
    neutral: 'border-slate-200 bg-slate-50 text-slate-700',
    ok: 'border-emerald-200 bg-emerald-50 text-emerald-900',
    warn: 'border-amber-200 bg-amber-50 text-amber-900',
    bad: 'border-rose-200 bg-rose-50 text-rose-900',
    info: 'border-blue-200 bg-blue-50 text-blue-900',
    brand: 'border-ink-700 bg-ink-700 text-white',
  };
  return <div className={cx('rounded-md border px-3 py-2 text-[13px] leading-relaxed', map[tone], className)}>{children}</div>;
}

/** Small "AI unavailable — showing the built-in result" style note under AI results. */
export function ResultNote({ meta }: { meta: { mode: 'live' | 'fallback'; note?: string } | null }) {
  if (!meta) return null;
  if (meta.mode === 'live')
    return (
      <span className="inline-flex items-center gap-1.5 text-[12px] text-slate-500">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" aria-hidden="true" /> AI result
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px] text-amber-800">
      <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true" /> {meta.note ?? 'AI unavailable: nothing was generated'}
    </span>
  );
}

export function Stat({ label, children, sub }: { label: string; children: ReactNode; sub?: ReactNode }) {
  return (
    <div className="min-w-0 rounded-lg bg-white px-3 py-2.5 ring-1 ring-slate-200">
      <div className="truncate text-[11px] font-medium tracking-[0.06em] text-slate-500 uppercase">{label}</div>
      <div className="tnum mt-0.5 text-lg font-semibold text-slate-900">{children}</div>
      {sub && <div className="mt-0.5 text-[12px] text-slate-500">{sub}</div>}
    </div>
  );
}

/** Small uppercase label above a heading. */
export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cx('text-[11px] font-bold tracking-[0.14em] text-brass-600 uppercase', className)}>{children}</div>
  );
}

/** Title block at the top of each section. */
export function PageHeader({ eyebrow, title, description, actions }: { eyebrow?: ReactNode; title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 pb-1">
      <div className="min-w-0 max-w-3xl">
        {eyebrow && <Eyebrow className="mb-1.5">{eyebrow}</Eyebrow>}
        <h2 className="font-serif text-[28px] leading-[1.12] font-medium tracking-[-0.015em] text-slate-900 sm:text-[32px]">{title}</h2>
        {description && <p className="mt-1.5 text-[14px] leading-relaxed text-slate-600">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
