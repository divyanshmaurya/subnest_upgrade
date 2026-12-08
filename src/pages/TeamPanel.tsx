import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Button, cx } from '../components/ui';
import { useWorkspace, type Role } from '../state/Workspace';

// Team & profile: rename the workspace, edit your name and title, invite people by email,
// change roles (Principals approve IC memos; Analysts submit them) and remove members.

const inputCls = 'h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-[13.5px] outline-none focus:border-ink-500 focus:ring-2 focus:ring-ink-100 disabled:bg-slate-50';

function Section({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <section className="border-t border-slate-200 px-5 py-5 first:border-t-0 sm:px-6">
      <h3 className="text-[14px] font-bold text-slate-900">{title}</h3>
      {sub && <p className="mt-0.5 text-[12.5px] leading-relaxed text-slate-500">{sub}</p>}
      <div className="mt-3.5">{children}</div>
    </section>
  );
}

function Msg({ err, ok }: { err: string | null; ok?: string | null }) {
  if (err) return <p role="alert" className="mt-2 text-[12.5px] text-rose-700">{err}</p>;
  if (ok) return <p role="status" className="mt-2 text-[12.5px] text-emerald-700">{ok}</p>;
  return null;
}

export function TeamPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ws = useWorkspace();
  const closeRef = useRef<HTMLButtonElement>(null);
  const admin = ws.user.isAdmin;

  const [firm, setFirm] = useState('');
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('Analyst');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<Record<string, { err: string | null; ok?: string | null }>>({});

  useEffect(() => {
    if (!open) return;
    setFirm(ws.workspace?.name ?? '');
    setName(ws.user.name);
    setTitle(ws.user.title);
    setMsg({});
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    void ws.refresh();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const run = async (key: string, fn: () => Promise<string | null>, ok?: string) => {
    setBusy(key);
    const err = await fn();
    setBusy(null);
    setMsg((m) => ({ ...m, [key]: { err, ok: err ? null : ok } }));
    return !err;
  };

  const saveFirm = (e: FormEvent) => {
    e.preventDefault();
    if (!firm.trim()) return;
    void run('firm', () => ws.renameWorkspace(firm), 'Saved.');
  };
  const saveProfile = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setMsg((m) => ({ ...m, profile: { err: 'Enter your name.' } }));
    void run('profile', () => ws.updateProfile(name, title), 'Saved.');
  };
  const sendInvite = async (e: FormEvent) => {
    e.preventDefault();
    const em = email.trim().toLowerCase();
    if (await run('invite', () => ws.invite(em, role), `Invited ${em}. Ask them to create an account at ${window.location.origin}/app with this email; they’ll join automatically.`)) setEmail('');
  };

  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-ink-950/45" onClick={onClose} aria-hidden="true" />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="team-title"
        className="absolute inset-y-0 right-0 flex w-full max-w-[560px] animate-panel-in flex-col bg-white shadow-2xl"
      >
        <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 sm:px-6">
          <div>
            <p className="text-[11px] font-bold tracking-[0.12em] text-slate-500 uppercase">Settings</p>
            <h2 id="team-title" className="font-serif text-[22px] font-medium text-slate-900">
              Team &amp; profile
            </h2>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} className="rounded-lg px-3 py-1.5 text-[13.5px] font-semibold text-slate-700 hover:bg-slate-100">
            Close
          </button>
        </header>

        <div className="flex-1 overflow-y-auto">
          <Section title="Your profile" sub="Shown on deals you own, in the audit trail and on IC decisions.">
            <form onSubmit={saveProfile} className="grid gap-3 sm:grid-cols-2">
              <label className="block text-[12.5px] font-semibold text-slate-700">
                Name
                <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} className={cx(inputCls, 'mt-1')} />
              </label>
              <label className="block text-[12.5px] font-semibold text-slate-700">
                Title
                <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} className={cx(inputCls, 'mt-1')} placeholder="Optional" />
              </label>
              <div className="sm:col-span-2">
                <Button type="submit" size="sm" loading={busy === 'profile'}>
                  Save profile
                </Button>
                <Msg {...(msg.profile ?? { err: null })} />
              </div>
            </form>
          </Section>

          <Section title="Workspace" sub={admin ? 'Your firm’s name, as your team sees it.' : 'Only an admin can rename the workspace.'}>
            <form onSubmit={saveFirm} className="flex gap-2">
              <input value={firm} onChange={(e) => setFirm(e.target.value)} maxLength={120} disabled={!admin} className={inputCls} aria-label="Workspace name" />
              {admin && (
                <Button type="submit" size="sm" className="h-9" loading={busy === 'firm'}>
                  Save
                </Button>
              )}
            </form>
            <Msg {...(msg.firm ?? { err: null })} />
          </Section>

          <Section title={`Members (${ws.members.length})`} sub="Principals approve or send back IC memos. Analysts underwrite and submit them. Admins manage the team.">
            <ul className="divide-y divide-slate-100 rounded-lg ring-1 ring-slate-200">
              {ws.members.map((m) => {
                const me = m.id === ws.user.id;
                return (
                  <li key={m.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink-100 text-[11px] font-bold text-ink-800">{m.initials}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold text-slate-900">
                        {m.name} {me && <span className="font-normal text-slate-500">(you)</span>}
                      </span>
                      <span className="block truncate text-[12px] text-slate-500">{m.email}</span>
                    </span>
                    {admin ? (
                      <span className="flex items-center gap-2">
                        <select
                          aria-label={`Role for ${m.name}`}
                          value={m.role}
                          disabled={busy === `m-${m.id}`}
                          onChange={(e) => void run(`m-${m.id}`, () => ws.setMember(m.id, e.target.value as Role, m.isAdmin))}
                          className="h-8 rounded-md border-0 bg-slate-100 py-0 pr-7 pl-2 text-[12.5px] font-semibold text-slate-700 ring-1 ring-slate-200"
                        >
                          <option>Principal</option>
                          <option>Analyst</option>
                        </select>
                        <label className="flex items-center gap-1 text-[12px] text-slate-600">
                          <input
                            type="checkbox"
                            checked={m.isAdmin}
                            disabled={busy === `m-${m.id}`}
                            onChange={(e) => void run(`m-${m.id}`, () => ws.setMember(m.id, m.role, e.target.checked))}
                          />
                          Admin
                        </label>
                        {!me && (
                          <button
                            type="button"
                            className="rounded px-1.5 py-1 text-[12px] font-semibold text-rose-700 hover:bg-rose-50"
                            onClick={() => window.confirm(`Remove ${m.name} from ${ws.workspace?.name}? They lose access immediately.`) && void run(`m-${m.id}`, () => ws.removeMember(m.id))}
                          >
                            Remove
                          </button>
                        )}
                      </span>
                    ) : (
                      <span className="text-[12px] font-semibold text-slate-600">
                        {m.role}
                        {m.isAdmin ? ' · Admin' : ''}
                      </span>
                    )}
                    {msg[`m-${m.id}`]?.err && <p className="w-full text-[12px] text-rose-700">{msg[`m-${m.id}`].err}</p>}
                  </li>
                );
              })}
            </ul>
          </Section>

          {admin && (
            <Section title="Invite a teammate" sub="They join this workspace automatically when they sign up or sign in with this email address.">
              <form onSubmit={sendInvite} className="flex flex-wrap gap-2">
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@yourfirm.com"
                  aria-label="Email to invite"
                  className={cx(inputCls, 'min-w-[200px] flex-1')}
                />
                <select value={role} onChange={(e) => setRole(e.target.value as Role)} aria-label="Role" className="h-9 rounded-lg border border-slate-300 bg-white pr-8 pl-2.5 text-[13px]">
                  <option>Analyst</option>
                  <option>Principal</option>
                </select>
                <Button type="submit" variant="primary" size="sm" className="h-9" loading={busy === 'invite'}>
                  Invite
                </Button>
              </form>
              <Msg {...(msg.invite ?? { err: null })} />
              {ws.invites.length > 0 && (
                <ul className="mt-4 divide-y divide-slate-100 rounded-lg ring-1 ring-slate-200">
                  {ws.invites.map((i) => (
                    <li key={i.email} className="flex items-center gap-3 px-3 py-2">
                      <span className="min-w-0 flex-1 truncate text-[13px] text-slate-800">{i.email}</span>
                      <span className="text-[12px] text-slate-500">{i.role} · pending</span>
                      <button type="button" className="rounded px-1.5 py-1 text-[12px] font-semibold text-slate-600 hover:bg-slate-100" onClick={() => void run('invite', () => ws.revokeInvite(i.email))}>
                        Cancel
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          )}

          <Section title="Leave workspace" sub="You’ll lose access to this firm’s deals. An admin can invite you back.">
            <Button
              size="sm"
              onClick={() => window.confirm(`Leave ${ws.workspace?.name}?`) && void run('leave', () => ws.removeMember(ws.user.id))}
              loading={busy === 'leave'}
            >
              Leave workspace
            </Button>
            <Msg {...(msg.leave ?? { err: null })} />
          </Section>
        </div>
      </section>
    </div>
  );
}
