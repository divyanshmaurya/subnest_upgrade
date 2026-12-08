import { useMemo } from 'react';
import { useLeasing } from '../state/LeasingState';
import { pipelineByStage, STAGES, vacancyByBuilding } from '../../shared/leasing';
import { fmtPct, fmtSf } from '../../shared/format';
import { BarList } from '../components/BarList';
import { Button, Card } from '../components/ui';
import { Num } from '../components/Provenance';

export function LeasingDashboard() {
  const l = useLeasing();
  const BUILDINGS = l.buildings;
  const SUITES = l.suites.filter((s) => s.status === 'vacant');
  const vacancy = useMemo(() => vacancyByBuilding(BUILDINGS, SUITES), [BUILDINGS, SUITES]);
  const pipeline = pipelineByStage(l.views.map((v) => ({ band: v.score?.band ?? null, sent: !!v.sentAt })));
  const unanalyzed = l.views.filter((v) => !v.analysis).length;
  const working = l.views.some((v) => v.status === 'working');
  const totalVacant = vacancy.reduce((s, v) => s + v.vacantSf, 0);
  const totalSf = BUILDINGS.reduce((s, b) => s + b.totalSf, 0);

  return (
    <div className="grid grid-cols-1 gap-4 sm:gap-5 md:grid-cols-2">
      <Card
        title="Vacancy by building"
        subtitle={
          <>
            Portfolio:{' '}
            <Num prov={{ kind: 'formula', label: 'Portfolio vacancy', formula: 'Vacant SF ÷ total SF, all buildings', calc: `${fmtSf(totalVacant)} ÷ ${fmtSf(totalSf)} = ${fmtPct(totalVacant / totalSf, 1)}` }}>
              {totalSf ? fmtPct(totalVacant / totalSf, 1) : '—'}
            </Num>{' '}
            vacant across {SUITES.length} suites
          </>
        }
      >
        <BarList
          ariaLabel="Vacancy by building"
          rows={vacancy.map((v) => ({
            key: v.building.id,
            label: (
              <>
                {v.building.name} <span className="text-slate-400">· {v.building.submarket}</span>
              </>
            ),
            value: v.vacancy,
            display: fmtPct(v.vacancy, 1),
            detail: `${fmtSf(v.vacantSf)} vacant of ${fmtSf(v.building.totalSf)} in ${v.suites} suite${v.suites === 1 ? '' : 's'}`,
          }))}
        />
      </Card>
      <Card
        title="Pipeline by stage"
        subtitle={`${l.views.length} inquiries · stage comes from the computed lead score`}
        actions={
          unanalyzed > 0 ? (
            <Button size="sm" variant="secondary" loading={working} onClick={() => void l.analyzeAll()}>
              Analyze all ({unanalyzed})
            </Button>
          ) : undefined
        }
      >
        <BarList
          ariaLabel="Pipeline by stage"
          max={Math.max(1, l.views.length)}
          rows={STAGES.map((s) => ({
            key: s,
            label: s === 'New' ? 'New (not analyzed)' : s === 'Replied' ? 'Replied (approved)' : s,
            value: pipeline[s],
            display: String(pipeline[s]),
          }))}
        />
      </Card>
    </div>
  );
}
