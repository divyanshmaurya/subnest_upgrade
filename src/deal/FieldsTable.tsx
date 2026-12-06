import { useDeal } from '../state/DealState';
import { FIELD_DEFS, type FieldKey, type FieldValue } from '../../shared/types';
import { Badge, Card, StatusIcon } from '../components/ui';
import { Num } from '../components/Provenance';
import { EditableValue } from '../components/EditableValue';
import { fieldProv } from './provenance';

export function FieldsTable() {
  const d = useDeal();
  if (!d.extraction) return null;
  const fields = d.extraction.fields;

  const renderRow = (def: (typeof FIELD_DEFS)[number]) => {
    const key = def.key as FieldKey;
    const f = fields[key];
    const reasons = d.review?.fields[key] ?? [];
    const numeric = def.kind !== 'text' && def.kind !== 'date';
    const prefix = def.kind === 'money' ? '$' : undefined;
    const suffix = def.kind === 'percent' ? '%' : def.kind === 'sf' ? 'SF' : undefined;
    return (
      <li
        key={key}
        className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 border-t border-slate-100 py-2 sm:grid-cols-[minmax(130px,170px)_1fr_auto]"
      >
        <span className="text-[13px] font-medium text-slate-700">{def.label}</span>
        <span className="flex items-center justify-end gap-2 sm:order-3">
          <Num prov={fieldProv(key, f, d.sourceText)} className="text-[12px] text-slate-600">
            Source
          </Num>
          {reasons.length ? (
            <Badge tone="warn" title={reasons.join('\n')}>
              <StatusIcon tone="warn" /> Review
            </Badge>
          ) : f.edited ? (
            <Badge tone="info">Edited</Badge>
          ) : (
            <span
              className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
              title={`${f.confidence === 'high' ? 'High' : 'Low'} confidence`}
              aria-label={`${f.confidence === 'high' ? 'High' : 'Low'} confidence`}
            >
              <StatusIcon tone="ok" />
            </span>
          )}
        </span>
        <div className="col-span-2 sm:order-2 sm:col-span-1">
          <EditableValue
            ariaLabel={def.label}
            kind={def.kind === 'date' ? 'date' : numeric ? 'number' : 'text'}
            value={f.value as FieldValue | null}
            prefix={prefix}
            suffix={suffix}
            decimals={def.kind === 'percent' ? 1 : 0}
            flagged={reasons.length > 0}
            onCommit={(v) => d.updateField(key, v)}
          />
        </div>
      </li>
    );
  };

  const reviewList = Object.entries(d.review?.fields ?? {});

  return (
    <Card title="Extracted fields" subtitle="Every field is editable. Tap “Source” to see the exact quote it came from.">
      {reviewList.length > 0 && (
        <ul className="mb-3 space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
          {reviewList.map(([k, reasons]) => (
            <li key={k}>
              <span className="font-semibold">{FIELD_DEFS.find((x) => x.key === k)?.label}:</span> {reasons?.join('; ')}
            </li>
          ))}
        </ul>
      )}
      <h4 className="pb-1 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">Financials</h4>
      <ul>{FIELD_DEFS.filter((x) => x.group === 'financials').map(renderRow)}</ul>
      <h4 className="pt-4 pb-1 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">Property</h4>
      <ul>{FIELD_DEFS.filter((x) => x.group === 'property').map(renderRow)}</ul>
    </Card>
  );
}
