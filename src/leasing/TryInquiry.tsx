import { useState } from 'react';
import { useLeasing } from '../state/LeasingState';
import { Button, Card } from '../components/ui';

const EXAMPLE = `Hello, we're Quintessa Health, a 30-person digital health startup. We need 6,000 to 7,000 square feet, budget around $72 per square foot, ideally moving in by May 2027 on a 5-year lease. Can we tour next week?
- Priyanka Dutta-Moreau`;

export function TryInquiry({ onAdded }: { onAdded: (id: string) => void }) {
  const l = useLeasing();
  const [text, setText] = useState('');
  return (
    <Card title="Try your own inquiry" subtitle="Paste or type any inquiry, in any language. It runs through the same pipeline.">
      <textarea
        aria-label="Your inquiry"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={6}
        placeholder="e.g. We need about 5,000 SF in Flatiron for 25 people by March, budget $70/SF…"
        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-[13px] leading-relaxed outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button variant="primary" disabled={text.trim().length < 10} onClick={() => onAdded(l.addCustom(text))}>
          Analyze inquiry
        </Button>
        <Button variant="ghost" onClick={() => setText(EXAMPLE)}>
          Use an example
        </Button>
      </div>
    </Card>
  );
}
