// Availabilities from the portfolio's rent rolls: vacant suites, and suites whose lease ends
// within 12 months ("Coming available"). Leasing's suite matching and the availability report
// use these, so nothing in Leasing is sample data.

import type { Asset } from './portfolio.js';
import type { Building, Suite } from './types.js';

export interface Availability extends Suite {
  assetId: string;
  rowId: string;
  status: 'vacant' | 'coming';
  published: boolean;
  /** Tenant whose lease ends, for "Coming available". */
  tenant: string | null;
}

const addMonths = (iso: string, m: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + m);
  return d.toISOString().slice(0, 10);
};
const dayAfter = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

export function availabilities(assets: Asset[], today: string): { buildings: Building[]; suites: Availability[] } {
  const horizon = addMonths(today, 12);
  const buildings: Building[] = [];
  const suites: Availability[] = [];
  for (const a of assets) {
    const floors = a.rentRoll.reduce((m, r) => Math.max(m, Number.parseInt(r.floor, 10) || 0), 0);
    buildings.push({ id: a.id, name: a.name, address: a.address, submarket: a.submarket ?? 'Manhattan', totalSf: a.rentableSf ?? a.grossSf ?? 0, floors });
    for (const r of a.rentRoll) {
      if (!r.sf || r.sf <= 0) continue;
      const vacant = r.vacant || !r.tenant.trim() || /^vacant$/i.test(r.tenant.trim());
      const ending = !vacant && r.leaseEnd && r.leaseEnd <= horizon;
      if (!vacant && !ending) continue;
      const l = a.availability?.[r.id];
      suites.push({
        id: `${a.id}:${r.id}`,
        assetId: a.id,
        rowId: r.id,
        buildingId: a.id,
        suite: r.suite || '—',
        floor: Number.parseInt(r.floor, 10) || 0,
        sf: r.sf,
        askingRent: l?.askingRent ?? null,
        availableDate: vacant ? today : r.leaseEnd! < today ? today : dayAfter(r.leaseEnd!),
        features: l?.features || undefined,
        status: vacant ? 'vacant' : 'coming',
        published: l?.published ?? false,
        tenant: vacant ? null : r.tenant,
      });
    }
  }
  suites.sort((x, y) => x.availableDate.localeCompare(y.availableDate) || y.sf - x.sf);
  return { buildings, suites };
}
