import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Wordmark } from '../components/Header';
import { Button } from '../components/ui';
import { supabase } from '../lib/supabase';
import { fmtDate, fmtPsf, fmtSf } from '../../shared/format';
import { SHARE_LIMITS, TOKEN_RE, isMissingShareTable, validateShareForm, type ShareForm, type SharePageData } from '../../shared/sharePage';

/**
 * The public, read-only availability page at /app/share/<token>. No sign-in: it reads through
 * get_share_page() (published suites only) and sends inquiries through submit_share_inquiry().
 */
export default function SharePage({ token }: { token: string }) {
  const [state, setState] = useState<{ kind: 'loading' } | { kind: 'missing'; why: string } | { kind: 'ready'; page: SharePageData }>({ kind: 'loading' });

  useEffect(() => {
    document.title = 'Availabilities — SubNest';
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex';
    document.head.appendChild(meta);
    if (!supabase) return setState({ kind: 'missing', why: 'This page isn’t available on this site.' });
    if (!TOKEN_RE.test(token)) return setState({ kind: 'missing', why: 'This link isn’t valid. Ask the owner for a current one.' });
    let live = true;
    void supabase.rpc('get_share_page', { p_token: token }).then(({ data, error }) => {
      if (!live) return;
      if (error) return setState({ kind: 'missing', why: isMissingShareTable(error) ? 'This page isn’t available on this site.' : 'We couldn’t load this page. Try again in a moment.' });
      if (!data) return setState({ kind: 'missing', why: 'This page is turned off, or the link has been replaced. Ask the owner for a current one.' });
      setState({ kind: 'ready', page: data as SharePageData });
    });
    return () => {
      live = false;
      meta.remove();
    };
  }, [token]);

  return (
    <div className="min-h-dvh bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3 sm:px-6">
          <Wordmark />
          <span className="text-[12px] text-slate-500">Availability page</span>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
        {state.kind === 'loading' && <p className="text-[14px] text-slate-500" aria-busy="true">Loading…</p>}
        {state.kind === 'missing' && (
          <div className="rounded-xl bg-white p-6 ring-1 ring-slate-200">
            <h1 className="text-[20px] font-semibold text-slate-900">Page not available</h1>
            <p className="mt-2 text-[14px] text-slate-600">{state.why}</p>
          </div>
        )}
        {state.kind === 'ready' && <Ready token={token} page={state.page} />}
      </main>
      <footer className="mx-auto max-w-5xl px-4 pb-8 text-[11.5px] text-slate-500 sm:px-6">
        Published by the owner through SubNest. Asking rents are per rentable square foot per year and subject to change. ·{' '}
        <a className="underline" href="/privacy">
          Privacy
        </a>
      </footer>
    </div>
  );
}

export function Ready({ token, page }: { token: string; page: SharePageData }) {
  const [suite, setSuite] = useState('');
  const total = useMemo(() => page.suites.reduce((s, x) => s + (x.sf ?? 0), 0), [page.suites]);
  return (
    <>
      <h1 className="text-[24px] font-semibold text-slate-900">{page.title}</h1>
      <p className="mt-1 text-[13px] text-slate-500">
        {page.suites.length} {page.suites.length === 1 ? 'suite' : 'suites'}
        {total > 0 && ` · ${fmtSf(total)}`} · updated {fmtDate(page.updatedAt.slice(0, 10))}
      </p>
      {page.suites.length === 0 ? (
        <p className="mt-6 rounded-xl bg-white p-5 text-[14px] text-slate-600 ring-1 ring-slate-200">No suites are listed right now. You can still send an inquiry below.</p>
      ) : (
        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {page.suites.map((s, i) => (
            <article key={`${s.building}-${s.suite}-${i}`} className="flex flex-col rounded-xl bg-white p-4 ring-1 ring-slate-200">
              <div className="text-[15px] font-semibold text-slate-900">
                {s.building || s.address} · Suite {s.suite}
              </div>
              <div className="text-[12px] text-slate-500">
                {[s.address !== s.building ? s.address : '', s.submarket].filter(Boolean).join(' · ')}
              </div>
              <dl className="tnum mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-[13px]">
                <Fact k="Size">{s.sf ? fmtSf(s.sf) : '—'}</Fact>
                <Fact k="Floor">{s.floor || '—'}</Fact>
                <Fact k="Available">{s.available ? fmtDate(s.available) : 'Now'}</Fact>
                <Fact k="Asking">{s.askingRent != null ? `${fmtPsf(s.askingRent)}/SF` : 'Upon request'}</Fact>
              </dl>
              {s.features && <p className="mt-2 text-[12.5px] text-slate-600">{s.features}</p>}
              <button
                type="button"
                className="mt-auto self-start pt-3 text-[12.5px] font-semibold text-ink-700 underline"
                onClick={() => {
                  setSuite(`${s.building || s.address}, suite ${s.suite}`.slice(0, SHARE_LIMITS.suite));
                  document.getElementById('share-inquiry')?.scrollIntoView({ behavior: 'smooth' });
                }}
              >
                Ask about this suite
              </button>
            </article>
          ))}
        </div>
      )}
      <InquiryForm token={token} suite={suite} setSuite={setSuite} />
    </>
  );
}

