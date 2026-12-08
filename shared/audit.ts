// The audit trail: who did what, when, to which deal. Entries are append-only; repeated
// edits of the same thing by the same person within a short window are folded into one
// entry so a slider drag does not write fifty lines.

export type AuditCategory = 'deal' | 'memo' | 'approval' | 'pipeline' | 'export' | 'leasing' | 'ask' | 'workspace' | 'market';

export interface AuditEntry {
  id: string;
  /** ISO timestamp */
  at: string;
  userId: string;
  userName: string;
  role: string;
  category: AuditCategory;
  action: string;
  /** What it was done to, e.g. the deal name. */
  target: string;
  detail: string;
  /** How many edits were folded into this entry. */
  count?: number;
}

export const COALESCE_MS = 20_000;
export const MAX_ENTRIES = 500;

export function appendAudit(log: AuditEntry[], e: AuditEntry, coalesceKey?: boolean): AuditEntry[] {
  const last = log[0];
  if (
    coalesceKey &&
    last &&
    last.userId === e.userId &&
    last.action === e.action &&
    last.target === e.target &&
    Date.parse(e.at) - Date.parse(last.at) < COALESCE_MS
  ) {
    return [{ ...last, at: e.at, detail: e.detail, count: (last.count ?? 1) + 1 }, ...log.slice(1)];
  }
  return [e, ...log].slice(0, MAX_ENTRIES);
}

function csvCell(v: string | number): string {
  const s = String(v);
  // Neutralize spreadsheet formulas and quote anything with separators.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function auditCsv(log: AuditEntry[]): string {
  const head = ['Time (UTC)', 'User', 'Role', 'Category', 'Action', 'Target', 'Detail', 'Edits'];
  const rows = log.map((e) => [e.at, e.userName, e.role, e.category, e.action, e.target, e.detail, e.count ?? 1]);
  return [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
