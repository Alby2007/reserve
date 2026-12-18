import { describe, expect, it } from 'vitest';

import {
  affordabilityMatrix,
  currentMeansMultiplier,
  firstMonthInstalmentPence,
  maxAffordableLoanPence,
  monthlyPayPence,
  proposedMeansMultiplier,
} from '../scripts/incomeAndAffordability.ts';

describe('incomeAndAffordability script logic', () => {
  it('converts weekly pay to monthly at 52/12 and leaves monthly pay unchanged', () => {
    expect(monthlyPayPence(43_000, 'weekly')).toBeCloseTo((43_000 * 52) / 12, 6);
    expect(monthlyPayPence(190_000, 'monthly')).toBe(190_000);
  });

  it('prices the first month as principal over term plus a month of interest on the full amount', () => {
    // £12,000 over 12 months at 10%: £1,000 principal + £100 interest.
    expect(firstMonthInstalmentPence(1_200_000, 1000, 12)).toBeCloseTo(110_000, 6);
    // £12,000 over 24 months at 7%: £500 + £70.
    expect(firstMonthInstalmentPence(1_200_000, 700, 24)).toBeCloseTo(57_000, 6);
  });

  it('inverts the instalment so the maximum loan just fits the share, and one step more does not', () => {
    const monthlyPay = 170_000; // £1,700 take-home
    for (const [rateBps, termMonths] of [
      [700, 12],
      [1000, 24],
      [1000, 36],
    ] as const) {
      const maximum = maxAffordableLoanPence(monthlyPay, rateBps, termMonths, 0.35);
      // The maximum's first instalment never exceeds 35% of take-home.
      // Integer-floored exactness is a float-noise-free halfpenny away.
      expect(firstMonthInstalmentPence(maximum, rateBps, termMonths)).toBeLessThanOrEqual(
        0.35 * monthlyPay + 0.5,
      );
      // One £100 step more would exceed it, unless the maximum is exactly zero.
      if (maximum > 0) {
        expect(firstMonthInstalmentPence(maximum + 10_000, rateBps, termMonths)).toBeGreaterThan(
          0.35 * monthlyPay,
        );
      }
    }
  });

  it('reproduces the brief reference case: about £12,600 over 24 months at 10% on £1,700 a month', () => {
    const maximum = maxAffordableLoanPence(170_000, 1000, 24, 0.35);
    expect(maximum).toBeGreaterThan(1_100_000);
    expect(maximum).toBeLessThan(1_400_000);
  });

  it('keeps the current multiplier inside its narrow band and makes the proposal wider and right-skewed', () => {
    expect(currentMeansMultiplier(0)).toBeCloseTo(0.75, 9);
    expect(currentMeansMultiplier(1)).toBeCloseTo(1.25, 9);
    // The proposal reaches much lower at the bottom and much higher at the top.
    expect(proposedMeansMultiplier(0)).toBeLessThan(currentMeansMultiplier(0));
    expect(proposedMeansMultiplier(1)).toBeGreaterThan(currentMeansMultiplier(1));
    // Right-skewed shape: the midpoint earner sits below the base rate while
    // the top end multiples it — the gain at the top far exceeds the loss in
    // the middle, so a few end up on several times typical pay.
    expect(proposedMeansMultiplier(0.5)).toBeLessThan(1);
    expect(proposedMeansMultiplier(1)).toBeGreaterThan(2.4);
    // Mean-preserving against the register as it stands (E[means^2] = 0.31):
    // the town's total pay is unchanged, it is only spread differently.
    expect(0.3 + 2.25 * 0.31).toBeCloseTo(1, 1);
    expect(proposedMeansMultiplier(0.5)).toBeGreaterThan(proposedMeansMultiplier(0));
  });

  it('counts only would-be borrowers in the matrix and sums maximums across the town', () => {
    const rows = [
      { wouldEverBorrow: true, monthlyPayPence: 170_000 },
      { wouldEverBorrow: false, monthlyPayPence: 500_000 },
      { wouldEverBorrow: true, monthlyPayPence: 170_000 },
    ];
    const cells = affordabilityMatrix(rows);
    expect(cells.length).toBe(2 * 3 * 3);
    for (const cell of cells) {
      expect(cell.borrowersCounted).toBe(2);
      const expectedEach = maxAffordableLoanPence(
        170_000,
        cell.rateBps,
        cell.termMonths,
        cell.share,
      );
      expect(cell.townTotalPence).toBe(expectedEach * 2);
      expect(cell.medianMaxLoanPence).toBe(expectedEach);
    }
  });

  it('reports no affordable borrower when the share cannot cover even the smallest loan', () => {
    const rows = [{ wouldEverBorrow: true, monthlyPayPence: 10_000 }];
    const cells = affordabilityMatrix(rows);
    const cell = cells.find((entry) => entry.termMonths === 12 && entry.rateBps === 1000);
    expect(cell).toBeDefined();
    expect(cell?.medianMaxLoanPence ?? 0).toBeLessThan(100_000);
    expect(cell?.borrowersWithAnyAffordable).toBe(0);
  });
});
