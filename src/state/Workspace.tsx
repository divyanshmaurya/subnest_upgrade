import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { appendAudit, type AuditCategory, type AuditEntry } from '../../shared/audit';
import { upsertDeal, type PipelineDeal, type PipelineStage } from '../../shared/pipeline';
import { supabase } from '../lib/supabase';

// The firm's workspace: who is signed in (Supabase Auth), the team, the deal pipeline,
// IC approvals and the audit trail. Stored in Postgres behind row-level security
// (supabase/schema.sql). The UI updates at once and writes in the background; a failed
// write shows a banner and the next refresh brings the screen back in line.

export type Role = 'Analyst' | 'Principal';

export interface WorkspaceUser {
  id: string;
  name: string;
  initials: string;
  role: Role;
  title: string;
  email: string;
  isAdmin: boolean;
}

export interface Invite {
  email: string;
  role: Role;
  createdAt: string;
}

export type ApprovalStatus = 'draft' | 'submitted' | 'approved' | 'changes';

export interface Approval {
  status: ApprovalStatus;
  /** Fingerprint of the memo text the decision applies to. */
  memoKey: string;
  submittedBy?: string;
  submittedAt?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  comment?: string;
}

/** Everything needed to reopen a deal's underwriting in Deal Desk. */
export interface DealDocument {
  v: 1;
  sourceText: string;
  sourceLabel: string;
  extraction: unknown;
  financing: unknown;
  returnsAssumptions: unknown;
  memo: unknown;
}

export type WorkspaceStatus = 'unconfigured' | 'loading' | 'signedOut' | 'onboarding' | 'ready' | 'error';

/** Short, stable fingerprint of a string (FNV-1a). */
export function fingerprint(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

export function initialsOf(name: string, email = ''): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (email[0] ?? '?').toUpperCase();
}

/** A display name from the auth profile (Google gives one; email sign-ups don't). */
export function nameFromSession(s: Session | null): string {
  const meta = (s?.user.user_metadata ?? {}) as Record<string, unknown>;
  const n = [meta.full_name, meta.name].find((v): v is string => typeof v === 'string' && !!v.trim());
  return n?.trim() ?? '';
}

interface MemberRow {
  user_id: string;
  role: Role;
  is_admin: boolean;
  full_name: string;
  title: string;
  email: string;
}

function toUser(r: MemberRow): WorkspaceUser {
  const name = r.full_name || r.email.split('@')[0] || 'Member';
  return { id: r.user_id, name, initials: initialsOf(r.full_name, r.email), role: r.role, title: r.title, email: r.email, isAdmin: r.is_admin };
}

const NOBODY: WorkspaceUser = { id: '', name: '', initials: '', role: 'Analyst', title: '', email: '', isAdmin: false };

interface WorkspaceValue {
  status: WorkspaceStatus;
  /** The signed-in account (present from 'onboarding' on). */
  session: Session | null;
  /** The person followed a password-reset link and should choose a new password. */
  recovering: boolean;
  finishRecovery: () => void;
  loadError: string | null;
  /** Set when a background save failed. */
  syncError: string | null;
  dismissSyncError: () => void;
  workspace: { id: string; name: string } | null;
  user: WorkspaceUser;
  members: WorkspaceUser[];
  invites: Invite[];
  signOut: () => Promise<void>;
  createWorkspace: (name: string, fullName: string, title: string) => Promise<string | null>;
  renameWorkspace: (name: string) => Promise<string | null>;
  updateProfile: (fullName: string, title: string) => Promise<string | null>;
  invite: (email: string, role: Role) => Promise<string | null>;
  revokeInvite: (email: string) => Promise<string | null>;
  setMember: (userId: string, role: Role, isAdmin: boolean) => Promise<string | null>;
  removeMember: (userId: string) => Promise<string | null>;
  refresh: () => Promise<void>;
  audit: AuditEntry[];
  log: (category: AuditCategory, action: string, target: string, detail: string, opts?: { coalesce?: boolean }) => void;
  deals: PipelineDeal[];
  saveDeal: (d: PipelineDeal, doc?: DealDocument) => void;
  loadDealDocument: (dealId: string) => Promise<DealDocument | null>;
  setStage: (id: string, stage: PipelineStage) => void;
  approvals: Record<string, Approval>;
  setApproval: (dealId: string, a: Approval) => void;
  /** Ask Deal Desk to load a deal's memo (set by the Pipeline, read by Deal Desk). */
  openRequest: { dealId: string; n: number } | null;
  requestOpen: (dealId: string) => void;
}

const Ctx = createContext<WorkspaceValue | null>(null);
/** For the local dev harness (dev-harness.html, never shipped). */
export const WorkspaceContext = Ctx;

