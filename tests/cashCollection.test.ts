import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  applyCommand,
  createWorld,
  getReservesBalance,
  getVaultCashBalance,
  serialise,
  deserialise,
  step,
  TRANSIT_FEE_PENCE,
  collectionTransitAccountId,
  type Command,
  type World,
} from '@reserve/sim';

function send(world: World, command: Command) {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) {
    throw new Error(`unexpected rejection for ${command.type}: ${rejection.reason}`);
  }
  return events;
}

function stepToTick(world: World, tick: number): void {
  while (world.tick < tick) step(world);
}

function ledgerZeroSum(world: World): bigint {
  return Object.values(world.ledger.balances).reduce(
    (total, balance) => total + BigInt(balance),
    0n,
  );
}

function transitBalance(world: World): number {
  const branch = world.branches[0];
  return world.ledger.balances[collectionTransitAccountId(branch)] ?? 0;
}

function transitFeesPaid(world: World): number {
  return world.ledger.balances[ACCOUNT_IDS.transitFees] ?? 0;
}

/**
 * A world with physical vault cash: order a chunk at tick 0, then step to the
 * next morning's 8am delivery. Reserves start at 15,000,000p by default.
 */
/** Vault capacity needs a valid vault with a reachable safe; the vault hides
 * behind an outer room since vaults may not open directly outside. */
function buildVault(world: World): void {
  send(world, { type: 'build.foundation', x: 1, y: 1, width: 5, height: 5 });
  send(world, { type: 'build.foundation', x: 5, y: 1, width: 5, height: 5 });
  send(world, { type: 'build.door', x: 1, y: 3 });
  send(world, { type: 'build.vault-door', x: 5, y: 3 });
  send(world, { type: 'item.place', itemType: 'safe', x: 7, y: 3, facing: 'north' });
  send(world, { type: 'room.assign', x: 7, y: 3, roomType: 'vault' });
}

function createVaultedWorld(orderAmount = 500_000): World {
  const world = createWorld({ seed: 7 });
  buildVault(world);
  send(world, { type: 'cash.order', amount: orderAmount });
  stepToTick(world, 1441);
  if (getVaultCashBalance(world, world.branches[0]) !== orderAmount) {
    throw new Error('fixture order did not deliver');
  }
  return world;
}

