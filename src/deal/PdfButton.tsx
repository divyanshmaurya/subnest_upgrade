import { useRef, useState } from 'react';
import { useDeal } from '../state/DealState';
import { Button, Note } from '../components/ui';
import { PdfReadError, readPdfText } from '../lib/pdfText';
import { MAX_INPUT_CHARS } from '../../shared/aiContract';

const SAMPLE_PDF_URL = '/sample-offering-memo.pdf';

export function PdfButton({ disabled }: { disabled?: boolean }) {
  const d = useDeal();
  const input = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const load = async (name: string, getData: () => Promise<ArrayBuffer>) => {
    setError(null);
    setInfo(null);
    setReading(name);
    try {
      const pdf = await readPdfText(await getData());
      setReading(null);
      const pages = pdf.pagesRead < pdf.pages ? `first ${pdf.pagesRead} of ${pdf.pages} pages` : `${pdf.pages} page${pdf.pages === 1 ? '' : 's'}`;
      const cap = MAX_INPUT_CHARS - 200;
      setInfo(
        `Read ${pages} of ${name}: ${pdf.text.length.toLocaleString('en-US')} characters of text.` +
          (pdf.text.length > cap ? ` Only the first ${cap.toLocaleString('en-US')} are sent to the AI in this prototype, so figures later in the document may be missed.` : ''),
      );
      await d.runExtraction(pdf.text, `${name} (${pages})`);
    } catch (e) {
      setReading(null);
      setError(e instanceof PdfReadError ? e.message : "Couldn't read that PDF. Try another file or paste the text.");
    }
  };

  const onFile = (file: File | undefined) => {
    if (!file) return;
    if (input.current) input.current.value = '';
    if (file.type && file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setError('Choose a PDF file.');
      return;
    }
    void load(file.name, () => file.arrayBuffer());
  };

  const busy = !!reading || disabled;
  return (
    <>
      <input ref={input} type="file" accept="application/pdf,.pdf" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => onFile(e.target.files?.[0])} />
      <Button variant="secondary" disabled={busy} loading={!!reading} onClick={() => input.current?.click()}>
        Upload PDF
      </Button>
      <Button
        variant="ghost"
        disabled={busy}
        onClick={() =>
          void load('sample-offering-memo.pdf', async () => {
            const res = await fetch(SAMPLE_PDF_URL);
            if (!res.ok) throw new PdfReadError('The sample PDF is not available.');
            return res.arrayBuffer();
          })
        }
      >
        Try the sample PDF
      </Button>
      {(reading || error || info) && (
        <div className="w-full">
          {reading && (
            <p className="text-[13px] text-slate-600" role="status">
              Reading {reading} in your browser…
            </p>
          )}
          {error && <Note tone="bad">{error}</Note>}
          {info && !error && <p className="text-[12px] text-slate-500">{info}</p>}
        </div>
      )}
    </>
  );
}
