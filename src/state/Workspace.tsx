import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { appendAudit, type AuditCategory, type AuditEntry } from '../../shared/audit';
import { upsertDeal, type PipelineDeal, type PipelineStage } from '../../shared/pipeline';
import { SAMPLE_PIPELINE } from '../data/pipeline';

// The demo workspace: who is signed in (a role switcher stands in for SSO), the deal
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
  v: 1;
  userId: string;
  audit: AuditEntry[];
  deals: PipelineDeal[];
  approvals: Record<string, Approval>;
}

const KEY = 'subnest.workspace.v1';

function fresh(): Persisted {
  return { v: 1, userId: USERS[0].id, audit: [], deals: SAMPLE_PIPELINE, approvals: {} };
}

function load(): Persisted {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return fresh();
    const p = JSON.parse(raw) as Persisted;
    if (p?.v !== 1 || !Array.isArray(p.deals) || !Array.isArray(p.audit)) return fresh();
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
  setUserId: (id: string) => void;
  audit: AuditEntry[];
  log: (category: AuditCategory, action: string, target: string, detail: string, opts?: { coalesce?: boolean }) => void;
  deals: PipelineDeal[];
  saveDeal: (d: PipelineDeal) => void;
  setStage: (id: string, stage: PipelineStage) => void;
  approvals: Record<string, Approval>;
  setApproval: (dealId: string, a: Approval) => void;
  reset: () => void;
  /** Ask Deal Desk to load the sample memo (set by the Pipeline, read by Deal Desk). */
  openRequest: number;
  requestOpenSample: () => void;
}

const Ctx = createContext<WorkspaceValue | null>(null);

let seq = 0;
const newId = () => `${Date.now().toString(36)}-${(seq++).toString(36)}`;

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Persisted>(load);
  const [openRequest, setOpenRequest] = useState(0);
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

  const requestOpenSample = useCallback(() => setOpenRequest((n) => n + 1), []);

  const value = useMemo<WorkspaceValue>(
    () => ({
      user,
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
      requestOpenSample,
    }),
    [user, setUserId, state.audit, log, state.deals, saveDeal, setStage, state.approvals, setApproval, reset, openRequest, requestOpenSample],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWorkspace(): WorkspaceValue {
  const c = useContext(Ctx);
  if (!c) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return c;
}
