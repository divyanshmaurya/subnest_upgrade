import { useDeal } from '../state/DealState';
import { Badge, Card, StatusIcon } from '../components/ui';
import { Num } from '../components/Provenance';
import { fieldProv } from './provenance';

export function CrossChecks() {
  const d = useDeal();
  if (!d.metrics) return null;
  const checks = d.metrics.checks;
  const mismatches = checks.filter((c) => c.status === 'mismatch').length;
  const reviewCount = Object.keys(d.review?.fields ?? {}).length + Object.keys(d.review?.rows ?? {}).length;

  return (
    <Card
      title="Cross-checks"
      subtitle="Rent roll totals vs. the memo's stated totals. Anything more than 2% apart is flagged."
      actions={
        mismatches > 0 ? (
          <Badge tone="warn">
            <StatusIcon tone="warn" /> {mismatches} mismatch{mismatches > 1 ? 'es' : ''}
          </Badge>
        ) : (
          <Badge tone="ok">
            <StatusIcon tone="ok" /> All reconcile
          </Badge>
        )
      }
    >
      <ul className="divide-y divide-slate-100">
        {checks.map((c) => (
          <li key={c.key} className="flex flex-col gap-1.5 py-2.5 first:pt-0 last:pb-0">
            <div className="flex min-w-0 items-center gap-2">
              {c.status === 'ok' ? (
                <Badge tone="ok">
                  <StatusIcon tone="ok" /> OK
                </Badge>
              ) : c.status === 'mismatch' ? (
                <Badge tone="warn">
                  <StatusIcon tone="warn" /> Needs review
                </Badge>
              ) : (
                <Badge tone="neutral">Missing</Badge>
              )}
              <span className="text-[13px] font-medium text-slate-800">{c.label}</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 pl-0.5 text-[13px] text-slate-600 tabular-nums">
              <span>
                Stated{' '}
                {d.extraction ? (
                  <Num prov={fieldProv(c.fields[0], d.extraction.fields[c.fields[0]], d.sourceText)} className="font-medium text-slate-900">
                    {c.statedDisplay}
                  </Num>
                ) : (
                  c.statedDisplay
                )}
              </span>
              <span>
                Computed{' '}
                <Num prov={{ kind: 'formula', label: c.label, formula: c.explanation }} className="font-medium text-slate-900">
                  {c.computedDisplay}
                </Num>
              </span>
              <span className={c.status === 'mismatch' ? 'font-medium text-amber-800' : ''}>Δ {c.diffDisplay}</span>
            </div>
          </li>
        ))}
      </ul>
      {reviewCount > 0 && (
        <p className="mt-3 text-[12px] text-slate-500">
          {reviewCount} item{reviewCount > 1 ? 's are' : ' is'} marked <span className="font-medium text-amber-800">Needs review</span>{' '}
          below. Edit a value and every metric recalculates.
        </p>
      )}
    </Card>
  );
}
