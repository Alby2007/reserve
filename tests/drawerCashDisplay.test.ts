import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  addTestBranch,
  applyCommand,
  counterCashMidBand,
  createWorld,
  deskCashAccountId,
  getBranchVaultCashCapacity,
  getCashOnHand,
  getDeskCashBalance,
  getDrawerCashBalance,
  getNetWorthBalance,
  getVaultCashBalance,
  getYourMoneyBalance,
  morningRefillAmount,
  postTransaction,
  startCashTrip,
  step,
  toMoney,
  vaultCashAccountId,
  type Branch,
  type Command,
  type World,
} from '@reserve/sim';
import { buildPaceBank, paceBankCommands } from '../scripts/paceBank.ts';
import { GameController } from '../packages/game/src/gameController.ts';
import {
  DRAWERS_SHORT_WARNING,
  drawerCashEntries,
  drawerCashTooltip,
  drawersShortAtNextRefill,
  orderedTellerCounters,
} from '../packages/game/src/drawerCashDisplay.ts';
import { bankingWarnings } from '../packages/game/src/bankingPanel';
import {
  cashShortfallWarning,
  cashTomorrowForecast,
  dailyLimitInputError,
  emergencyAmountError,
} from '../packages/game/src/bankPanelModel';
import { withdrawalRefusedAlertText } from '../packages/game/src/refusalAlert';

function send(world: World, command: Command): void {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) {
    throw new Error(`unexpected rejection for ${command.type}: ${rejection.reason}`);
  }
}

function buildVault(world: World): void {
  send(world, { type: 'build.foundation', x: 1, y: 1, width: 5, height: 5 });
  send(world, { type: 'build.foundation', x: 5, y: 1, width: 5, height: 5 });
  send(world, { type: 'build.door', x: 1, y: 3 });
  send(world, { type: 'build.vault-door', x: 5, y: 3 });
  send(world, { type: 'item.place', itemType: 'safe', x: 7, y: 3, facing: 'north' });
  send(world, { type: 'room.assign', x: 7, y: 3, roomType: 'vault' });
}

function addCounter(branch: Branch, id: string): string {
  branch.items.push({
    id,
    type: 'teller-counter',
    x: 0,
    y: 0,
    facing: 'east',
    bookValue: toMoney(0),
  });
  return id;
}

function ensureCashAccount(world: World, accountId: string): void {
  if (world.ledger.accounts[accountId] === undefined) {
    world.ledger.accounts[accountId] = { type: 'asset' };
    world.ledger.balances[accountId] = toMoney(0);
  }
}

function injectCash(world: World, accountId: string, amountPence: number): void {
  ensureCashAccount(world, accountId);
  const result = postTransaction(world.ledger, world.tick, 'Test cash injection', [
    { accountId, amount: toMoney(amountPence) },
    { accountId: ACCOUNT_IDS.reserves, amount: toMoney(-amountPence) },
  ]);
  expect(result.ok).toBe(true);
}

function seatFirstTeller(world: World): void {
  const branch = world.branches[0];
  const staff = branch.staff[0];
  const counter = branch.items.find((item) => item.type === 'teller-counter');
  const chair = branch.items.find((item) => item.type === 'chair' && item.x === 5 && item.y === 4);
  expect(staff).toBeDefined();
  expect(counter).toBeDefined();
  expect(chair).toBeDefined();
  if (staff === undefined || counter === undefined || chair === undefined) return;
  world.tick = 120;
  staff.x = chair.x;
  staff.y = chair.y;
  staff.status = 'at-counter';
  staff.counterId = counter.id;
  staff.paidDay = 1;
  staff.path = [];
}

