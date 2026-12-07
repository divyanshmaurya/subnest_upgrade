// Single-series column chart: thin columns (≤24px) with 4px rounded data-ends, hairline
// gridlines, a hover/focus tooltip per column, and the extreme value labelled on its cap.

import { useState, type ReactNode } from 'react';
import { cx } from './ui';

export interface Column {
  key: string;
  label: string;
  value: number;
  tooltip: ReactNode;
}

const SERIES = '#2e5c8a';

function niceStep(max: number, target = 4): number {
  if (max <= 0) return 1;
  const raw = max / target;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / pow;
  const mult = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return mult * pow;
}

export function ColumnChart({
  columns,
  formatTick,
  formatValue,
  ariaLabel,
  height = 200,
}: {
  columns: Column[];
  formatTick: (n: number) => string;
  formatValue: (n: number) => string;
  ariaLabel: string;
  height?: number;
}) {
  const [active, setActive] = useState<string | null>(null);
  const max = Math.max(0, ...columns.map((c) => c.value));
  const step = niceStep(max);
  const top = Math.max(step, Math.ceil(max / step) * step);
  const ticks: number[] = [];
  for (let v = 0; v <= top + 1e-9; v += step) ticks.push(v);
  const maxKey = columns.reduce<Column | null>((a, c) => (!a || c.value > a.value ? c : a), null)?.key;

  return (
    <div role="group" aria-label={ariaLabel} className="select-none">
      <div className="relative" style={{ height }}>
        {/* gridlines + y ticks */}
        {ticks.map((v) => (
          <div key={v} className="absolute right-0 left-0 flex items-center" style={{ bottom: `${(v / top) * 100}%` }}>
            <span className="w-11 shrink-0 -translate-y-px pr-2 text-right text-[11px] text-slate-500 tabular-nums">{formatTick(v)}</span>
            <span className="h-px flex-1 bg-slate-200" />
          </div>
        ))}
        {/* columns */}
        <div className="absolute top-0 right-0 bottom-0 left-11 flex items-end">
          {columns.map((c) => {
            const pct = top > 0 ? (c.value / top) * 100 : 0;
            const isActive = active === c.key;
            return (
              <button
                key={c.key}
                type="button"
                className="relative flex h-full min-w-0 flex-1 items-end justify-center outline-none"
                onPointerEnter={() => setActive(c.key)}
                onPointerLeave={() => setActive((a) => (a === c.key ? null : a))}
                onFocus={() => setActive(c.key)}
                onBlur={() => setActive((a) => (a === c.key ? null : a))}
                onClick={() => setActive((a) => (a === c.key ? null : c.key))}
                aria-label={`${c.label}: ${formatValue(c.value)}`}
              >
                {c.key === maxKey && c.value > 0 && (
                  <span
                    className="absolute text-[11px] font-medium whitespace-nowrap text-slate-700 tabular-nums"
                    style={{ bottom: `calc(${pct}% + 4px)` }}
                  >
                    {formatValue(c.value)}
                  </span>
                )}
                <span
                  className={cx('block w-[60%] max-w-[24px] rounded-t-[4px] transition-[filter]', isActive && 'brightness-110')}
                  style={{ height: `${pct}%`, minHeight: c.value > 0 ? 2 : 0, background: SERIES }}
                />
                {isActive && (
                  <span
                    role="tooltip"
                    className="pointer-events-none absolute z-20 w-max max-w-[220px] -translate-x-1/2 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-left text-[12px] text-slate-600 shadow-lg"
                    style={{ bottom: `calc(${Math.min(pct, 70)}% + 22px)`, left: '50%' }}
                  >
                    {c.tooltip}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
      {/* x labels */}
      <div className="ml-11 flex border-t border-slate-300 pt-1.5">
        {columns.map((c) => (
          <span key={c.key} className="min-w-0 flex-1 text-center text-[11px] text-slate-500 tabular-nums">
            {c.label}
          </span>
        ))}
      </div>
    </div>
  );
}