function Fact({ k, children }: { k: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-slate-500">{k}</dt>
      <dd className="text-slate-900">{children}</dd>
    </>
  );
}

const EMPTY: ShareForm = { name: '', company: '', email: '', size: '', timing: '', suite: '', message: '', website: '' };

function InquiryForm({ token, suite, setSuite }: { token: string; suite: string; setSuite: (s: string) => void }) {
  const [f, setF] = useState<ShareForm>(EMPTY);
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);
  const form = { ...f, suite };
  const set = (k: keyof ShareForm) => (e: { target: { value: string } }) => (k === 'suite' ? setSuite(e.target.value) : setF((x) => ({ ...x, [k]: e.target.value })));

  const submit = async () => {
    const bad = validateShareForm(form);
    if (bad) return setError(bad);
    if (!supabase) return setError('Sending isn’t available on this site.');
    setStatus('sending');
    setError(null);
    const { error: e } = await supabase.rpc('submit_share_inquiry', {
      p_token: token,
      p_name: form.name.trim(),
      p_company: form.company.trim(),
      p_email: form.email.trim(),
      p_size: form.size.trim(),
      p_timing: form.timing.trim(),
      p_suite: form.suite.trim(),
      p_message: form.message.trim(),
      p_website: form.website,
    });
    if (e) {
      setStatus('idle');
      const m = e.message ?? '';
      return setError(/daily limit|valid email|required|too long|not found/i.test(m) ? m.charAt(0).toUpperCase() + m.slice(1) + '.' : 'We couldn’t send this. Try again in a moment.');
    }
    setStatus('sent');
  };

  if (status === 'sent')
    return (
      <section id="share-inquiry" className="mt-8 rounded-xl bg-white p-6 ring-1 ring-slate-200" role="status">
        <h2 className="text-[18px] font-semibold text-slate-900">Thanks, your inquiry was sent.</h2>
        <p className="mt-1 text-[13.5px] text-slate-600">The leasing team will reply to {form.email.trim()}.</p>
      </section>
    );

  const input = 'mt-1 h-9 w-full rounded-md px-2.5 text-[14px] ring-1 ring-slate-300 focus:ring-2 focus:ring-ink-600 focus:outline-none';
  return (
    <section id="share-inquiry" className="mt-8 rounded-xl bg-white p-5 ring-1 ring-slate-200 sm:p-6">
      <h2 className="text-[18px] font-semibold text-slate-900">Send an inquiry</h2>
      <p className="mt-1 text-[13px] text-slate-500">Goes to the owner’s leasing team. We only use these details to reply.</p>
      <form
        className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        noValidate
      >
        <label className="text-[12.5px] text-slate-700">
          Name *
          <input className={input} value={f.name} onChange={set('name')} maxLength={SHARE_LIMITS.name} autoComplete="name" required />
        </label>
        <label className="text-[12.5px] text-slate-700">
          Company
          <input className={input} value={f.company} onChange={set('company')} maxLength={SHARE_LIMITS.company} autoComplete="organization" />
        </label>
        <label className="text-[12.5px] text-slate-700">
          Email *
          <input className={input} type="email" value={f.email} onChange={set('email')} maxLength={SHARE_LIMITS.email} autoComplete="email" required />
        </label>
        <label className="text-[12.5px] text-slate-700">
          Size needed
          <input className={input} value={f.size} onChange={set('size')} maxLength={SHARE_LIMITS.size} placeholder="e.g. 4,000–6,000 SF" />
        </label>
        <label className="text-[12.5px] text-slate-700">
          Timing
          <input className={input} value={f.timing} onChange={set('timing')} maxLength={SHARE_LIMITS.timing} placeholder="e.g. Move in by Q3 2027" />
        </label>
        <label className="text-[12.5px] text-slate-700">
          Suite
          <input className={input} value={suite} onChange={set('suite')} maxLength={SHARE_LIMITS.suite} placeholder="Optional" />
        </label>
        <label className="text-[12.5px] text-slate-700 sm:col-span-2">
          Message
          <textarea className={`${input} h-28 py-2`} value={f.message} onChange={set('message')} maxLength={SHARE_LIMITS.message} />
        </label>
        {/* Honeypot: people never see or fill this. */}
        <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
          <label>
            Website
            <input tabIndex={-1} autoComplete="off" value={f.website} onChange={set('website')} />
          </label>
        </div>
        {error && (
          <p role="alert" className="text-[13px] text-rose-700 sm:col-span-2">
            {error}
          </p>
        )}
        <div className="sm:col-span-2">
          <Button type="submit" variant="primary" disabled={status === 'sending'}>
            {status === 'sending' ? 'Sending…' : 'Send inquiry'}
          </Button>
        </div>
      </form>
    </section>
  );
}
