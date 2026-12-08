import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { buildMemo, NOT_IN_RECORD } from '../shared/buildingMemo';
import type { Building, Manifest, RecordSourceId } from '../shared/records/types';
import { MemoView } from '../src/pages/MemoPage';

const dir = 'public/data/records';
const manifest = JSON.parse(readFileSync(`${dir}/manifest.json`, 'utf8')) as Manifest;
const rowsOf = <T,>(id: string): T[] => {
  const file = manifest.sources.find((s) => s.id === id)?.file;
  return file ? (JSON.parse(readFileSync(`${dir}/${file}`, 'utf8')) as { rows: T[] }).rows : [];
};

const buildings = rowsOf<Building>('pluto');
const byBbl = new Map(buildings.map((b) => [b.bbl, b]));
const loaded = new Set(manifest.sources.filter((s) => s.file && s.rows > 0).map((s) => s.id as RecordSourceId));

function memoFor(address: string) {
  const b = buildings.find((x) => x.address === address)!;
  return buildMemo({
    building: b,
    manifest,
    documents: rowsOf('acris'),
    reports: rowsOf('benchmarking'),
    loans: rowsOf('sec'),
    liens: rowsOf('liens'),
    charges: rowsOf('charges'),
    storefronts: rowsOf('storefronts'),
    facades: rowsOf('facades'),
    violations: rowsOf('violations'),
    sales: rowsOf('sales'),
    byBbl,
    rates: rowsOf<never>('rates')[0] ?? null,
    loaded,
    now: '2026-12-08T12:00:00Z',
  });
}

/** The text of an HTML fragment, tags removed. */
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

describe('building memo', () => {
  for (const address of ['125 PARK AVENUE', '28 LIBERTY STREET']) {
    it(`renders ${address} with a source on every section that shows a number`, () => {
      const memo = memoFor(address);
      expect(memo.address).toBe(address);
      expect(memo.asOf).not.toBe(NOT_IN_RECORD);
      const html = renderToStaticMarkup(createElement(MemoView, { memo }));
      expect(html).toContain(`Public records as of ${memo.asOf}`);

      const sections = [...html.matchAll(/<section[^>]*data-section="([^"]+)"[^>]*data-source="([^"]*)"[^>]*>([\s\S]*?)<\/section>/g)];
      expect(sections.length).toBe(memo.sections.length);
      for (const [, id, source, body] of sections) {
        // Take the section's own source line out, then look for numbers in what is left.
        const rest = text(body.replace(/<span class="memo-source[^"]*">[\s\S]*?<\/span>/, ''));
        if (/\d/.test(rest)) {
          expect(source.trim().length, `section ${id} shows numbers but names no source`).toBeGreaterThan(5);
          expect(source).not.toBe('Public records');
        }
      }

      // Outside the sections, only identifiers (address, ZIP) and the heading's dates (today, the records' date).
      const outside = text(html.replace(/<section[\s\S]*?<\/section>/g, ''))
        .replace(memo.address, '')
        .replace(memo.subtitle, '')
        .replace(memo.date, '')
        .replace(`Public records as of ${memo.asOf}`, '');
      expect(outside).not.toMatch(/\d/);

      // Nothing made up: no blank, NaN or undefined values, and no bare zero standing in for a missing fact.
      for (const s of memo.sections) for (const f of s.facts) {
        expect(f.value).not.toMatch(/NaN|undefined|null|^—$|^\$0$|^0 SF$/);
        expect(f.value.trim()).not.toBe('');
      }
    });
  }

  it('shows only sections with data, and comps with their median', () => {
    const memo = memoFor('125 PARK AVENUE');
    const ids = memo.sections.map((s) => s.id);
    expect(ids[0]).toBe('building');
    expect(ids).toContain('target');
    expect(ids[ids.length - 1]).toBe('sources');
    const comps = memo.sections.find((s) => s.id === 'comps');
    expect(comps?.table?.rows.length).toBeGreaterThan(0);
    expect(comps!.table!.rows.length).toBeLessThanOrEqual(5);
    expect(comps!.facts[0].label).toMatch(/Median \$\/SF \(\d+ sales? within/);
    if (!loaded.has('sec')) expect(ids).not.toContain('loan');
    expect(memo.sources.every((s) => s.name && s.url)).toBe(true);
  });
});
