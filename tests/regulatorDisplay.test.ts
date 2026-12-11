import { describe, expect, it } from 'vitest';

import { formatMoney, TRANSIT_FEE_PENCE, toMoney, type RegulatorStatus } from '@reserve/sim';
import {
  regulatorFailingNowLine,
  regulatorGuidanceLine,
  regulatorLiftedCardModel,
  regulatorNoticeCardModel,
} from '../packages/game/src/regulatorDisplay';

function status(overrides: Partial<RegulatorStatus>): RegulatorStatus {
  return {
    state: 'healthy',
    daysLeft: null,
    ownMoneyPence: toMoney(10_000),
    amountLentPence: toMoney(100_000),
    ownMoneyNeededForMinimumPence: toMoney(0),
    lendingReductionForMinimumPence: toMoney(0),
    ownMoneyNeededForHealthyPence: toMoney(0),
    lendingReductionForHealthyPence: toMoney(0),
    clearMidnightsNeeded: null,
    hasTakenDeposit: true,
    belowMinimumNow: false,
    ...overrides,
  };
}

describe('regulator guidance', () => {
  it('says when the notice is currently clear and how many midnights remain', () => {
    const line = regulatorGuidanceLine(status({ state: 'under-notice', clearMidnightsNeeded: 2 }));
    expect(line).toBe("You're above the minimum. Hold it for 2 more midnights.");
  });

  it('uses the singular for one midnight', () => {
    expect(regulatorGuidanceLine(status({ state: 'under-notice', clearMidnightsNeeded: 1 }))).toBe(
      "You're above the minimum. Hold it for 1 more midnight.",
    );
  });

  it('never says Needs £0.00', () => {
    const line = regulatorGuidanceLine(status({ state: 'under-notice', clearMidnightsNeeded: 3 }));
    expect(line).not.toContain('Needs £0.00');
  });

  it('uses your-money wording when repair is still needed', () => {
    const line = regulatorGuidanceLine(
      status({
        state: 'under-notice',
        ownMoneyNeededForMinimumPence: toMoney(320_000),
        lendingReductionForMinimumPence: toMoney(6_400_000),
      }),
    );
    expect(line).toBe('Needs £3,200.00 more of your money, or £64,000.00 less out on loan.');
  });
});

describe('failing-now warning', () => {
  it('appears for a healthy stored state when current figures fail after the first deposit', () => {
    expect(regulatorFailingNowLine(status({ belowMinimumNow: true }))).toBe(
      'Below the minimum. The regulator checks at midnight.',
    );
  });

  it('stays hidden before the first deposit and once under notice', () => {
    expect(
      regulatorFailingNowLine(status({ belowMinimumNow: true, hasTakenDeposit: false })),
    ).toBeNull();
    expect(
      regulatorFailingNowLine(status({ state: 'under-notice', belowMinimumNow: true })),
    ).toBeNull();
  });
});

describe('regulator cards', () => {
  it('words a no-loan notice as below-zero money and omits lending advice', () => {
    const card = regulatorNoticeCardModel(
      status({
        state: 'under-notice',
        daysLeft: 14,
        ownMoneyPence: toMoney(-100),
        amountLentPence: toMoney(0),
      }),
      0,
    );
    expect(card.paragraphs[0]).toContain('your money is below zero');
    expect(card.paragraphs[1]).not.toContain('lending');
    expect(card.paragraphs[1]).not.toContain('loan');
  });

  it('mentions loans and the reserve account only when they apply', () => {
    const card = regulatorNoticeCardModel(status({ state: 'under-notice', daysLeft: 14 }), 500_000);
    expect(card.paragraphs[0]).toContain('behind your loans');
    expect(card.paragraphs[1]).toContain('stop new lending');
    expect(card.paragraphs[1]).toContain('reserve account');
    expect(card.paragraphs[1]).toContain(
      `${formatMoney(toMoney(TRANSIT_FEE_PENCE))} collection fee`,
    );
  });

  it('omits the reserve-collection suggestion just below £5,000 of vault cash', () => {
    const card = regulatorNoticeCardModel(status({ state: 'under-notice', daysLeft: 14 }), 499_999);
    expect(card.paragraphs[1]).not.toContain('collection fee');
    expect(card.paragraphs[1]).not.toContain('reserve account,');
  });

  it('includes the reserve-collection suggestion at £5,000 of vault cash', () => {
    const card = regulatorNoticeCardModel(status({ state: 'under-notice', daysLeft: 14 }), 500_000);
    expect(card.paragraphs[1]).toContain(
      `${formatMoney(toMoney(TRANSIT_FEE_PENCE))} collection fee`,
    );
  });

  it('says when a lifted notice leaves the cushion thin', () => {
    const card = regulatorLiftedCardModel(status({ state: 'thin' }));
    expect(card.title).toBe('Regulator notice lifted');
    expect(card.paragraphs[0]).toContain('still thin');
  });
});
