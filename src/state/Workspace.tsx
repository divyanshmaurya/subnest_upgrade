import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { appendAudit, type AuditCategory, type AuditEntry } from '../../shared/audit';
import { upsertDeal, type PipelineDeal, type PipelineStage } from '../../shared/pipeline';
import { SAMPLE_PIPELINE } from '../data/pipeline';
import { AUDIT_SEED } from '../data/auditSeed';
import { checkDemoLogin } from '../data/demoAccounts';

// The demo workspace: who is signed in (demo accounts stand in for SSO), the deal
// pipeline, IC approvals and the audit trail. Kept in this browser's localStorage.

export type Role = 'Analyst' | 'Principal';

export interface WorkspaceUser {
  id: string;
  name: string;
  initials: string;
  role: Role;
  title: string;
}

export const USERS: WorkspaceUser[] = [
  { id: 'u-avery', name: 'Avery Chen', initials: 'AC', role: 'Analyst', title: 'Acquisitions analyst' },
  { id: 'u-morgan', name: 'Morgan Ellis', initials: 'ME', role: 'Principal', title: 'Principal, investment committee' },
  { id: 'u-riley', name: 'Riley Okafor', initials: 'RO', role: 'Analyst', title: 'Acquisitions analyst' },
];

export const WORKSPACE_NAME = 'Harbor Point Capital';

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

interface Persisted {
  v: 2;
  userId: string;
  /** Null until someone signs in with a demo account. */
  signedInAt: string | null;
  audit: AuditEntry[];
  deals: PipelineDeal[];
  approvals: Record<string, Approval>;
}

const KEY = 'subnest.workspace.v2';

function fresh(): Persisted {
  return { v: 2, userId: USERS[0].id, signedInAt: null, audit: AUDIT_SEED, deals: SAMPLE_PIPELINE, approvals: {} };
}

function load(): Persisted {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return fresh();
    const p = JSON.parse(raw) as Persisted;
    if (p?.v !== 2 || !Array.isArray(p.deals) || !Array.isArray(p.audit)) return fresh();
    return { ...fresh(), ...p, approvals: p.approvals ?? {} };
  } catch {
    return fresh();
  }
}

/** Short, stable fingerprint of a string (FNV-1a). */
export function fingerprint(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

interface WorkspaceValue {
  user: WorkspaceUser;
  signedIn: boolean;
  /** Returns an error message, or null when signed in. */
  signIn: (email: string, password: string) => string | null;
  signOut: () => void;
  setUserId: (id: string) => void;
  audit: AuditEntry[];
  log: (category: AuditCategory, action: string, target: string, detail: string, opts?: { coalesce?: boolean }) => void;
  deals: PipelineDeal[];
  saveDeal: (d: PipelineDeal) => void;
  setStage: (id: string, stage: PipelineStage) => void;
  approvals: Record<string, Approval>;
  setApproval: (dealId: string, a: Approval) => void;
  reset: () => void;
  /** Ask Deal Desk to load a deal's memo (set by the Pipeline, read by Deal Desk). */
  openRequest: { dealId: string; n: number } | null;
  requestOpen: (dealId: string) => void;
}

const Ctx = createContext<WorkspaceValue | null>(null);

let seq = 0;
const newId = () => `${Date.now().toString(36)}-${(seq++).toString(36)}`;

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Persisted>(load);
  const [openRequest, setOpenRequest] = useState<{ dealId: string; n: number } | null>(null);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* storage full or blocked: the workspace still works for this session */
    }
  }, [state]);

  const user = USERS.find((u) => u.id === state.userId) ?? USERS[0];

  const log = useCallback<WorkspaceValue['log']>((category, action, target, detail, opts) => {
    setState((s) => {
      const u = USERS.find((x) => x.id === s.userId) ?? USERS[0];
      const entry: AuditEntry = { id: newId(), at: new Date().toISOString(), userId: u.id, userName: u.name, role: u.role, category, action, target, detail };
      return { ...s, audit: appendAudit(s.audit, entry, opts?.coalesce) };
    });
  }, []);

  const setUserId = useCallback(
    (id: string) => {
      const u = USERS.find((x) => x.id === id);
      if (!u) return;
      setState((s) => ({ ...s, userId: id }));
      log('workspace', 'Signed in', WORKSPACE_NAME, `${u.name} (${u.role})`);
    },
    [log],
  );

  const signIn = useCallback(
    (email: string, password: string) => {
      const acct = checkDemoLogin(email, password);
      if (!acct) return 'That email and password don’t match a demo account.';
      const u = USERS.find((x) => x.id === acct.userId)!;
      setState((s) => ({ ...s, userId: u.id, signedInAt: new Date().toISOString() }));
      log('workspace', 'Signed in', WORKSPACE_NAME, `${u.name} (${u.role}) with ${acct.email}`);
      return null;
    },
    [log],
  );

  const signOut = useCallback(() => {
    log('workspace', 'Signed out', WORKSPACE_NAME, 'Session ended');
    setState((s) => ({ ...s, signedInAt: null }));
  }, [log]);

  const saveDeal = useCallback((d: PipelineDeal) => setState((s) => ({ ...s, deals: upsertDeal(s.deals, d) })), []);

  const stateRef = useRef(state);
  stateRef.current = state;

  const setStage = useCallback(
    (id: string, stage: PipelineStage) => {
      const d = stateRef.current.deals.find((x) => x.id === id);
      if (!d || d.stage === stage) return;
      const now = new Date().toISOString();
      setState((s) => ({ ...s, deals: s.deals.map((x) => (x.id === id ? { ...x, stage, updatedAt: now } : x)) }));
      log('pipeline', 'Moved stage', d.name, `${d.stage} → ${stage}`);
    },
    [log],
  );

  const setApproval = useCallback((dealId: string, a: Approval) => setState((s) => ({ ...s, approvals: { ...s.approvals, [dealId]: a } })), []);

  const reset = useCallback(() => {
    try {
      localStorage.removeItem(KEY);
    } catch {
      /* ignore */
    }
    first.current = true;
    setState(fresh());
  }, []);

  const requestOpen = useCallback((dealId: string) => setOpenRequest((r) => ({ dealId, n: (r?.n ?? 0) + 1 })), []);

  const value = useMemo<WorkspaceValue>(
    () => ({
      user,
      signedIn: !!state.signedInAt,
      signIn,
      signOut,
      setUserId,
      audit: state.audit,
      log,
      deals: state.deals,
      saveDeal,
      setStage,
      approvals: state.approvals,
      setApproval,
      reset,
      openRequest,
      requestOpen,
    }),
    [user, state.signedInAt, signIn, signOut, setUserId, state.audit, log, state.deals, saveDeal, setStage, state.approvals, setApproval, reset, openRequest, requestOpen],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWorkspace(): WorkspaceValue {
  const c = useContext(Ctx);
  if (!c) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return c;
}
