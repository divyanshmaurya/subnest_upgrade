import { useState } from 'react';
import type { PipelineDeal } from '../../shared/pipeline';
import type { BuildingRecords } from '../../shared/portfolio';
import type { Building } from '../../shared/records/types';
import { Button } from '../components/ui';
import { usePortfolioOptional } from '../state/Portfolio';

/**
 * "Add to portfolio" for a building in the public record or a Closed pipeline deal. Renders
 * nothing outside PortfolioProvider or when the `assets` table is missing.
 */
export function AddToPortfolioButton({
  building,
  records,
  deal,
  onAdded,
  size = 'sm',
}: {
  building?: Building;
  records?: BuildingRecords | null;
  deal?: PipelineDeal;
  onAdded?: (assetId: string) => void;
  size?: 'sm' | 'md';
}) {
  const p = usePortfolioOptional();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!p || p.missingTable || (!building && !deal)) return null;
  const existing = building ? p.findByBbl(building.bbl) : deal ? p.findByDeal(deal.id) : undefined;
  if (existing)
    return (
      <Button size={size} variant="secondary" disabled>
        In portfolio ✓
      </Button>
    );
  const run = async () => {
    setBusy(true);
    setFailed(false);
    const a = building ? await p.addFromBuilding(building, records) : deal ? await p.addFromDeal(deal) : null;
    setBusy(false);
    if (a) onAdded?.(a.id);
    else setFailed(true);
  };
  return (
    <Button size={size} variant="secondary" loading={busy} onClick={() => void run()} title={failed ? 'Not saved. Try again.' : undefined}>
      {failed ? 'Try again' : deal ? 'Move to portfolio' : 'Add to portfolio'}
    </Button>
  );
}
