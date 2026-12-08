// The public share page: what a workspace publishes (its published suites, no tenant names or
// rents in place) and what a visitor sends back. The database serves and accepts these only
// through get_share_page() and submit_share_inquiry() in supabase/schema.sql.

import type { Availability } from './availabilities.js';
import type { Building, Inquiry } from './types.js';

/** One suite as the public sees it. Mirrors the fields get_share_page() whitelists. */
export interface SharedSuite {
  building: string;
  address: string;
  submarket: string;
  suite: string;
  floor: string;
  sf: number | null;
  /** ISO date; '' = now. */
  available: string;
  askingRent: number | null;
  features: string;
}

export interface SharePageData {
  title: string;
  updatedAt: string;
  suites: SharedSuite[];
}

export interface ShareInquiryRow {
  id: string;
  created_at: string;
  name: string;
  company: string;
  email: string;
  size: string;
  timing: string;
  suite: string;
  message: string;
}

export interface ShareForm {
  name: string;
  company: string;
  email: string;
  size: string;
  timing: string;
  suite: string;
  message: string;
  /** Honeypot: hidden from people, filled by bots. */
  website: string;
}

export const SHARE_LIMITS = { name: 120, company: 120, email: 200, size: 60, timing: 60, suite: 120, message: 2000 } as const;
export const TOKEN_RE = /^[0-9a-f]{64}$/;

/** The token in /app/share/<token>, or null if this isn't a share link. */
export function shareTokenFromPath(path: string): string | null {
  const m = /^\/app\/share\/([^/?#]+)\/?$/.exec(path);
  return m ? m[1].toLowerCase() : null;
}

/** The published suites, as written to share_pages.suites (sorted by building, then suite). */
export function toSharedSuites(suites: Availability[], buildings: Building[]): SharedSuite[] {
  return suites
    .filter((s) => s.published)
    .map((s) => {
      const b = buildings.find((x) => x.id === s.buildingId);
      return {
        building: (b?.name ?? '').slice(0, 120),
        address: (b?.address ?? '').slice(0, 160),
        submarket: (b?.submarket ?? '').slice(0, 60),
        suite: String(s.suite).slice(0, 60),
        floor: s.floor ? String(s.floor).slice(0, 20) : '',
        sf: Number.isFinite(s.sf) && s.sf > 0 ? Math.round(s.sf) : null,
        available: s.status === 'vacant' ? '' : s.availableDate.slice(0, 10),
        askingRent: s.askingRent != null && Number.isFinite(s.askingRent) && s.askingRent > 0 ? s.askingRent : null,
        features: (s.features ?? '').slice(0, 160),
      };
    })
    .sort((a, b) => a.building.localeCompare(b.building) || a.suite.localeCompare(b.suite, undefined, { numeric: true }))
    .slice(0, 300);
}

/** Same check the database makes, so the visitor sees the problem before sending. */
export function validateShareForm(f: ShareForm): string | null {
  if (!f.name.trim()) return 'Please add your name.';
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim())) return 'Please add a valid email.';
  for (const [k, max] of Object.entries(SHARE_LIMITS)) {
    if ((f[k as keyof ShareForm] ?? '').length > max) return `${k[0].toUpperCase()}${k.slice(1)} is too long (up to ${max} characters).`;
  }
  return null;
}

/** A share-page inquiry as a Leasing inbox item. */
export function inquiryFromShare(r: ShareInquiryRow): Inquiry {
  const lines = [
    r.company && `Company: ${r.company}`,
    r.size && `Size: ${r.size}`,
    r.timing && `Timing: ${r.timing}`,
    r.suite && `Suite: ${r.suite}`,
  ].filter(Boolean);
  return {
    id: `share-${r.id}`,
    channel: 'Share page',
    from: `${r.name} <${r.email}>`,
    receivedAt: r.created_at,
    subject: r.suite ? `Inquiry about ${r.suite}` : `Inquiry from ${r.company || r.name}`,
    body: [r.message.trim(), lines.length ? `\n${lines.join('\n')}` : '', `\n${r.name}${r.company ? `, ${r.company}` : ''}\n${r.email}`].filter(Boolean).join('\n').trim(),
  };
}

export function isMissingShareTable(e: { code?: string; message?: string } | null | undefined): boolean {
  if (!e) return false;
  if (e.code === '42P01' || e.code === 'PGRST205' || e.code === 'PGRST202' || e.code === '42883') return true;
  return /share_(pages|inquiries)|get_share_page|submit_share_inquiry/i.test(e.message ?? '') && /does not exist|could not find/i.test(e.message ?? '');
}

/** Order-stable fingerprint (jsonb reorders keys, so compare values, not JSON text). */
export function suitesKey(list: SharedSuite[] | null | undefined): string {
  return JSON.stringify((list ?? []).map((s) => [s.building, s.address, s.submarket, s.suite, s.floor, s.sf ?? null, s.available, s.askingRent ?? null, s.features]));
}
