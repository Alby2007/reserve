import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  applyCommand,
  createWorld,
  deskCashAccountId,
  getBranchVaultCashCapacity,
  getNetWorthBalance,
  getVaultCashBalance,
  getYourMoneyBalance,
  postTransaction,
  step,
  toMoney,
  vaultCashAccountId,
  type Branch,
  type Command,
  type World,
} from '@reserve/sim';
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
