import { describe, expect, it } from 'vitest';

import { formatMoney, TRANSIT_FEE_PENCE, toMoney, type RegulatorStatus } from '@reserve/sim';
import {
  loanWriteOffCardModel,
  loanWriteOffLine,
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
  it('uses the minimum figures while the failing-now warning shows', () => {
    const line = regulatorGuidanceLine(
      status({
        state: 'thin',
        belowMinimumNow: true,
        ownMoneyNeededForMinimumPence: toMoney(39_100),
        lendingReductionForMinimumPence: toMoney(781_300),
        ownMoneyNeededForHealthyPence: toMoney(296_993),
        lendingReductionForHealthyPence: toMoney(3_712_401),
      }),
    );
    expect(line).toBe(
      'Needs £391.00 more of your money, or £7,813.00 less out on loan to get above the minimum.',
    );
  });

  it('uses healthy figures and explains the notice risk when thin but not failing', () => {
    const line = regulatorGuidanceLine(
      status({
        state: 'thin',
        ownMoneyNeededForHealthyPence: toMoney(296_993),
        lendingReductionForHealthyPence: toMoney(3_712_401),
      }),
    );
    expect(line).toBe(
      'Needs £2,969.93 more of your money, or £37,124.01 less out on loan to be rated healthy. Below the minimum, the regulator puts the bank under notice.',
    );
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
      toMoney(0),
    );
    expect(card.paragraphs[0]).toContain('your money is below zero');
    expect(card.paragraphs[1]).not.toContain('lending');
    expect(card.paragraphs[1]).not.toContain('loan');
  });

  it('mentions loans and the reserve account only when they apply', () => {
    const card = regulatorNoticeCardModel(
      status({ state: 'under-notice', daysLeft: 14 }),
      toMoney(500_000),
    );
    expect(card.paragraphs[0]).toContain('behind your loans');
    expect(card.paragraphs[1]).toContain('stop new lending');
    expect(card.paragraphs[1]).toContain('reserve account');
    expect(card.paragraphs[1]).toContain(
      `${formatMoney(toMoney(TRANSIT_FEE_PENCE))} collection fee`,
    );
  });

  it('omits the reserve-collection suggestion just below £5,000 of spare cash', () => {
    const card = regulatorNoticeCardModel(
      status({ state: 'under-notice', daysLeft: 14 }),
      toMoney(499_999),
    );
    expect(card.paragraphs[1]).not.toContain('collection fee');
    expect(card.paragraphs[1]).not.toContain('reserve account,');
  });

  it('includes the reserve-collection suggestion at £5,000 of spare cash', () => {
    const card = regulatorNoticeCardModel(
      status({ state: 'under-notice', daysLeft: 14 }),
      toMoney(500_000),
    );
    expect(card.paragraphs[1]).toContain(
      `${formatMoney(toMoney(TRANSIT_FEE_PENCE))} collection fee`,
    );
  });

  it('omits the reserve-collection suggestion when the standing cash rule is on', () => {
    const card = regulatorNoticeCardModel(
      status({ state: 'under-notice', daysLeft: 14 }),
      toMoney(500_000),
      true,
    );
    expect(card.paragraphs[1]).not.toContain('collection fee');
  });

  it('says to stop new lending and let repayments reduce the loan book', () => {
    const card = regulatorNoticeCardModel(
      status({ state: 'under-notice', daysLeft: 14 }),
      toMoney(0),
    );
    expect(card.paragraphs[1]).toContain('stop new lending (Personal loans in Services)');
    expect(card.paragraphs[1]).toContain('repayments bring the loan book down');
    expect(card.paragraphs[1]).not.toContain('reduce what is out on loan');
  });

  it('explains when a recently lifted repeat notice has less time', () => {
    const card = regulatorNoticeCardModel(
      status({ state: 'under-notice', daysLeft: 7 }),
      toMoney(0),
      false,
      null,
      true,
    );
    expect(card.paragraphs[0]).toContain('You have 7 days to repair it.');
    expect(card.paragraphs[0]).toContain('last notice was lifted recently');
    expect(card.paragraphs[0]).toContain('less time');
  });

  it('adds the write-off line to a notice opening at the same midnight', () => {
    const writeOff = { count: 2, totalWrittenOffPence: toMoney(904_768) };
    const card = regulatorNoticeCardModel(
      status({ state: 'under-notice', daysLeft: 14 }),
      toMoney(0),
      false,
      writeOff,
    );
    expect(card.paragraphs[2]).toBe(loanWriteOffLine(writeOff));
    expect(card.paragraphs[2]).toContain('came out of your money');
    expect(card.paragraphs[2]).toContain('recovered later');
  });

  it('warns after a lift that slipping again soon leaves less time', () => {
    const card = regulatorLiftedCardModel(status({ state: 'healthy' }));
    expect(card.paragraphs[0]).toContain('slips again soon');
    expect(card.paragraphs[0]).toContain('less time');
  });

  it('says when a lifted notice leaves the cushion thin', () => {
    const card = regulatorLiftedCardModel(status({ state: 'thin' }));
    expect(card.title).toBe('Regulator notice lifted');
    expect(card.paragraphs[0]).toContain('still thin');
  });

  it('words a standalone write-off card for one loan and several loans', () => {
    const one = loanWriteOffCardModel({ count: 1, totalWrittenOffPence: toMoney(100_000) });
    expect(one.title).toBe('A loan has gone bad');
    expect(one.paragraphs[0]).toContain('£1,000.00 was written off');

    const several = loanWriteOffCardModel({ count: 3, totalWrittenOffPence: toMoney(250_000) });
    expect(several.title).toBe('Loans have gone bad');
    expect(several.paragraphs[0]).toContain('£2,500.00 was written off');
  });
});