describe('cash collection lifecycle', () => {
  it('scheduling moves nothing and charges nothing; pickup happens at the next 8am, not before', () => {
    const world = createVaultedWorld();
    const branch = world.branches[0];
    const vaultBefore = getVaultCashBalance(world, branch);
    const reservesBefore = getReservesBalance(world);
    const feesBefore = transitFeesPaid(world);
    send(world, { type: 'cash.collect', amount: 200_000 });
    expect(getVaultCashBalance(world, branch)).toBe(vaultBefore);
    expect(getReservesBalance(world)).toBe(reservesBefore);
    expect(transitFeesPaid(world)).toBe(feesBefore);
    stepToTick(world, 2879);
    expect(getVaultCashBalance(world, branch)).toBe(vaultBefore);
    expect(transitBalance(world)).toBe(0);
    stepToTick(world, 2880);
    expect(transitBalance(world)).toBe(200_000);
    expect(getVaultCashBalance(world, branch)).toBe(vaultBefore - 200_000);
    expect(transitFeesPaid(world)).toBe(feesBefore + TRANSIT_FEE_PENCE);
  });

  it('keeps the ledger zero-sum at every tick of the lifecycle', () => {
    const world = createVaultedWorld();
    send(world, { type: 'cash.collect', amount: 200_000 });
    for (let tick = world.tick; tick <= 3841; tick += 1) {
      expect(ledgerZeroSum(world)).toBe(0n);
      step(world);
    }
    expect(ledgerZeroSum(world)).toBe(0n);
  });

  it('cash in transit is neither vault cash nor reserves', () => {
    const world = createVaultedWorld();
    send(world, { type: 'cash.collect', amount: 200_000 });
    stepToTick(world, 2879);
    const reservesBeforePickup = getReservesBalance(world);
    stepToTick(world, 2880);
    expect(getVaultCashBalance(world, world.branches[0])).toBe(500_000 - 200_000);
    // Across the pickup tick itself the only reserve movement is the fee: the
    // principal leaves the vault, not reserves, and is nowhere usable.
    expect(getReservesBalance(world)).toBe(reservesBeforePickup - TRANSIT_FEE_PENCE);
    expect(transitBalance(world)).toBe(200_000);
  });

  it('credits reserves exactly at midnight, not at pickup', () => {
    const world = createVaultedWorld();
    send(world, { type: 'cash.collect', amount: 200_000 });
    stepToTick(world, 2880);
    const creditBefore = world.ledger.transactions.some(
      (tx) => tx.description === 'Cash collection credited',
    );
    expect(creditBefore).toBe(false);
    stepToTick(world, 3839);
    expect(transitBalance(world)).toBe(200_000);
    expect(
      world.ledger.transactions.some((tx) => tx.description === 'Cash collection credited'),
    ).toBe(false);
    stepToTick(world, 3840);
    expect(transitBalance(world)).toBe(0);
    const credit = world.ledger.transactions.find(
      (tx) => tx.description === 'Cash collection credited',
    );
    expect(credit).toBeDefined();
    const reservesEntry = credit?.entries.find((entry) => entry.accountId === ACCOUNT_IDS.reserves);
    expect(reservesEntry?.amount).toBe(200_000);
  });

  it('takes what exists when the vault is short at pickup', () => {
    const world = createVaultedWorld();
    const branch = world.branches[0];
    send(world, { type: 'cash.collect', amount: 500_000 });
    stepToTick(world, 2880);
    expect(transitBalance(world)).toBe(500_000);
    expect(getVaultCashBalance(world, branch)).toBe(0);
  });

  it('rejects collections exceeding vault cash at scheduling', () => {
    const world = createVaultedWorld();
    const events = applyCommand(world, { type: 'cash.collect', amount: 600_000 });
    const rejection = events.find((event) => event.type === 'command.rejected');
    expect(rejection).toBeDefined();
  });

  it('cancellation before pickup moves nothing and charges nothing', () => {
    const world = createVaultedWorld();
    const branch = world.branches[0];
    send(world, { type: 'cash.collect', amount: 200_000 });
    send(world, { type: 'cash.collect', amount: 0 });
    const feesBefore = transitFeesPaid(world);
    stepToTick(world, 2880);
    expect(transitBalance(world)).toBe(0);
    expect(getVaultCashBalance(world, branch)).toBe(500_000);
    expect(transitFeesPaid(world)).toBe(feesBefore);
  });
});

