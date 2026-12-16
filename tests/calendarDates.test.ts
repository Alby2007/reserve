import { describe, expect, it } from 'vitest';

import {
  createWorld,
  formatCalendarDate,
  joinerLogText,
  leaverLogText,
  movedLogText,
  step,
  toMoney,
} from '@reserve/sim';

import { insolvencyEndCardModel } from '../packages/game/src/insolvencyDisplay';
import { applicationResultLabel } from '../packages/game/src/lendingPanel';
import { creditMemoryText } from '../packages/game/src/gameController';
import { regulatorEndLine } from '../packages/game/src/regulatorDisplay';
import { defaultSaveName } from '../packages/game/src/saveViewModel';

describe('formatCalendarDate', () => {
  it.each([
    [1, '01/01/26'],
    [31, '31/01/26'],
    [32, '01/02/26'],
    [59, '28/02/26'],
    [60, '01/03/26'],
    [365, '31/12/26'],
    [366, '01/01/27'],
    [790, '29/02/28'],
    [791, '01/03/28'],
  ])('writes day %i as %s', (day, expected) => {
    expect(formatCalendarDate(day)).toBe(expected);
  });

  it('follows the century rule: 2100 is not a leap year, 2400 would be', () => {
    // 2026..2099 hold 74 years, 18 of them leap (2028..2096).
    const firstOf2100 = 74 * 365 + 18 + 1;
    expect(formatCalendarDate(firstOf2100)).toBe('01/01/00');
    expect(formatCalendarDate(firstOf2100 + 58)).toBe('28/02/00');
    expect(formatCalendarDate(firstOf2100 + 59)).toBe('01/03/00');
  });

  it('refuses days that are not positive whole numbers', () => {
    expect(() => formatCalendarDate(0)).toThrow();
    expect(() => formatCalendarDate(1.5)).toThrow();
    expect(() => formatCalendarDate(Number.NaN)).toThrow();
  });
});

describe('dated lines the sim writes', () => {
  it('opens joiner, leaver and moved lines with the date of their day', () => {
    expect(joinerLogText(5, 'Mary Webb', 'savings', null)).toMatch(
      /^05\/01\/26: Mary Webb opened a savings account\./,
    );
    expect(leaverLogText(32, 'Mary Webb', 'current', null)).toMatch(
      /^01\/02\/26: Mary Webb closed a current account\./,
    );
    expect(movedLogText(60, 'Mary Webb')).toBe(
      '01/03/26: Mary Webb moved part of their savings to Castlegate.',
    );
  });

  it('writes the savings, fee and medium-loan review lines with the review date', () => {
    const winning = createWorld({ seed: 5 });
    winning.town.rival.seasonJoiners.savings = 200;
    winning.town.rival.seasonJoiners.current = 200;
    winning.savingsRateBps = 300;
    winning.currentAccountFeePence = toMoney(0);
    while (winning.tick < 7 * 1440) step(winning);
    const texts = winning.town.log.map((entry) => entry.text);
    expect(texts).toContain('07/01/26: Castlegate raised its savings rate to 2.25%.');
    expect(texts).toContain('07/01/26: Castlegate cut its current account fee to £0.75.');

    const pricedLow = createWorld({ seed: 5 });
    pricedLow.town.rivalLoanRatesBps.medium = 900;
    while (pricedLow.tick < 7 * 1440) step(pricedLow);
    expect(pricedLow.town.log.map((entry) => entry.text)).toContain(
      '07/01/26: Castlegate raised its medium loan rate to 9.25%.',
    );
  });

  it('names both the day an offer starts and the day it ends', () => {
    const world = createWorld({ seed: 2 });
    for (let tick = 0; tick < 7 * 1440; tick += 1) step(world);
    expect(world.town.log.map((entry) => entry.text)).toContain(
      '06/01/26: Castlegate is offering 3% to new savers until 20/01/26.',
    );
    expect(world.town.rival.offer?.endDay).toBe(20);
  });
});

describe('dated lines the game writes', () => {
  it('words a remembered decline and a prior assessment with exact dates', () => {
    expect(applicationResultLabel('declined', 'risk', 40)).toBe(
      'Declined: rated high risk on 09/02/26',
    );
    const world = createWorld({ seed: 3 });
    const borrower = world.town.residents[0]!;
    borrower.assessments.push({ day: 40, risk: 'high', lender: 'you' });
    expect(creditMemoryText(world, { borrowerId: borrower.id, day: 55 })).toContain(
      'assessed high risk on 09/02/26',
    );
  });

  it('dates the closed-bank and administration cards', () => {
    expect(regulatorEndLine(55, toMoney(-1_000_00), toMoney(2_500_00))).toBe(
      'Closed on 24/02/26. Your money -£1,000.00; lent out £2,500.00.',
    );
    expect(insolvencyEndCardModel(70, -1_000_00, 5_000_00).paragraphs[1]).toContain(
      'Administration began on 11/03/26.',
    );
  });

  it('puts the date in default save names', () => {
    expect(defaultSaveName('Ashcombe', 366, 600, 'manual')).toBe('Ashcombe, 01/01/27, 10:00');
  });
});