describe('section 1 checks: drawer cash meaning', () => {
  it('keeps your money and net worth unchanged when reserves move into a teller drawer', () => {
    const world = createWorld({ seed: 11 });
    const branch = world.branches[0];
    const counterId = addCounter(branch, 'counter-section-1');
    const yourMoneyBefore = getYourMoneyBalance(world);
    const netWorthBefore = getNetWorthBalance(world);

    injectCash(world, deskCashAccountId(counterId), 550_000);

    expect(getYourMoneyBalance(world)).toBe(yourMoneyBefore);
    expect(getNetWorthBalance(world)).toBe(netWorthBefore);
  });

  it('uses vault cash alone for safe capacity: drawer cash does not reduce delivery space', () => {
    const world = createWorld({ seed: 11, startingCash: 30_000_000 });
    buildVault(world);
    const branch = world.branches[0];
    const counterId = addCounter(branch, 'counter-section-1');
    const capacity = getBranchVaultCashCapacity(branch);
    injectCash(world, vaultCashAccountId(branch), capacity - 100);
    injectCash(world, deskCashAccountId(counterId), 1_000_000);

    send(world, { type: 'cash.order', amount: 100, branchId: branch.id });
    world.tick = 1439;
    step(world);

    expect(getVaultCashBalance(world, branch)).toBe(capacity);
  });

  it('runs the standing cash rule from vault cash alone, even when drawers already hold cash', () => {
    const world = createWorld({ seed: 11 });
    buildVault(world);
    const branch = world.branches[0];
    // The rule is a trading-hours service and never acts before opening.
    branch.opened = true;
    const counterId = addCounter(branch, 'counter-section-1');
    injectCash(world, vaultCashAccountId(branch), 100_000);
    injectCash(world, deskCashAccountId(counterId), 900_000);
    send(world, {
      type: 'cash.set-policy',
      enabled: true,
      minVaultPence: 500_000,
      maxVaultPence: 900_000,
      branchId: branch.id,
    });

    world.tick = 1439;
    const events = step(world);

    const orders = events.filter((event) => event.type === 'cash.policy-order');
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({
      requestedPence: 600_000,
      orderedPence: 600_000,
      targetPence: 700_000,
    });
    expect(getVaultCashBalance(world, branch)).toBe(700_000);
  });
});

describe('section 1 checks: cash warning inventory', () => {
  it('bank-run shortfall warnings use vault cash or the vault-only policy minimum', () => {
    expect(
      cashShortfallWarning({
        withdrawalDaysRecorded: 3,
        typicalDailyWithdrawalsPence: 200_000,
        busyDayWithdrawalsPence: 500_000,
        ruleEnabled: false,
        ruleMinVaultPence: 0,
        vaultCashPence: 400_000,
      }),
    ).toBe("Vault cash is below a busy day's withdrawals.");
    expect(
      cashShortfallWarning({
        withdrawalDaysRecorded: 3,
        typicalDailyWithdrawalsPence: 200_000,
        busyDayWithdrawalsPence: 500_000,
        ruleEnabled: true,
        ruleMinVaultPence: 400_000,
        vaultCashPence: 900_000,
      }),
    ).toBe(
      "Your vault minimum is below a busy day's withdrawals. The vault could run dry before the next delivery.",
    );
  });

  it('the cash-tomorrow forecast starts from vault cash only', () => {
    const forecast = cashTomorrowForecast({
      vaultCashPence: 500_000,
      arrivingPence: 300_000,
      bookingsDueCount: 1,
      bookingsDueTotalPence: 400_000,
      cashRuleEnabled: false,
      busyDayWithdrawalsPence: 200_000,
    });
    expect(forecast.resultPence).toBe(400_000);
    expect(forecast.text).toBe(
      'Cash tomorrow: £5,000 in the vault, +£3,000 arriving, −£4,000 booked (1 customer) = £4,000.',
    );
  });

  it('refusal warnings are refusal-count messages worded around vault cash, not balance calculations', () => {
    expect(
      bankingWarnings({
        withdrawalsRefusedToday: 1,
        hasUsableVault: true,
        accountsOpen: 0,
        savingsAccountMaximum: 100,
        filingCabinetCapacity: 100,
      }),
    ).toEqual(['1 withdrawal refused today: not enough usable vault cash.']);
    expect(withdrawalRefusedAlertText(false, true)).toBe(
      'Withdrawal refused: the vault is out of cash. Each refusal costs trust. Order cash now. Rush delivery arrives in 2 hours.',
    );
  });

  it('crisis-measure controls do not calculate a payout cash balance', () => {
    expect(dailyLimitInputError('500')).toBeNull();
    expect(
      emergencyAmountError(
        {
          owedPence: 0,
          limitPence: 100_000,
          amountPounds: '100',
          localEconomy: 'steady',
        },
        'borrow',
        0,
      ),
    ).toBeNull();
  });
});

