import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  applyCommand,
  createWorld,
  deserialise,
  getNetWorthBalance,
  getYourMoneyBalance,
  hashWorld,
  SAFE_COST_PENCE,
  serialise,
  vaultCashAccountId,
  type Command,
  type World,
} from '@reserve/sim';

function send(world: World, command: Command): void {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) {
    throw new Error(`unexpected rejection for ${command.type}: ${rejection.reason}`);
  }
}

/**
 * Net worth recomputed straight from the ledger: central-bank reserves plus
 * every branch vault cash account, plus the loans asset, minus the deposit
 * liabilities (credit-normal balances), plus the premises, land and equipment
 * book values. Deposit balances are negative in the ledger, so the liability
 * is subtracted as a positive amount.
 */
function ledgerNetWorth(world: World): number {
  const balances = world.ledger.balances;
  const balance = (accountId: string): number => balances[accountId] ?? 0;
  const depositsLiability = -(balance(ACCOUNT_IDS.deposits) + balance(ACCOUNT_IDS.currentDeposits));
  return (
    balance(ACCOUNT_IDS.reserves) +
    world.branches.reduce((total, branch) => total + balance(vaultCashAccountId(branch)), 0) +
    balance(ACCOUNT_IDS.loans) +
    balance(ACCOUNT_IDS.premises) +
    balance(ACCOUNT_IDS.land) +
    balance(ACCOUNT_IDS.equipment) -
    depositsLiability
  );
}

function assetBookValue(world: World): number {
  const balances = world.ledger.balances;
  const balance = (accountId: string): number => balances[accountId] ?? 0;
  return balance(ACCOUNT_IDS.premises) + balance(ACCOUNT_IDS.land) + balance(ACCOUNT_IDS.equipment);
}

function expectNetWorthConsistent(world: World): void {
  expect(getNetWorthBalance(world)).toBe(ledgerNetWorth(world));
  expect(getNetWorthBalance(world) - getYourMoneyBalance(world)).toBe(assetBookValue(world));
  // The loans asset must equal the sum of outstanding loan principals, or the
  // your-money and ledger views of net worth would silently diverge.
  const outstanding = world.loans.reduce((total, loan) => total + loan.outstanding, 0);
  expect(world.ledger.balances[ACCOUNT_IDS.loans] ?? 0).toBe(outstanding);
}

/** Minimal vault: two foundations, a door, a vault door and one safe. */
function buildVaultShell(world: World): void {
  send(world, { type: 'build.foundation', x: 1, y: 1, width: 5, height: 5 });
  send(world, { type: 'build.foundation', x: 5, y: 1, width: 5, height: 5 });
  send(world, { type: 'build.door', x: 1, y: 3 });
  send(world, { type: 'build.vault-door', x: 5, y: 3 });
}

describe('getNetWorthBalance', () => {
  it('equals your money plus asset book value on a fresh world with no plot', () => {
    const world = createWorld({ seed: 1 });
    expect(world.ledger.balances[ACCOUNT_IDS.land] ?? 0).toBe(0);
    expect(getNetWorthBalance(world)).toBe(getYourMoneyBalance(world));
    expectNetWorthConsistent(world);
  });

  it('includes the plot land purchase on a plotted world', () => {
    const world = createWorld({ seed: 1, plotId: 'edge-of-town' });
    expect(world.ledger.balances[ACCOUNT_IDS.land] ?? 0).toBe(500_000);
    expect(getNetWorthBalance(world) - getYourMoneyBalance(world)).toBe(500_000);
    expectNetWorthConsistent(world);
  });

  it('capitalises construction and the safe into assets without changing net worth', () => {
    const world = createWorld({ seed: 1, plotId: 'edge-of-town' });
    const netWorthBefore = getNetWorthBalance(world);
    const yourMoneyBefore = getYourMoneyBalance(world);
    const assetsBefore = assetBookValue(world);

    buildVaultShell(world);
    const yourMoneyBeforeSafe = getYourMoneyBalance(world);
    const netWorthBeforeSafe = getNetWorthBalance(world);
    expect(yourMoneyBeforeSafe).toBeLessThan(yourMoneyBefore);
    expect(netWorthBeforeSafe).toBe(netWorthBefore);

    send(world, { type: 'item.place', itemType: 'safe', x: 7, y: 3, facing: 'north' });
    send(world, { type: 'room.assign', x: 7, y: 3, roomType: 'vault' });

    // Buying the safe moves exactly its cost from your money into equipment.
    expect(getYourMoneyBalance(world)).toBe(yourMoneyBeforeSafe - SAFE_COST_PENCE);
    expect(getNetWorthBalance(world)).toBe(netWorthBeforeSafe);
    expect(world.ledger.balances[ACCOUNT_IDS.equipment] ?? 0).toBe(SAFE_COST_PENCE);

    // Every coin spent went into premises or equipment, so net worth is
    // unchanged from the plotted world while your money fell by the same
    // amount the asset book value rose.
    expect(getNetWorthBalance(world)).toBe(netWorthBefore);
    expect(yourMoneyBefore - getYourMoneyBalance(world)).toBe(assetBookValue(world) - assetsBefore);
    expectNetWorthConsistent(world);
  });

  it('survives a save round trip with identical balances', () => {
    const world = createWorld({ seed: 1, plotId: 'edge-of-town' });
    buildVaultShell(world);
    send(world, { type: 'item.place', itemType: 'safe', x: 7, y: 3, facing: 'north' });
    send(world, { type: 'room.assign', x: 7, y: 3, roomType: 'vault' });

    const restored = deserialise(serialise(world));
    expect(hashWorld(restored)).toBe(hashWorld(world));
    expect(getNetWorthBalance(restored)).toBe(getNetWorthBalance(world));
    expectNetWorthConsistent(restored);
  });
});