describe('transit fees both directions', () => {
  it('charges the fee when an order delivery ships cash', () => {
    const world = createWorld({ seed: 7 });
    buildVault(world);
    send(world, { type: 'cash.order', amount: 100_000 });
    expect(transitFeesPaid(world)).toBe(0);
    stepToTick(world, 1440);
    expect(transitFeesPaid(world)).toBe(TRANSIT_FEE_PENCE);
    expect(ledgerZeroSum(world)).toBe(0n);
  });

  it('charges no fee when nothing ships (no vault capacity)', () => {
    const world = createWorld({ seed: 7 });
    send(world, { type: 'cash.order', amount: 100_000 });
    stepToTick(world, 1440);
    // No vault means no delivery; no shipment means no fee — the truck company's
    // empty run is not a service the bank purchased.
    expect(getVaultCashBalance(world, world.branches[0])).toBe(0);
    expect(transitFeesPaid(world)).toBe(0);
  });

  it('charges nothing for a cancelled order', () => {
    const world = createWorld({ seed: 7 });
    send(world, { type: 'cash.order', amount: 100_000 });
    send(world, { type: 'cash.order', amount: 0 });
    stepToTick(world, 1440);
    expect(transitFeesPaid(world)).toBe(0);
  });

  it('rejects orders the bank cannot afford to execute including the fee', () => {
    const world = createWorld({ seed: 7 });
    const reserves = getReservesBalance(world);
    const events = applyCommand(world, {
      type: 'cash.order',
      amount: reserves - TRANSIT_FEE_PENCE + 1,
    });
    expect(events.some((event) => event.type === 'command.rejected')).toBe(true);
    const affordable = applyCommand(world, {
      type: 'cash.order',
      amount: reserves - TRANSIT_FEE_PENCE,
    });
    expect(affordable.some((event) => event.type === 'command.rejected')).toBe(false);
  });

  it('posts the fee as an expense with money leaving the bank', () => {
    const world = createWorld({ seed: 7 });
    buildVault(world);
    send(world, { type: 'cash.order', amount: 100_000 });
    stepToTick(world, 1440);
    const feeTx = world.ledger.transactions.find((tx) => tx.description === 'Transit fee');
    expect(feeTx).toBeDefined();
    const expenseEntry = feeTx?.entries.find(
      (entry) => entry.accountId === ACCOUNT_IDS.transitFees,
    );
    expect(expenseEntry?.amount).toBe(TRANSIT_FEE_PENCE);
    const reservesEntry = feeTx?.entries.find((entry) => entry.accountId === ACCOUNT_IDS.reserves);
    expect(reservesEntry?.amount).toBe(-TRANSIT_FEE_PENCE);
  });
});

describe('serialization', () => {
  it('round-trips a pending collection', () => {
    const world = createVaultedWorld();
    send(world, { type: 'cash.collect', amount: 200_000 });
    const restored = deserialise(serialise(world));
    expect(restored.branches[0].pendingCashCollectionPence).toBe(200_000);
  });

  it('round-trips in-transit cash through the transit account', () => {
    const world = createVaultedWorld();
    send(world, { type: 'cash.collect', amount: 200_000 });
    stepToTick(world, 2880);
    const restored = deserialise(serialise(world));
    expect(restored.ledger.balances[collectionTransitAccountId(restored.branches[0])]).toBe(
      200_000,
    );
  });

  it('defaults cleanly when the field is absent', () => {
    const world = createVaultedWorld();
    const restored = deserialise(serialise(world));
    expect(restored.branches[0].pendingCashCollectionPence ?? 0).toBe(0);
  });

  it('loads pre-transit-fee saves by materializing missing accounts at zero', () => {
    // Saves written before the fee milestone lack the transit-fees account.
    // The absent-means-default migration must load them cleanly — this is what
    // keeps SAVE_VERSION unchanged when the chart of accounts grows.
    const world = createWorld({ seed: 7 });
    const saved = JSON.parse(serialise(world)) as {
      world: { ledger: { accounts: Record<string, unknown>; balances: Record<string, number> } };
    };
    delete saved.world.ledger.accounts['transit-fees'];
    delete saved.world.ledger.balances['transit-fees'];
    const restored = deserialise(JSON.stringify(saved));
    expect(restored.ledger.accounts['transit-fees']?.type).toBe('expense');
    expect(restored.ledger.balances['transit-fees']).toBe(0);
  });

  it('loads saves predating pendingCashCollectionPence with no pending collection', () => {
    const world = createVaultedWorld();
    send(world, { type: 'cash.collect', amount: 200_000 });
    const saved = JSON.parse(serialise(world)) as {
      world: { branches: Array<Record<string, unknown>> };
    };
    delete saved.world.branches[0]?.['pendingCashCollectionPence'];
    const restored = deserialise(JSON.stringify(saved));
    expect(restored.branches[0].pendingCashCollectionPence ?? 0).toBe(0);
  });
});