describe('drawer cash and cash-on-hand helpers', () => {
  it('returns zero drawer cash with no counters and cash on hand equal to the vault', () => {
    const world = createWorld({ seed: 12 });
    const branch = world.branches[0];
    injectCash(world, vaultCashAccountId(branch), 123_456);

    expect(getDrawerCashBalance(world, branch)).toBe(0);
    expect(getCashOnHand(world, branch)).toBe(123_456);
  });

  it('matches the per-counter drawer figures and is scoped to the branch passed in', () => {
    const world = createWorld({ seed: 12 });
    const first = world.branches[0];
    const firstCounterA = addCounter(first, 'counter-first-a');
    const firstCounterB = addCounter(first, 'counter-first-b');
    const second = addTestBranch(world);
    const secondCounter = addCounter(second, 'counter-second-a');
    injectCash(world, vaultCashAccountId(first), 100_000);
    injectCash(world, deskCashAccountId(firstCounterA), 10_000);
    injectCash(world, deskCashAccountId(firstCounterB), 20_000);
    injectCash(world, vaultCashAccountId(second), 200_000);
    injectCash(world, deskCashAccountId(secondCounter), 70_000);

    expect(getDeskCashBalance(world, firstCounterA)).toBe(10_000);
    expect(getDeskCashBalance(world, firstCounterB)).toBe(20_000);
    expect(getDeskCashBalance(world, secondCounter)).toBe(70_000);
    expect(getDrawerCashBalance(world, first)).toBe(30_000);
    expect(getDrawerCashBalance(world, second)).toBe(70_000);
    expect(getCashOnHand(world, first)).toBe(130_000);
    expect(getCashOnHand(world, second)).toBe(270_000);
  });

  it('keeps cash on hand unchanged when a drawer refills from the vault', () => {
    const world = createWorld({ seed: 12 });
    buildPaceBank(world, false, { tellerCount: 1 });
    seatFirstTeller(world);
    const branch = world.branches[0];
    const staff = branch.staff[0];
    const counter = branch.items.find((item) => item.type === 'teller-counter');
    expect(staff).toBeDefined();
    expect(counter).toBeDefined();
    if (staff === undefined || counter === undefined) return;
    injectCash(world, vaultCashAccountId(branch), 1_000_000);

    const vaultBefore = getVaultCashBalance(world, branch);
    const drawerBefore = getDrawerCashBalance(world, branch);
    const cashOnHandBefore = getCashOnHand(world, branch);
    const refill = morningRefillAmount(
      getDeskCashBalance(world, counter.id),
      counterCashMidBand(branch, counter.id),
    );
    expect(drawerBefore).toBe(0);
    expect(refill).toBe(550_000);
    expect(startCashTrip(world, branch, staff, 'morning-refill', refill)).toBe(true);

    for (let index = 0; index < 400 && staff.cashTrip !== undefined; index += 1) {
      step(world);
    }

    expect(staff.cashTrip).toBeUndefined();
    expect(getDeskCashBalance(world, counter.id)).toBe(550_000);
    expect(getDrawerCashBalance(world, branch)).toBe(550_000);
    expect(getVaultCashBalance(world, branch)).toBe(vaultBefore - refill);
    expect(getCashOnHand(world, branch)).toBe(cashOnHandBefore);
  });
});

