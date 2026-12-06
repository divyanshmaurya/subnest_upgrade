// Single-series horizontal bars: label on the left, value at the bar tip, thin bars with a
// 4px rounded data-end, square at the baseline. Hover/focus shows a detail line.

import { useState, type ReactNode } from 'react';

const SERIES = '#257de0';

export interface BarRow {
  key: string;
  label: ReactNode;
  value: number;
  display: string;
  detail?: ReactNode;
}

export function BarList({ rows, max, ariaLabel }: { rows: BarRow[]; max?: number; ariaLabel: string }) {
  const [active, setActive] = useState<string | null>(null);
  const top = max ?? Math.max(1e-9, ...rows.map((r) => r.value));
  return (
    <ul aria-label={ariaLabel} className="space-y-2.5">
      {rows.map((r) => {
        const pct = top > 0 ? Math.min(100, (r.value / top) * 100) : 0;
        return (
          <li
            key={r.key}
            tabIndex={r.detail ? 0 : -1}
            onPointerEnter={() => setActive(r.key)}
            onPointerLeave={() => setActive(null)}
            onFocus={() => setActive(r.key)}
            onBlur={() => setActive(null)}
            className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-blue-200"
          >
            <div className="mb-1 flex items-baseline justify-between gap-2 text-[13px]">
              <span className="min-w-0 truncate text-slate-700">{r.label}</span>
              <span className="shrink-0 font-semibold text-slate-900 tabular-nums">{r.display}</span>
            </div>
            <div className="h-2.5 w-full border-l border-slate-300">
              <div
                className="h-full rounded-r-[4px] transition-[filter]"
                style={{ width: `${pct}%`, minWidth: r.value > 0 ? 3 : 0, background: SERIES, filter: active === r.key ? 'brightness(1.12)' : undefined }}
              />
            </div>
            {r.detail && <div className={`mt-1 text-[12px] text-slate-500 ${active === r.key ? '' : 'sr-only'}`}>{r.detail}</div>}
          </li>
        );
      })}
    </ul>
  );
}
