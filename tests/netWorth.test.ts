import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  applyCommand,
  collectionTransitAccountId,
  createWorld,
  deserialise,
  getNetWorthBalance,
  getYourMoneyBalance,
  hashWorld,
  SAFE_COST_PENCE,
  serialise,
  step,
  TRANSIT_FEE_PENCE,
  vaultCashAccountId,
  type Command,
  type LedgerTransaction,
  type World,
} from '@reserve/sim';

import { buildPaceBank } from '../scripts/paceBank.ts';

function send(world: World, command: Command): void {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) {
    throw new Error(`unexpected rejection for ${command.type}: ${rejection.reason}`);
  }
}

function stepToTick(world: World, tick: number): void {
  while (world.tick < tick) step(world);
}

/**
 * Accounts that make up "your money": every place the bank's cash can
 * physically sit — central-bank reserves, vault cash (`cash-<branch>`), teller
 * drawers (`cash-desk-*`), staff-carried cash (`cash-carried-*`) and collection
 * vans (`collection-transit-*`) — plus the loans asset and the deposit
 * liabilities (whose ledger balances are negative, so they subtract
 * themselves).
 */
const YOUR_MONEY_STATIC_ACCOUNTS: ReadonlySet<string> = new Set([
  ACCOUNT_IDS.reserves,
  ACCOUNT_IDS.loans,
  ACCOUNT_IDS.deposits,
  ACCOUNT_IDS.currentDeposits,
]);

function isYourMoneyAccount(accountId: string): boolean {
  return (
    YOUR_MONEY_STATIC_ACCOUNTS.has(accountId) ||
    accountId.startsWith('cash-') ||
    accountId.startsWith('collection-transit-')
  );
}

/** Net worth accounts: your money plus the owned-asset book values. */
function isNetWorthAccount(accountId: string): boolean {
  return (
    isYourMoneyAccount(accountId) ||
    accountId === ACCOUNT_IDS.premises ||
    accountId === ACCOUNT_IDS.land ||
    accountId === ACCOUNT_IDS.equipment
  );
}

/**
 * Net worth recomputed straight from raw ledger balances: every account that
 * makes up your money or the asset book value, summed with deposits keeping
 * their negative (credit) sign.
 */
function ledgerNetWorth(world: World): number {
  let total = 0;
  for (const [accountId, balance] of Object.entries(world.ledger.balances)) {
    if (isNetWorthAccount(accountId)) total += balance;
  }
  return total;
}

/**
 * Your money recomputed straight from raw ledger balances — the independent
 * counterpart of getYourMoneyBalance. `includeCarried` toggles the
 * `cash-carried-*` accounts so tests can price carried cash on its own.
 */
function ledgerYourMoney(world: World, includeCarried = true): number {
  let total = 0;
  for (const [accountId, balance] of Object.entries(world.ledger.balances)) {
    if (!isYourMoneyAccount(accountId)) continue;
    if (!includeCarried && accountId.startsWith('cash-carried-')) continue;
    total += balance;
  }
  return total;
}

function carriedCashTotal(world: World): number {
  let total = 0;
  for (const [accountId, balance] of Object.entries(world.ledger.balances)) {
    if (accountId.startsWith('cash-carried-')) total += balance;
  }
  return total;
}

function collectionInTransit(world: World): number {
  return world.ledger.balances[collectionTransitAccountId(world.branches[0])] ?? 0;
}

function assetBookValue(world: World): number {
  const balances = world.ledger.balances;
  const balance = (accountId: string): number => balances[accountId] ?? 0;
  return balance(ACCOUNT_IDS.premises) + balance(ACCOUNT_IDS.land) + balance(ACCOUNT_IDS.equipment);
}

/**
 * The profit-and-loss the world posted between two balance snapshots, as the
 * exact net-worth delta it caused: every transaction sums to zero, so the
 * change on non-net-worth (income/expense) accounts is minus the change on
 * net-worth accounts. Positive means net worth rose (income), negative means
 * it fell (fees, wages, write-offs).
 */
function pnlPostedBetween(before: Readonly<Record<string, number>>, world: World): number {
  let pnl = 0;
  for (const [accountId, after] of Object.entries(world.ledger.balances)) {
    if (isNetWorthAccount(accountId)) continue;
    pnl -= after - (before[accountId] ?? 0);
  }
  return pnl;
}