describe('drawer cash display model', () => {
  it('orders the tooltip counters by counter order and shows each drawer figure', () => {
    const world = createWorld({ seed: 12 });
    const branch = world.branches[0];
    const later = addCounter(branch, 'item-10');
    const earlier = addCounter(branch, 'item-2');
    injectCash(world, deskCashAccountId(later), 10_000);
    injectCash(world, deskCashAccountId(earlier), 20_000);

    const entries = drawerCashEntries(world, branch);
    expect(entries.map((entry) => entry.counterId)).toEqual(['item-2', 'item-10']);
    expect(entries.map((entry) => entry.label)).toEqual(['Counter 1', 'Counter 2']);
    expect(drawerCashTooltip(entries)).toBe('Counter 1: £200.00\nCounter 2: £100.00');
  });

  it('warns only when cash available after drawers return cannot meet their refill targets', () => {
    const world = createWorld({ seed: 12 });
    const branch = world.branches[0];
    const low = addCounter(branch, 'item-2');
    const full = addCounter(branch, 'item-3');
    injectCash(world, deskCashAccountId(low), 100_000);
    injectCash(world, deskCashAccountId(full), 600_000);
    const entries = drawerCashEntries(world, branch).map((entry) => ({
      ...entry,
      refillExpected: true,
      refillTargetPence: 550_000,
    }));

    expect(drawersShortAtNextRefill(entries, 400_000)).toBe(false);
    expect(drawersShortAtNextRefill(entries, 399_999)).toBe(true);
    expect(DRAWERS_SHORT_WARNING).toContain('Drawers short');
    expect(DRAWERS_SHORT_WARNING).not.toContain('£');
  });

  it.each([
    {
      name: 'warns when evenly partly filled drawers return to an empty vault',
      drawers: [200_000, 200_000, 200_000],
      vault: 0,
      expected: true,
    },
    {
      name: 'stays silent when drawer cash returning overnight covers the refill targets',
      drawers: [50_000, 900_000, 900_000],
      vault: 300_000,
      expected: false,
    },
  ])('$name', ({ drawers, vault, expected }) => {
    const world = createWorld({ seed: 12 });
    buildPaceBank(world, true, { tellerCount: 3 });
    const branch = world.branches[0];
    const counters = orderedTellerCounters(branch);
    drawers.forEach((amount, index) => {
      const counter = counters[index];
      expect(counter).toBeDefined();
      if (counter !== undefined) injectCash(world, deskCashAccountId(counter.id), amount);
    });
    if (vault > 0) injectCash(world, vaultCashAccountId(branch), vault);

    expect(drawersShortAtNextRefill(drawerCashEntries(world, branch), vault)).toBe(expected);
  });

  it('counts only as many refill targets as there are tellers', () => {
    const world = createWorld({ seed: 12 });
    buildPaceBank(world, true, { tellerCount: 1 });
    const branch = world.branches[0];
    expect(branch.items.filter((item) => item.type === 'teller-counter')).toHaveLength(3);
    injectCash(world, vaultCashAccountId(branch), 600_000);

    const entries = drawerCashEntries(world, branch);
    expect(entries.filter((entry) => entry.refillExpected)).toHaveLength(1);
    expect(drawersShortAtNextRefill(entries, getVaultCashBalance(world, branch))).toBe(false);
    expect(drawersShortAtNextRefill(entries, 549_999)).toBe(true);
  });

  it('does not warn when there are no drawers to refill', () => {
    expect(drawersShortAtNextRefill([], 0)).toBe(false);
  });

  it('adds drawer totals and per-counter figures to the HUD snapshot', () => {
    const controller = new GameController(12);
    for (const command of paceBankCommands(false, { tellerCount: 1 })) {
      controller.sendCommand(command);
    }
    const snapshot = controller.getSnapshot();

    expect(snapshot.drawerCashPence).toBe(0);
    expect(snapshot.cashOnHandPence).toBe(snapshot.vaultCashPence);
    expect(snapshot.drawerCashByCounter.map((entry) => entry.label)).toEqual([
      'Counter 1',
      'Counter 2',
    ]);
    expect(snapshot.drawerRefillShortfall).toBe(true);
  });
});