let seq = 0;
const newId = () => `${Date.now().toString(36)}-${(seq++).toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

const friendly = (e: { message?: string } | null | undefined, fallback: string): string => {
  const m = e?.message ?? '';
  if (/at least one admin/.test(m)) return 'A workspace needs at least one admin.';
  if (/already in a workspace/.test(m)) return 'This account already belongs to a workspace.';
  if (/duplicate key|already exists/.test(m)) return 'That person has already been invited.';
  if (/row-level security|not allowed|only admins/.test(m)) return 'You don’t have permission to do that.';
  if (/fetch|network/i.test(m)) return 'Couldn’t reach the server. Check your connection and try again.';
  return fallback;
};

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<WorkspaceStatus>(supabase ? 'loading' : 'unconfigured');
  const [session, setSession] = useState<Session | null>(null);
  const [recovering, setRecovering] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<{ id: string; name: string } | null>(null);
  const [members, setMembers] = useState<WorkspaceUser[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [deals, setDeals] = useState<PipelineDeal[]>([]);
  const [approvals, setApprovals] = useState<Record<string, Approval>>({});
  const [openRequest, setOpenRequest] = useState<{ dealId: string; n: number } | null>(null);

  const uid = session?.user.id ?? null;
  const wsId = workspace?.id ?? null;
  const user = useMemo(() => members.find((m) => m.id === uid) ?? NOBODY, [members, uid]);

  const failed = useCallback((what: string) => (e: unknown) => {
    const msg = e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : '';
    setSyncError(`${what} wasn’t saved${/fetch|network/i.test(msg) ? ' — you appear to be offline' : ''}. Refresh to see the latest data.`);
  }, []);

  /** Load (or reload) the workspace for the signed-in account. */
  const load = useCallback(async (s: Session | null, quiet = false) => {
    if (!supabase) return;
    if (!s) {
      setStatus('signedOut');
      setWorkspace(null);
      setMembers([]);
      setDeals([]);
      setAudit([]);
      setApprovals({});
      setInvites([]);
      return;
    }
    if (!quiet) setStatus('loading');
    setLoadError(null);
    try {
      let mine = await supabase.from('workspace_members').select('workspace_id, workspaces(id, name)').eq('user_id', s.user.id).maybeSingle();
      if (mine.error) throw mine.error;
      if (!mine.data) {
        // Invited by a teammate? Join that workspace.
        const joined = await supabase.rpc('accept_invite', { p_full_name: nameFromSession(s), p_title: '' });
        if (joined.error) throw joined.error;
        if (joined.data) {
          mine = await supabase.from('workspace_members').select('workspace_id, workspaces(id, name)').eq('user_id', s.user.id).maybeSingle();
          if (mine.error) throw mine.error;
        }
      }
      if (!mine.data) {
        setWorkspace(null);
        setStatus('onboarding');
        return;
      }
      const wsRow = (Array.isArray(mine.data.workspaces) ? mine.data.workspaces[0] : mine.data.workspaces) as { id: string; name: string } | null;
      const id = mine.data.workspace_id as string;
      const [m, inv, d, a, ev] = await Promise.all([
        supabase.from('workspace_members').select('user_id, role, is_admin, full_name, title, email').eq('workspace_id', id).order('joined_at'),
        supabase.from('workspace_invites').select('email, role, created_at').eq('workspace_id', id).order('created_at'),
        supabase.from('deals').select('data').eq('workspace_id', id),
        supabase.from('approvals').select('deal_id, data').eq('workspace_id', id),
        supabase.from('audit_events').select('data').eq('workspace_id', id).order('at', { ascending: false }).limit(500),
      ]);
      for (const r of [m, inv, d, a, ev]) if (r.error) throw r.error;
      setWorkspace({ id, name: wsRow?.name ?? 'Workspace' });
      setMembers((m.data as MemberRow[]).map(toUser));
      setInvites((inv.data ?? []).map((r) => ({ email: r.email as string, role: r.role as Role, createdAt: r.created_at as string })));
      setDeals(((d.data ?? []) as { data: PipelineDeal }[]).map((r) => r.data).sort((x, y) => y.updatedAt.localeCompare(x.updatedAt)));
      setApprovals(Object.fromEntries(((a.data ?? []) as { deal_id: string; data: Approval }[]).map((r) => [r.deal_id, r.data])));
      setAudit(((ev.data ?? []) as { data: AuditEntry }[]).map((r) => r.data));
      setStatus('ready');
    } catch (e) {
      if (quiet) return;
      setLoadError(friendly(e as { message?: string }, 'We couldn’t load your workspace.'));
      setStatus('error');
    }
  }, []);

  const sessionRef = useRef<Session | null>(null);
  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (!alive) return;
      sessionRef.current = data.session;
      setSession(data.session);
      void load(data.session);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      const prev = sessionRef.current?.user.id;
      sessionRef.current = s;
      setSession(s);
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      // Token refreshes keep the same person: no reload needed.
      if (event === 'SIGNED_OUT' || (s?.user.id ?? null) !== (prev ?? null)) void load(s);
    });
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, [load]);

  // Teammates' changes show up when you come back to the tab.
  useEffect(() => {
    const onVis = () => document.visibilityState === 'visible' && sessionRef.current && void load(sessionRef.current, true);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [load]);

  const refresh = useCallback(() => load(sessionRef.current, true), [load]);

  // The newest audit entry, so a folded edit updates the row it folded into.
  const auditRef = useRef(audit);
  auditRef.current = audit;
  const userRef = useRef(user);
  userRef.current = user;

  const log = useCallback<WorkspaceValue['log']>(
    (category, action, target, detail, opts) => {
      const u = userRef.current;
      if (!supabase || !wsId || !u.id) return;
      const entry: AuditEntry = { id: newId(), at: new Date().toISOString(), userId: u.id, userName: u.name, role: u.role, category, action, target, detail };
      const next = appendAudit(auditRef.current, entry, opts?.coalesce);
      const head = next[0];
      auditRef.current = next;
      setAudit(next);
      void supabase
        .from('audit_events')
        .upsert({ workspace_id: wsId, id: head.id, user_id: u.id, at: head.at, data: head })
        .then(({ error }) => error && failed('An audit entry')(error));
    },
    [wsId, failed],
  );

  const signOut = useCallback(async () => {
    if (!supabase) return;
    log('workspace', 'Signed out', workspace?.name ?? '', 'Session ended');
    await supabase.auth.signOut();
  }, [log, workspace]);

  const createWorkspace = useCallback<WorkspaceValue['createWorkspace']>(
    async (name, fullName, title) => {
      if (!supabase) return 'Sign-in is not configured.';
      const { error } = await supabase.rpc('create_workspace', { p_name: name, p_full_name: fullName, p_title: title });
      if (error) return friendly(error, 'Couldn’t create the workspace. Try again.');
      await load(sessionRef.current);
      return null;
    },
    [load],
  );

  const renameWorkspace = useCallback<WorkspaceValue['renameWorkspace']>(
    async (name) => {
      if (!supabase || !wsId) return 'Not signed in.';
      const { error } = await supabase.from('workspaces').update({ name: name.trim() }).eq('id', wsId);
      if (error) return friendly(error, 'Couldn’t rename the workspace.');
      log('workspace', 'Renamed workspace', name.trim(), `Was ${workspace?.name ?? ''}`);
      setWorkspace((w) => (w ? { ...w, name: name.trim() } : w));
      return null;
    },
    [wsId, log, workspace],
  );

  const updateProfile = useCallback<WorkspaceValue['updateProfile']>(
    async (fullName, title) => {
      if (!supabase) return 'Not signed in.';
      const { error } = await supabase.rpc('update_my_profile', { p_full_name: fullName, p_title: title });
      if (error) return friendly(error, 'Couldn’t save your profile.');
      await refresh();
      return null;
    },
    [refresh],
  );

  const invite = useCallback<WorkspaceValue['invite']>(
    async (email, role) => {
      if (!supabase || !wsId || !uid) return 'Not signed in.';
      const e = email.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return 'Enter a valid email address.';
      if (members.some((m) => m.email === e)) return 'That person is already on the team.';
      const { error } = await supabase.from('workspace_invites').insert({ workspace_id: wsId, email: e, role, invited_by: uid });
      if (error) return friendly(error, 'Couldn’t send the invitation.');
      log('workspace', 'Invited teammate', e, role);
      await refresh();
      return null;
    },
    [wsId, uid, members, log, refresh],
  );

  const revokeInvite = useCallback<WorkspaceValue['revokeInvite']>(
    async (email) => {
      if (!supabase || !wsId) return 'Not signed in.';
      const { error } = await supabase.from('workspace_invites').delete().eq('workspace_id', wsId).eq('email', email);
      if (error) return friendly(error, 'Couldn’t cancel the invitation.');
      log('workspace', 'Cancelled invitation', email, '');
      await refresh();
      return null;
    },
    [wsId, log, refresh],
  );

  const setMember = useCallback<WorkspaceValue['setMember']>(
    async (userId, role, isAdmin) => {
      if (!supabase || !wsId) return 'Not signed in.';
      const { error } = await supabase.rpc('set_member', { p_workspace: wsId, p_user: userId, p_role: role, p_admin: isAdmin });
      if (error) return friendly(error, 'Couldn’t change the role.');
      const m = members.find((x) => x.id === userId);
      log('workspace', 'Changed role', m?.name ?? userId, `${role}${isAdmin ? ', admin' : ''}`);
      await refresh();
      return null;
    },
    [wsId, members, log, refresh],
  );

  const removeMember = useCallback<WorkspaceValue['removeMember']>(
    async (userId) => {
      if (!supabase || !wsId) return 'Not signed in.';
      const m = members.find((x) => x.id === userId);
      log('workspace', userId === uid ? 'Left workspace' : 'Removed teammate', m?.name ?? userId, '');
      const { error } = await supabase.rpc('remove_member', { p_workspace: wsId, p_user: userId });
      if (error) return friendly(error, 'Couldn’t remove that person.');
      await load(sessionRef.current, userId !== uid);
      return null;
    },
    [wsId, uid, members, log, load],
  );

  const dealsRef = useRef(deals);
  dealsRef.current = deals;

  const saveDeal = useCallback<WorkspaceValue['saveDeal']>(
    (d, doc) => {
      if (!supabase || !wsId) return;
      const next = upsertDeal(dealsRef.current, doc ? { ...d, hasMemo: true } : d);
      const deal = next.find((x) => x.id === d.id)!;
      dealsRef.current = next;
      setDeals(next);
      void (async () => {
        const r = await supabase.from('deals').upsert({ workspace_id: wsId, id: deal.id, data: deal, updated_at: deal.updatedAt });
        if (r.error) return failed('The deal')(r.error);
        if (doc) {
          const r2 = await supabase.from('deal_documents').upsert({ workspace_id: wsId, deal_id: deal.id, data: doc, updated_at: new Date().toISOString() });
          if (r2.error) failed('The underwriting')(r2.error);
        }
      })();
    },
    [wsId, failed],
  );

  const loadDealDocument = useCallback<WorkspaceValue['loadDealDocument']>(
    async (dealId) => {
      if (!supabase || !wsId) return null;
      const { data, error } = await supabase.from('deal_documents').select('data').eq('workspace_id', wsId).eq('deal_id', dealId).maybeSingle();
      if (error || !data) return null;
      return data.data as DealDocument;
    },
    [wsId],
  );

  const setStage = useCallback(
    (id: string, stage: PipelineStage) => {
      const d = dealsRef.current.find((x) => x.id === id);
      if (!d || d.stage === stage || !supabase || !wsId) return;
      const next = { ...d, stage, updatedAt: new Date().toISOString() };
      setDeals((ds) => ds.map((x) => (x.id === id ? next : x)));
      void supabase
        .from('deals')
        .update({ data: next, updated_at: next.updatedAt })
        .eq('workspace_id', wsId)
        .eq('id', id)
        .then(({ error }) => error && failed('The stage change')(error));
      log('pipeline', 'Moved stage', d.name, `${d.stage} → ${stage}`);
    },
    [wsId, log, failed],
  );

  const setApproval = useCallback(
    (dealId: string, a: Approval) => {
      if (!supabase || !wsId) return;
      setApprovals((s) => ({ ...s, [dealId]: a }));
      void supabase
        .from('approvals')
        .upsert({ workspace_id: wsId, deal_id: dealId, data: a, updated_at: new Date().toISOString() })
        .then(({ error }) => error && failed('The IC decision')(error));
    },
    [wsId, failed],
  );

  const requestOpen = useCallback((dealId: string) => setOpenRequest((r) => ({ dealId, n: (r?.n ?? 0) + 1 })), []);
  const dismissSyncError = useCallback(() => setSyncError(null), []);
  const finishRecovery = useCallback(() => setRecovering(false), []);

  const value = useMemo<WorkspaceValue>(
    () => ({
      status,
      session,
      recovering,
      finishRecovery,
      loadError,
      syncError,
      dismissSyncError,
      workspace,
      user,
      members,
      invites,
      signOut,
      createWorkspace,
      renameWorkspace,
      updateProfile,
      invite,
      revokeInvite,
      setMember,
      removeMember,
      refresh,
      audit,
      log,
      deals,
      saveDeal,
      loadDealDocument,
      setStage,
      approvals,
      setApproval,
      openRequest,
      requestOpen,
    }),
    [status, session, recovering, finishRecovery, loadError, syncError, dismissSyncError, workspace, user, members, invites, signOut, createWorkspace, renameWorkspace, updateProfile, invite, revokeInvite, setMember, removeMember, refresh, audit, log, deals, saveDeal, loadDealDocument, setStage, approvals, setApproval, openRequest, requestOpen],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** The workspace, or null outside a WorkspaceProvider. */
export function useWorkspaceOptional(): WorkspaceValue | null {
  return useContext(Ctx);
}

export function useWorkspace(): WorkspaceValue {
  const c = useContext(Ctx);
  if (!c) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return c;
}
