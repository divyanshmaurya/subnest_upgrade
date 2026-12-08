import { useState } from 'react';
import { useLeasing } from '../state/LeasingState';
import { Button, Card } from '../components/ui';

export function TryInquiry({ onAdded }: { onAdded: (id: string) => void }) {
  const l = useLeasing();
  const [text, setText] = useState('');
  return (
    <Card title="Add inquiry (paste an email)" subtitle="Paste a tenant or broker email, in any language. SubNest reads the requirement and matches it to available suites.">
      <textarea
        aria-label="Inquiry email"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={6}
        placeholder="Paste the email here"
        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-[13px] leading-relaxed outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          disabled={text.trim().length < 10}
          onClick={() => {
            onAdded(l.addCustom(text));
            setText('');
          }}
        >
          Add inquiry
        </Button>
      </div>
    </Card>
  );
}
