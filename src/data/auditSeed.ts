// Synthetic history for the audit trail, so a new demo workspace shows two weeks of activity.
import type { AuditEntry, AuditCategory } from '../../shared/audit';

const P: Record<string, [string, string]> = {
  'u-avery': ['Avery Chen', 'Analyst'],
  'u-morgan': ['Morgan Ellis', 'Principal'],
  'u-riley': ['Riley Okafor', 'Analyst'],
};

type Seed = [at: string, user: keyof typeof P, category: AuditCategory, action: string, target: string, detail: string];

const SEED: Seed[] = [
  ['2026-11-18T22:15:00Z', 'u-morgan', 'pipeline', 'Moved stage', 'Harbor Ninety', 'IC review → LOI'],
  ['2026-11-19T15:02:00Z', 'u-avery', 'deal', 'Extracted offering memo', 'The Ashgrove', '36 rent roll rows from The Ashgrove memo (synthetic)'],
  ['2026-11-19T15:40:00Z', 'u-avery', 'deal', 'Changed returns assumptions', 'The Ashgrove', '7-year hold, 70% renewal, 8 months downtime'],
  ['2026-11-20T18:12:00Z', 'u-avery', 'approval', 'Submitted memo to IC', 'The Ashgrove', 'Gross rent and occupancy flagged for review'],
  ['2026-11-21T16:30:00Z', 'u-morgan', 'approval', 'Approved memo', 'The Ashgrove', 'Approve for LOI; confirm the signed-not-commenced lease in diligence'],
  ['2026-11-21T21:10:00Z', 'u-morgan', 'pipeline', 'Moved stage', 'The Ashgrove', 'IC review → LOI'],
  ['2026-11-24T14:05:00Z', 'u-avery', 'deal', 'Extracted offering memo', 'Marlowe Yard', '9 rent roll rows from Marlowe Yard memo (synthetic)'],
  ['2026-11-24T14:31:00Z', 'u-avery', 'export', 'Exported underwriting', 'Marlowe Yard', 'Marlowe Yard - SubNest underwriting.xlsx (5 sheets)'],
  ['2026-11-26T15:45:00Z', 'u-avery', 'pipeline', 'Moved stage', 'Marlowe Yard', 'Underwriting → IC review'],
  ['2026-11-28T19:05:00Z', 'u-riley', 'pipeline', 'Added to pipeline', '14 Ostler Street', 'Teaser received from the broker'],
  ['2026-11-30T16:20:00Z', 'u-avery', 'pipeline', 'Added to pipeline', 'Pellridge Commons', 'Off-market introduction'],
  ['2026-12-01T14:00:00Z', 'u-avery', 'pipeline', 'Moved stage', 'The Calloway Building', 'Screening → Underwriting'],
  ['2026-12-03T14:10:00Z', 'u-riley', 'pipeline', 'Added to pipeline', 'Tolliver Exchange', 'Teaser only'],
];

export const AUDIT_SEED: AuditEntry[] = SEED.map(([at, u, category, action, target, detail], i) => ({
  id: `seed-${i}`,
  at,
  userId: u,
  userName: P[u][0],
  role: P[u][1],
  category,
  action,
  target,
  detail,
})).reverse();
