import { useEffect, useState, type FormEvent } from 'react';
import { Wordmark } from '../components/Header';
import { Button, cx } from '../components/ui';
import { USERS, WORKSPACE_NAME, useWorkspace } from '../state/Workspace';
import { DEMO_ACCOUNTS } from '../data/demoAccounts';

/** Sign-in for the demo workspace. The accounts are public demo credentials. */
export function SignIn() {
  const ws = useWorkspace();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Sign in — SubNest';
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(ws.signIn(email, password));
  };

  return (
    <div className="grid min-h-dvh bg-slate-50 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <aside className="relative hidden overflow-hidden bg-ink-950 p-12 text-white lg:flex lg:flex-col">
        <div className="pointer-events-none absolute inset-0 [background-image:linear-gradient(rgba(255,255,255,0.04)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.04)_1px,transparent_1px)] [background-size:56px_56px]" />
        <a href="/" className="relative" aria-label="SubNest home">
          <Wordmark tone="onDark" />
        </a>
        <div className="relative mt-auto max-w-[440px]">
          <p className="text-[12px] font-bold tracking-[0.16em] text-brass-300 uppercase">{WORKSPACE_NAME} · demo workspace</p>
          <h1 className="mt-4 font-serif text-[40px] leading-[1.06] font-medium tracking-[-0.02em]">Every number in the deal, traced to its source.</h1>
          <p className="mt-4 text-[15px] leading-relaxed text-ink-200">
            Sign in with one of the demo accounts to work through a synthetic pipeline: four offering memos to underwrite, a leasing inbox and two weeks of
            audit history.
          </p>
        </div>
      </aside>

      <main className="flex items-center justify-center px-5 py-10 sm:px-8">
        <div className="w-full max-w-[420px]">
          <a href="/" className="mb-8 inline-block lg:hidden" aria-label="SubNest home">
            <Wordmark />
          </a>
          <h2 className="font-serif text-[30px] leading-tight font-medium tracking-[-0.015em] text-slate-900">Sign in</h2>
          <p className="mt-1.5 text-[14px] text-slate-600">to the {WORKSPACE_NAME} workspace</p>

          <form onSubmit={submit} className="mt-7 space-y-4" noValidate>
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-semibold text-slate-700">Work email</span>
              <input
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-[14.5px] outline-none focus:border-ink-500 focus:ring-2 focus:ring-ink-100"
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-semibold text-slate-700">Password</span>
              <input
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-[14.5px] outline-none focus:border-ink-500 focus:ring-2 focus:ring-ink-100"
              />
            </label>
            {error && (
              <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-[13px] text-rose-800 ring-1 ring-rose-200">
                {error}
              </p>
            )}
            <Button type="submit" variant="primary" className="h-11 w-full text-[14.5px]">
              Sign in
            </Button>
          </form>

          <section aria-labelledby="demo-accounts" className="mt-8 rounded-xl bg-white p-4 ring-1 ring-slate-200">
            <div className="flex items-baseline justify-between gap-2">
              <h3 id="demo-accounts" className="text-[13px] font-bold text-slate-900">
                Demo accounts
              </h3>
              <span className="text-[11.5px] text-slate-500">Click one to fill the form</span>
            </div>
            <ul className="mt-3 space-y-2">
              {DEMO_ACCOUNTS.map((a) => {
                const u = USERS.find((x) => x.id === a.userId)!;
                const active = email === a.email;
                return (
                  <li key={a.email}>
                    <button
                      type="button"
                      onClick={() => {
                        setEmail(a.email);
                        setPassword(a.password);
                        setError(null);
                      }}
                      className={cx('flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left ring-1 transition-colors', active ? 'bg-ink-50 ring-ink-200' : 'ring-slate-200 hover:bg-slate-50')}
                    >
                      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brass-400 text-[11px] font-bold text-ink-950">{u.initials}</span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-baseline gap-x-2">
                          <span className="text-[13.5px] font-bold text-slate-900">{u.name}</span>
                          <span className="text-[12px] font-semibold text-brass-700">{u.role}</span>
                        </span>
                        <span className="block truncate font-mono text-[12px] text-slate-600">{a.email}</span>
                        <span className="block font-mono text-[12px] text-slate-600">{a.password}</span>
                        <span className="mt-0.5 block text-[12px] text-slate-500">{a.note}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <p className="mt-3 text-[11.5px] leading-snug text-slate-500">
              Public demo credentials for a sample workspace with synthetic data. This sign-in is a demo gate, not real security; a production deployment would use your
              firm’s single sign-on.
            </p>
          </section>
        </div>
      </main>
    </div>
  );
}
