// Which copy of each public-record source to use: the synced copy on AWS or the copy bundled with
// the site. Chosen per source, so a sync run that loaded only some sources never hides data the
// bundled copy has: an AWS source is used only when it actually loaded and is at least as fresh.

import type { Manifest, ManifestSource } from './types.js';

export type SourceOrigin = 'aws' | 'bundled';
export type ManifestOrigin = SourceOrigin | 'mixed';

const has = (s: ManifestSource | undefined): s is ManifestSource =>
  !!s && s.file != null && s.rows > 0 && (s.state === 'loaded' || s.state === 'skipped' || s.state === 'failed');

export function pickManifest(
  bundled: Manifest | null,
  aws: Manifest | null,
): { manifest: Manifest | null; from: Record<string, SourceOrigin>; origin: ManifestOrigin | null; awsNote: string | null } {
  if (!bundled && !aws) return { manifest: null, from: {}, origin: null, awsNote: null };
  if (!aws) return { manifest: bundled, from: Object.fromEntries(bundled!.sources.map((s) => [s.id, 'bundled' as const])), origin: 'bundled', awsNote: null };
  if (!bundled) return { manifest: aws, from: Object.fromEntries(aws.sources.map((s) => [s.id, 'aws' as const])), origin: 'aws', awsNote: null };

  const ids = [...bundled.sources.map((s) => s.id), ...aws.sources.map((s) => s.id).filter((id) => !bundled.sources.some((b) => b.id === id))];
  const from: Record<string, SourceOrigin> = {};
  const sources: ManifestSource[] = [];
  for (const id of ids) {
    const b = bundled.sources.find((s) => s.id === id);
    const a = aws.sources.find((s) => s.id === id);
    const useAws = has(a) && (!has(b) || (a.lastFetch ?? '') >= (b.lastFetch ?? ''));
    const pick = useAws ? a! : (b ?? a)!;
    from[id] = useAws || !b ? 'aws' : 'bundled';
    sources.push(pick);
  }
  const withData = sources.filter(has);
  const fromAws = withData.filter((s) => from[s.id] === 'aws').length;
  const origin: ManifestOrigin = fromAws === 0 ? 'bundled' : fromAws === withData.length ? 'aws' : 'mixed';
  const awsNote =
    origin === 'aws' ? null : origin === 'bundled' ? 'The bundled copy is as new or newer for every source.' : `The synced copy on AWS is used for ${fromAws} of ${withData.length} sources; the bundled copy for the rest.`;
  const generatedAt = origin === 'bundled' ? bundled.generatedAt : [bundled.generatedAt, aws.generatedAt].sort().at(-1)!;
  return { manifest: { ...bundled, generatedAt, origin: origin === 'bundled' ? 'bundled' : 'aws', sources }, from, origin, awsNote };
}
