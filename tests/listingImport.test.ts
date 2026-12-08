import { describe, expect, it } from 'vitest';
import { buildAddressIndex } from '../shared/addressMatch.js';
import { medianPpsf, parseListings, splitRow } from '../shared/listingImport.js';

// Synthetic buildings; BBLs are made up.
const idx = buildAddressIndex([
  { bbl: '1000000001', address: '529 5 AVENUE' },
  { bbl: '1000000002', address: '250 WEST 57 STREET' },
]);

describe('splitRow', () => {
  it('handles quotes, escaped quotes and tabs', () => {
    expect(splitRow('"529 Fifth Ave, NY",45000000,2026-11-02')).toEqual(['529 Fifth Ave, NY', '45000000', '2026-11-02']);
    expect(splitRow('a,"say ""hi""",c')).toEqual(['a', 'say "hi"', 'c']);
    expect(splitRow('529 Fifth Ave\t$45,000,000\t11/2/2026')).toEqual(['529 Fifth Ave', '$45,000,000', '11/2/2026']);
  });
});

describe('parseListings', () => {
  it('matches rows with a header to buildings', () => {
    const r = parseListings('Address,Asking price,Date listed,Link\n"529 Fifth Avenue",45000000,2026-11-02,https://example.com/a\n250 W 57th St,,,', idx);
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ row: 2, bbl: '1000000001', askingPrice: 45000000, listedOn: '2026-11-02', sourceUrl: 'https://example.com/a', errors: [] });
    expect(r[1]).toMatchObject({ row: 3, bbl: '1000000002', askingPrice: null, errors: [] });
  });
  it('reads rows without a header in the documented column order', () => {
    const r = parseListings('529 5th Ave\t$45,000,000\t2026-11-02', idx);
    expect(r[0]).toMatchObject({ row: 1, bbl: '1000000001', askingPrice: 45000000 });
  });
  it('returns unmatched and malformed rows with reasons', () => {
    const r = parseListings('address,price,date,link\n1 Nowhere Lane,abc,not a date,ftp://x\n,100,,', idx);
    expect(r[0].bbl).toBeNull();
    expect(r[0].errors.join(' ')).toMatch(/not a number/);
    expect(r[0].errors.join(' ')).toMatch(/not understood/);
    expect(r[0].errors.join(' ')).toMatch(/http/);
    expect(r[0].errors.join(' ')).toMatch(/Not matched/);
    expect(r[1].errors).toContain('No address');
  });
  it('returns nothing for empty text', () => {
    expect(parseListings('  \n ', idx)).toEqual([]);
  });
});

describe('medianPpsf', () => {
  it('takes the median price per gross SF and skips rows without area', () => {
    expect(medianPpsf([{ price: 1000, grossSf: 10 }, { price: 3000, grossSf: 10 }, { price: 5, grossSf: null }])).toEqual({ median: 200, n: 2 });
    expect(medianPpsf([])).toBeNull();
  });
});
