// Tiny, safe renderer for the memo/answer format: "# ", "## ", "- " bullets, "**bold**".
// Everything renders as React text nodes (no HTML injection).

import type { ReactNode } from 'react';

function inline(text: string, key: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((p, i) =>
    p.startsWith('**') && p.endsWith('**') && p.length > 4 ? (
      <strong key={`${key}-${i}`} className="font-semibold text-slate-900">
        {p.slice(2, -2)}
      </strong>
    ) : (
      <span key={`${key}-${i}`}>{p}</span>
    ),
  );
}

export function MiniMarkdown({ text, compact }: { text: string; compact?: boolean }) {
  const lines = text.replace(/\r/g, '').split('\n');
  const out: ReactNode[] = [];
  let list: { depth: number; text: string }[] = [];
  let para: string[] = [];

  const flushPara = () => {
    if (para.length) {
      const k = `p${out.length}`;
      out.push(
        <p key={k} className={compact ? 'my-1.5' : 'my-2'}>
          {inline(para.join(' '), k)}
        </p>,
      );
      para = [];
    }
  };
  const flushList = () => {
    if (list.length) {
      const k = `l${out.length}`;
      out.push(
        <ul key={k} className="my-1.5 space-y-1 pl-1">
          {list.map((li, i) => (
            <li key={i} className="flex gap-2" style={{ paddingLeft: li.depth * 16 }}>
              <span className="mt-[0.6em] h-1 w-1 shrink-0 rounded-full bg-slate-400" aria-hidden="true" />
              <span>{inline(li.text, `${k}-${i}`)}</span>
            </li>
          ))}
        </ul>,
      );
      list = [];
    }
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    const bullet = /^(\s*)[-*•]\s+(.*)$/.exec(line);
    if (!line.trim()) {
      flushPara();
      flushList();
    } else if (line.startsWith('# ')) {
      flushPara();
      flushList();
      out.push(
        <h3 key={`h${out.length}`} className="mb-1 text-[16px] font-semibold text-slate-900">
          {line.slice(2)}
        </h3>,
      );
    } else if (line.startsWith('## ') || line.startsWith('### ')) {
      flushPara();
      flushList();
      out.push(
        <h4 key={`h${out.length}`} className="mt-4 mb-1 text-[13px] font-semibold tracking-wide text-slate-900 uppercase">
          {line.replace(/^#+\s/, '')}
        </h4>,
      );
    } else if (bullet) {
      flushPara();
      list.push({ depth: Math.min(2, Math.floor(bullet[1].length / 2)), text: bullet[2] });
    } else {
      flushList();
      para.push(line.trim());
    }
  }
  flushPara();
  flushList();
  return <div className="text-[14px] leading-relaxed text-slate-700">{out}</div>;
}
