import { describe, expect, it } from 'vitest';
import {
  CONVERSION_INPUT_META,
  DEFAULT_CONVERSION_INPUTS,
  conversionInputs,
  conversionSensitivity,
  underwriteConversion,
} from '../shared/conversionUnderwrite.js';

describe('defaults', () => {
  it('match the spec and are tagged as assumptions', () => {
    expect(DEFAULT_CONVERSION_INPUTS).toMatchObject({
      purchasePrice: null,
      closingCostPct: 0.03,
      hardCostPsf: 400,
      softCostPct: 0.2,
      contingencyPct: 0.05,
      constructionLtc: 0.6,
      constructionRate: 0.08,
      constructionMonths: 24,
      avgDrawPct: 0.5,
      efficiency: 0.8,
      avgHomeNetSf: 625,
      marketRentPsf: 90,
      affordableShare: 0.25,
      affordableRentPct: 0.4,
      vacancy: 0.05,
      opexPerHome: 12_000,
      taxPsf: 14,
      exitCap: 0.05,
    });
    for (const k of Object.keys(DEFAULT_CONVERSION_INPUTS) as (keyof typeof DEFAULT_CONVERSION_INPUTS)[]) {
      if (k !== 'purchasePrice') expect(CONVERSION_INPUT_META[k].assumption).toBe(true);
    }
  });
});

describe('underwriteConversion', () => {
  const base = conversionInputs(200_000, 'prime');

  it('homes, rent, NOI and the exemption', () => {
    const u = underwriteConversion(base);
    expect(u.homes).toBe(256); // 160,000 net SF ÷ 625
    expect(u.homesAffordable).toBe(64);
    expect(u.homesMarket).toBe(192);
    expect(u.grossRent).toBeCloseTo(192 * 56_250 + 64 * 56_250 * 0.4, 6);
    expect(u.effectiveRent).toBeCloseTo(u.grossRent * 0.95, 6);
    expect(u.taxBeforeExemption).toBe(2_800_000);
    expect(u.exemptionPct).toBe(0.9);
    expect(u.yearlyTaxSaving).toBeCloseTo(2_520_000, 6);
    expect(u.noiWithoutExemption).toBeCloseTo(11_628_000 - 3_072_000 - 2_800_000, 6);
    expect(u.noiWithExemption).toBeCloseTo(u.noiWithoutExemption + 2_520_000, 6);
    expect(u.stabilizedValue).toBeCloseTo(u.noiWithExemption / 0.05, 4);
  });

  it('price-dependent outputs are null until a price is entered', () => {
    const u = underwriteConversion(base);
    expect(u.totalCost).toBeNull();
    expect(u.yieldOnCost).toBeNull();
    expect(u.profit).toBeNull();
    expect(u.margin).toBeNull();
    expect(u.costPerHome).toBeNull();
    expect(u.maxPurchasePrice).not.toBeNull();
    expect(u.notes.join(' ')).toContain('purchase price');
  });

  it('total cost, yield, profit with a price', () => {
    const u = underwriteConversion({ ...base, purchasePrice: 100_000_000 });
    const k = 0.6 * 0.08 * 2 * 0.5;
    const total = (103_000_000 + 80_000_000 + 16_000_000 + 4_800_000) * (1 + k);
    expect(u.totalCost).toBeCloseTo(total, 4);
    expect(u.costPerGsf).toBeCloseTo(total / 200_000, 6);
    expect(u.costPerHome).toBeCloseTo(total / 256, 6);
    expect(u.yieldOnCost).toBeCloseTo(u.noiWithExemption / total, 10);
    expect(u.profit).toBeCloseTo(u.stabilizedValue - total, 4);
    expect(u.margin).toBeCloseTo((u.stabilizedValue - total) / total, 10);
  });

  it('max purchase price reaches the target yield on cost', () => {
    const u = underwriteConversion({ ...base, targetYieldOnCost: 0.04 });
    expect(u.maxPurchasePrice).not.toBeNull();
    const at = underwriteConversion({ ...base, targetYieldOnCost: 0.04, purchasePrice: u.maxPurchasePrice });
    expect(at.yieldOnCost!).toBeGreaterThanOrEqual(0.04);
    const over = underwriteConversion({ ...base, purchasePrice: u.maxPurchasePrice! + 100_000 });
    expect(over.yieldOnCost!).toBeLessThan(0.04);
  });

  it('elsewhere and unknown area use 65%; out-of-window start gets none', () => {
    expect(underwriteConversion(conversionInputs(200_000, 'elsewhere')).exemptionPct).toBe(0.65);
    const unk = underwriteConversion(conversionInputs(200_000, null));
    expect(unk.exemptionPct).toBe(0.65);
    expect(unk.notes.join(' ')).toContain('467-m area unknown');
    expect(underwriteConversion({ ...base, constructionStart: '2032-01-01' }).exemptionPct).toBe(0);
  });

  it('too small for 467-m', () => {
    expect(underwriteConversion(conversionInputs(4_000, 'prime')).exemptionPct).toBe(0);
  });
});

describe('sensitivity', () => {
  it('5×5 grid; the center equals the base case', () => {
    const i = conversionInputs(200_000, 'prime', { purchasePrice: 100_000_000 });
    const g = conversionSensitivity(i);
    expect(g.cells).toHaveLength(5);
    expect(g.cells[0]).toHaveLength(5);
    expect(g.cells[2][2].yieldOnCost).toBeCloseTo(underwriteConversion(i).yieldOnCost!, 12);
    // higher rent → higher yield; higher hard cost → lower yield
    expect(g.cells[4][2].yieldOnCost!).toBeGreaterThan(g.cells[0][2].yieldOnCost!);
    expect(g.cells[2][4].yieldOnCost!).toBeLessThan(g.cells[2][0].yieldOnCost!);
  });
});
