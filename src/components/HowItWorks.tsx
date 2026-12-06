const STEPS = [
  {
    title: 'The AI extracts, with source quotes',
    body: 'Every figure the model pulls from a document comes with the exact sentence or table row it came from and a confidence level. The app checks that each quote really appears in the document.',
  },
  {
    title: 'The code calculates',
    body: 'Cap rates, WALT, rollover, DSCR, lead scores and suite matches are computed by tested TypeScript functions, never by the model. Hover or tap any number to see its formula or source.',
  },
  {
    title: 'A person approves',
    body: 'Mismatches and low-confidence values are marked “Needs review” and are editable. Replies to tenants are drafts: “Approve & send” only marks them sent here, and no email ever leaves the app.',
  },
];

export function HowItWorks({ onClose }: { onClose: () => void }) {
  return (
    <section id="how-it-works" aria-labelledby="how-title" className="border-b border-slate-200 bg-slate-50">
      <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6">
        <div className="mb-3 flex items-center justify-between">
          <h2 id="how-title" className="text-[13px] font-semibold tracking-wide text-slate-500 uppercase">
            How it works: three safeguards
          </h2>
          <button type="button" onClick={onClose} className="rounded px-2 py-1 text-[13px] text-slate-500 hover:bg-slate-200/60 hover:text-slate-800">
            Hide
          </button>
        </div>
        <ol className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className="flex gap-3 rounded-xl border border-slate-200 bg-white p-3.5">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[12px] font-semibold text-white">
                {i + 1}
              </span>
              <div>
                <h3 className="text-[14px] font-semibold text-slate-900">{s.title}</h3>
                <p className="mt-1 text-[13px] leading-relaxed text-slate-600">{s.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