function snapshotBalances(world: World): Record<string, number> {
  return { ...world.ledger.balances };
}

function expectNetWorthConsistent(world: World): void {
  expect(getNetWorthBalance(world)).toBe(ledgerNetWorth(world));
  expect(getYourMoneyBalance(world)).toBe(ledgerYourMoney(world));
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

/** A world with physical vault cash: order a chunk at tick 0, delivered at 08:00. */
function createVaultedWorld(orderAmount = 500_000): World {
  const world = createWorld({ seed: 7 });
  buildVaultShell(world);
  send(world, { type: 'item.place', itemType: 'safe', x: 7, y: 3, facing: 'north' });
  send(world, { type: 'room.assign', x: 7, y: 3, roomType: 'vault' });
  send(world, { type: 'cash.order', amount: orderAmount });
  stepToTick(world, 1441);
  if (world.ledger.balances[vaultCashAccountId(world.branches[0])] !== orderAmount) {
    throw new Error('fixture order did not deliver');
  }
  return world;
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

describe('cash in motion keeps net worth whole', () => {
  it('a collection pickup and midnight credit move only the transit fee through net worth', () => {
    const world = createVaultedWorld(800_000);
    const branch = world.branches[0];
    send(world, { type: 'cash.collect', amount: 400_000, branchId: branch.id });
    stepToTick(world, 2879);

    // Tick 2880 is the next 08:00: the van collects 400,000 from the vault.
    const netWorthBeforePickup = getNetWorthBalance(world);
    const yourMoneyBeforePickup = getYourMoneyBalance(world);
    const balancesBeforePickup = snapshotBalances(world);
    step(world);
    expect(world.tick).toBe(2880);
    // Cash in the van is still the bank's money until the midnight credit.
    expect(collectionInTransit(world)).toBe(400_000);
    const pickupPnl = pnlPostedBetween(balancesBeforePickup, world);
    // Nothing else can post at 08:00 in this closed bank: the only profit-and-
    // loss is the transit fee, so net worth falls by exactly that fee.
    expect(pickupPnl).toBe(-TRANSIT_FEE_PENCE);
    expect(getNetWorthBalance(world) - netWorthBeforePickup).toBe(pickupPnl);
    expect(getYourMoneyBalance(world) - yourMoneyBeforePickup).toBe(pickupPnl);

    // The van rides until midnight; the balance is unchanged all day.
    stepToTick(world, 3839);
    expect(collectionInTransit(world)).toBe(400_000);
    const netWorthBeforeCredit = getNetWorthBalance(world);
    const yourMoneyBeforeCredit = getYourMoneyBalance(world);
    const balancesBeforeCredit = snapshotBalances(world);
    step(world);
    expect(world.tick).toBe(3840);
    expect(collectionInTransit(world)).toBe(0);
    const credit = world.ledger.transactions.find(
      (transaction) =>
        transaction.tick === world.tick && transaction.description === 'Cash collection credited',
    );
    const reservesEntry = credit?.entries.find((entry) => entry.accountId === ACCOUNT_IDS.reserves);
    expect(reservesEntry?.amount).toBe(400_000);
    // Midnight also posts reserve interest; net worth moves by exactly the
    // profit-and-loss posted this tick, nothing else.
    const creditPnl = pnlPostedBetween(balancesBeforeCredit, world);
    expect(creditPnl).toBeGreaterThan(0);
    expect(getNetWorthBalance(world) - netWorthBeforeCredit).toBe(creditPnl);
    expect(getYourMoneyBalance(world) - yourMoneyBeforeCredit).toBe(creditPnl);
    expectNetWorthConsistent(world);
  });

  it('a deposit into a teller drawer and the cash ferry leave net worth flat', () => {
    const world = createWorld({ seed: 7, plotId: 'edge-of-town' });
    buildPaceBank(world, false, { tellerCount: 2 });
    send(world, { type: 'cash.order', amount: 2_000_000, branchId: 'branch-1' });

    const touchesDeskAndDeposits = (transaction: LedgerTransaction): boolean => {
      const accountIds = transaction.entries.map((entry) => entry.accountId);
      return (
        accountIds.some((accountId) => accountId.startsWith('cash-desk-')) &&
        accountIds.some(
          (accountId) =>
            accountId === ACCOUNT_IDS.deposits || accountId === ACCOUNT_IDS.currentDeposits,
        )
      );
    };
    const touchesCarried = (transaction: LedgerTransaction): boolean =>
      transaction.entries.some((entry) => entry.accountId.startsWith('cash-carried-'));

    // Step until a customer deposit settles into a teller drawer, then keep
    // stepping until the first cash ferry (desk <-> carried <-> vault) posts.
    let depositStep: {
      tick: number;
      transaction: LedgerTransaction;
      netWorthDelta: number;
      yourMoneyDelta: number;
      pnl: number;
    } | null = null;
    let ferryStep: {
      tick: number;
      transaction: LedgerTransaction;
      netWorthDelta: number;
      yourMoneyDelta: number;
      pnl: number;
    } | null = null;
    for (let index = 0; index < 8 * 1440; index += 1) {
      const netWorthBefore = getNetWorthBalance(world);
      const yourMoneyBefore = getYourMoneyBalance(world);
      const balancesBefore = snapshotBalances(world);
      step(world);
      const tickTransactions = world.ledger.transactions.filter(
        (transaction) => transaction.tick === world.tick,
      );
      const netWorthDelta = getNetWorthBalance(world) - netWorthBefore;
      const yourMoneyDelta = getYourMoneyBalance(world) - yourMoneyBefore;
      const pnl = pnlPostedBetween(balancesBefore, world);

      if (depositStep === null) {
        const deposit = tickTransactions.find(touchesDeskAndDeposits);
        if (deposit !== undefined) {
          depositStep = {
            tick: world.tick,
            transaction: deposit,
            netWorthDelta,
            yourMoneyDelta,
            pnl,
          };
        }
      } else if (ferryStep === null) {
        const ferry = tickTransactions.find(touchesCarried);
        if (ferry !== undefined) {
          ferryStep = {
            tick: world.tick,
            transaction: ferry,
            netWorthDelta,
            yourMoneyDelta,
            pnl,
          };
          break;
        }
      }
    }

    expect(depositStep).not.toBeNull();
    expect(ferryStep).not.toBeNull();
    if (depositStep === null || ferryStep === null) return;

    // The deposit raised desk cash and the deposits liability by the same
    // amount: every entry sits on a net-worth account, so the transaction
    // itself contributes exactly zero and the tick's whole net-worth delta is
    // the (here nil) profit-and-loss posted alongside it.
    expect(
      depositStep.transaction.entries.every((entry) => isNetWorthAccount(entry.accountId)),
    ).toBe(true);
    expect(depositStep.pnl).toBe(0);
    expect(depositStep.netWorthDelta).toBe(0);
    expect(depositStep.yourMoneyDelta).toBe(0);

    // Same for the ferry leg: cash only moved between bank-owned accounts.
    expect(ferryStep.transaction.entries.every((entry) => isNetWorthAccount(entry.accountId))).toBe(
      true,
    );
    expect(ferryStep.pnl).toBe(0);
    expect(ferryStep.netWorthDelta).toBe(0);
    expect(ferryStep.yourMoneyDelta).toBe(0);
    expectNetWorthConsistent(world);
  });

  it('counts cash carried mid-trip in your money', () => {
    const world = createWorld({ seed: 7, plotId: 'edge-of-town' });
    buildPaceBank(world, false, { tellerCount: 2 });
    send(world, { type: 'cash.order', amount: 2_000_000, branchId: 'branch-1' });

    // Step until a teller is physically carrying cash.
    let carriedTick = -1;
    for (let index = 0; index < 8 * 1440 && carriedTick < 0; index += 1) {
      step(world);
      if (carriedCashTotal(world) > 0) carriedTick = world.tick;
    }
    expect(carriedTick).toBeGreaterThan(0);
    expect(carriedCashTotal(world)).toBeGreaterThan(0);

    const carried = carriedCashTotal(world);
    expect(getYourMoneyBalance(world)).toBe(ledgerYourMoney(world, true));
    expect(ledgerYourMoney(world, true)).toBe(ledgerYourMoney(world, false) + carried);
    expectNetWorthConsistent(world);
  });
});
