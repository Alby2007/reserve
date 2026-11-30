import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  CASH_BEHAVIOR_SCENARIOS,
  runCashBehaviorRecord,
  type CashBehaviorRecordFile,
  type CashScenarioRecord,
} from './helpers/m5CashBehaviorRecord.js';

function expectedRecord(): CashBehaviorRecordFile {
  return JSON.parse(
    gunzipSync(readFileSync('tests/fixtures/m5-cash-behavior-record.json.gz')).toString('utf8'),
  ) as CashBehaviorRecordFile;
}

function scenario(record: CashBehaviorRecordFile, name: string): CashScenarioRecord {
  const found = record.scenarios.find((candidate) => candidate.name === name);
  if (found === undefined) throw new Error(`missing scenario ${name}`);
  return found;
}

function balance(snapshot: { ledgerBalances: Record<string, number> }, account: string): number {
  return snapshot.ledgerBalances[account] ?? 0;
}

describe('M5 part 2 fixed single-branch cash behaviour record', () => {
  it('matches the pre-branch-cash behaviour record exactly', { timeout: 60_000 }, () => {
    expect(runCashBehaviorRecord()).toEqual(expectedRecord());
  });

  it('records at least every 60 ticks and immediately after every command', () => {
    for (const entry of expectedRecord().scenarios) {
      expect(entry.snapshotIntervalTicks).toBe(60);
      const intervalTicks = entry.snapshots
        .filter((snapshot) => snapshot.cause === 'interval')
        .map((snapshot) => snapshot.tick);
      for (let index = 1; index < intervalTicks.length; index += 1) {
        expect((intervalTicks[index] ?? 0) - (intervalTicks[index - 1] ?? 0)).toBeLessThanOrEqual(
          60,
        );
      }
      for (const result of entry.commandResults) {
        expect(
          entry.snapshots.some(
            (snapshot) => snapshot.cause === 'command' && snapshot.commandIndex === result.index,
          ),
        ).toBe(true);
      }
    }
  });

  it('baseline scenarios contain the required cash behaviour', () => {
    const record = expectedRecord();
    expect(CASH_BEHAVIOR_SCENARIOS.map((entry) => entry.name)).toEqual([
      'cash-orders-and-deliveries',
      'cash-payments-and-refusals',
      'cash-order-cut-short-by-vault-space',
      'excess-cash-returned',
    ]);

    const orders = scenario(record, 'cash-orders-and-deliveries');
    const orderCommands = orders.commandResults.filter(
      (result) => result.commandType === 'cash.order',
    );
    expect(orderCommands.slice(0, 4).map((result) => result.outcome)).toEqual([
      'accepted',
      'accepted',
      'accepted',
      'accepted',
    ]);
    const orderedSnapshots = orderCommands.map(
      (result) =>
        orders.snapshots.find(
          (snapshot) => snapshot.cause === 'command' && snapshot.commandIndex === result.index,
        )?.pendingCashOrderPence,
    );
    expect(orderedSnapshots.slice(0, 4)).toEqual([3_000_000, 5_000_000, 0, 8_000_000]);
    const firstDelivery = orders.snapshots.find((snapshot) => snapshot.tick === 1_440);
    expect(balance(firstDelivery!, 'cash')).toBeGreaterThan(0);
    expect(balance(firstDelivery!, 'cash')).toBeLessThan(8_000_000);

    const space = scenario(record, 'cash-order-cut-short-by-vault-space');
    expect(
      balance(
        space.snapshots.find((snapshot) => snapshot.tick === 1_440)!,
        'cash',
      ),
    ).toBe(19_000_000);
    expect(
      balance(
        space.snapshots.find((snapshot) => snapshot.tick === 2_880)!,
        'cash',
      ),
    ).toBe(20_000_000);

    const use = scenario(record, 'cash-payments-and-refusals');
    expect(
      use.snapshots.some(
        (snapshot) =>
          (snapshot.customerFiguresToday['withdrawalsRefused'] ?? 0) +
            (snapshot.customerFiguresYesterday['withdrawalsRefused'] ?? 0) >
          0,
      ),
    ).toBe(true);
    const vaultBuild = use.commandResults.find(
      (result) => result.commandType === 'build.foundation' && result.tick === 1_550,
    );
    expect(vaultBuild?.outcome).toBe('accepted');
    const beforeBuild = use.snapshots.find(
      (snapshot) => snapshot.commandIndex === vaultBuild!.index - 1,
    );
    const afterBuild = use.snapshots.find(
      (snapshot) => snapshot.commandIndex === vaultBuild!.index,
    );
    expect(balance(beforeBuild!, 'central-bank-reserves')).toBe(0);
    expect(balance(beforeBuild!, 'cash') - balance(afterBuild!, 'cash')).toBe(420_000);

    const vaultWageHire = use.commandResults.find(
      (result) => result.commandType === 'staff.hire' && result.tick === 1_551,
    );
    expect(vaultWageHire?.outcome).toBe('accepted');
    const beforeHire = use.snapshots.find(
      (snapshot) => snapshot.commandIndex === vaultWageHire!.index - 1,
    );
    const afterHire = use.snapshots.find(
      (snapshot) => snapshot.commandIndex === vaultWageHire!.index,
    );
    expect(balance(beforeHire!, 'central-bank-reserves')).toBe(0);
    expect(balance(beforeHire!, 'cash') - balance(afterHire!, 'cash')).toBe(8_000);

    const rejectedBuild = use.commandResults.find(
      (result) => result.commandType === 'build.foundation' && result.tick === 2_500,
    );
    expect(rejectedBuild?.outcome).toBe('rejected');
    expect(rejectedBuild?.reason).toMatch(/^insufficient cash/);
    expect(
      use.snapshots.some((snapshot) => snapshot.staff.some((member) => member.status === 'unpaid')),
    ).toBe(true);

    const excess = scenario(record, 'excess-cash-returned');
    const demolish = excess.commandResults.find(
      (result) => result.commandType === 'build.demolish',
    );
    const beforeDemolish = excess.snapshots.find(
      (snapshot) => snapshot.commandIndex === demolish!.index - 1,
    );
    const afterDemolish = excess.snapshots.find(
      (snapshot) => snapshot.commandIndex === demolish!.index,
    );
    expect(balance(beforeDemolish!, 'cash')).toBe(9_000_000);
    expect(balance(afterDemolish!, 'cash')).toBe(0);
    expect(
      balance(afterDemolish!, 'central-bank-reserves') -
        balance(beforeDemolish!, 'central-bank-reserves'),
    ).toBeGreaterThanOrEqual(9_000_000);
  });
});
