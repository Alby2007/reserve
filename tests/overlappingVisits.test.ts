import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  applyCommand,
  createWorld,
  forceRivalOffer,
  getActiveBranch,
  step,
  worldTimeAtTick,
  type Command,
  type World,
} from '@reserve/sim';

function buildBank(world: World): void {
  const commands: Command[] = [
    { type: 'build.foundation', x: 1, y: 1, width: 7, height: 7 },
    { type: 'build.foundation', x: 7, y: 1, width: 5, height: 5 },
    { type: 'build.foundation', x: 11, y: 1, width: 8, height: 5 },
    { type: 'build.door', x: 3, y: 7 },
    { type: 'build.vault-door', x: 7, y: 3 },
    { type: 'build.door', x: 12, y: 5 },
    { type: 'item.place', itemType: 'teller-counter', x: 3, y: 3, facing: 'east' },
    { type: 'item.place', itemType: 'chair', x: 4, y: 3, facing: 'east' },
    { type: 'item.place', itemType: 'safe', x: 9, y: 3, facing: 'north' },
    { type: 'item.place', itemType: 'desk', x: 13, y: 3, facing: 'north' },
    { type: 'item.place', itemType: 'chair', x: 13, y: 2, facing: 'north' },
    { type: 'item.place', itemType: 'chair', x: 13, y: 4, facing: 'north' },
    { type: 'item.place', itemType: 'filing-cabinet', x: 12, y: 2, facing: 'north' },
    { type: 'room.assign', x: 3, y: 3, roomType: 'banking-hall' },
    { type: 'room.assign', x: 9, y: 3, roomType: 'vault' },
    { type: 'room.assign', x: 13, y: 3, roomType: 'office' },
    { type: 'staff.hire', role: 'teller' },
    { type: 'staff.hire', role: 'loan-officer' },
    { type: 'service.set', service: 'current', enabled: true },
    { type: 'cash.order', amount: 500_000 },
    { type: 'branch.open' },
  ];
  for (const command of commands) applyCommand(world, command);
}

/** Ledger-per-product reconciliation: a payout exceeding an account's balance breaks it. */
function productReconciliationViolations(world: World): string[] {
  const violations: string[] = [];
  const products = [
    { product: 'savings', ledgerId: ACCOUNT_IDS.deposits },
    { product: 'current', ledgerId: ACCOUNT_IDS.currentDeposits },
  ] as const;
  for (const { product, ledgerId } of products) {
    const accountTotal = world.savingsAccounts
      .filter((account) => account.product === product)
      .reduce((sum, account) => sum + account.balance, 0);
    const ledgerBalance = world.ledger.balances[ledgerId] ?? 0;
    if (ledgerBalance !== -accountTotal) {
      violations.push(
        `${product}: ledger ${ledgerId} is ${ledgerBalance} but accounts sum to ${accountTotal}`,
      );
    }
  }
  return violations;
}

interface OverlapRun {
  injected: boolean;
  sawOverlap: boolean;
  withdrawServedFirst: boolean;
  accountClosed: boolean;
  reconciliationViolations: string[];
  closurePaidPence: number;
  balanceAtInjection: number;
  withdrawAmount: number;
  minObservedBalance: number;
}

/**
 * Drives the seeded scenario: a busy bank, an organic routine holder visit
 * queuing to withdraw, and a leaver visit for the same account injected through
 * the world's own pendingVisits mechanism the moment the holder is inside —
 * exactly what midnight scheduling produces when the timings collide. With one
 * teller counter the queue is FIFO, so the earlier-arriving holder is served
 * first; the leaver's close amount was fixed at spawn, before the withdrawal.
 */
function runOverlapScenario(world: World): OverlapRun {
  const run: OverlapRun = {
    injected: false,
    sawOverlap: false,
    withdrawServedFirst: false,
    accountClosed: false,
    reconciliationViolations: [],
    closurePaidPence: 0,
    balanceAtInjection: 0,
    withdrawAmount: 0,
    minObservedBalance: Number.POSITIVE_INFINITY,
  };
  let targetAccountId: string | null = null;
  let holderCustomerId: string | null = null;
  let withdrawServeTick: number | null = null;
  let targetProduct: 'savings' | 'current' = 'savings';
  let closedPenceBefore = 0;
  const endTick = world.tick + 12 * 1440;

  while (world.tick < endTick) {
    step(world);
    run.reconciliationViolations.push(...productReconciliationViolations(world));
    const branch = getActiveBranch(world);
    const time = worldTimeAtTick(world.tick);

    if (!run.injected) {
      if (time.minuteOfDay >= 9 * 60 && time.minuteOfDay < 13 * 60) {
        for (const customer of branch.customers) {
          if (customer.x < 0) continue;
          if (
            (customer.visitType !== 'cash-draw' &&
              customer.visitType !== 'savings-withdrawal' &&
              customer.visitType !== 'cash-payin') ||
            customer.transactionType !== 'withdraw'
          )
            continue;
          if (customer.status !== 'queuing' && customer.status !== 'being-served') continue;
          const account = world.savingsAccounts.find((a) => a.id === customer.accountId);
          if (account === undefined || account.leaving || account.balance < 500) continue;
          account.leaving = true;
          targetProduct = account.product;
          closedPenceBefore = world.town.depositMovementToday[account.product].closedPence;
          world.town.pendingVisits.push({
            kind: 'leaver',
            product: account.product,
            accountId: account.id,
            residentId: account.residentId,
            person: account.person,
            minute: time.minuteOfDay + 2,
          });
          run.injected = true;
          run.balanceAtInjection = account.balance;
          run.withdrawAmount = customer.transactionAmount;
          targetAccountId = account.id;
          holderCustomerId = customer.id;
          break;
        }
      }
      continue;
    }

    const account = world.savingsAccounts.find((a) => a.id === targetAccountId);
    if (account !== undefined) {
      run.minObservedBalance = Math.min(run.minObservedBalance, account.balance);
      if (
        withdrawServeTick === null &&
        account.balance <= run.balanceAtInjection - run.withdrawAmount
      ) {
        withdrawServeTick = world.tick;
      }
    }
    const inside = branch.customers.filter((c) => c.accountId === targetAccountId && c.x >= 0);
    const holderInside = inside.some((c) => c.id === holderCustomerId);
    const leaverInside = inside.some((c) => c.id !== holderCustomerId);
    if (holderInside && leaverInside) run.sawOverlap = true;

    if (account === undefined) {
      run.accountClosed = true;
      run.withdrawServedFirst = withdrawServeTick !== null && withdrawServeTick < world.tick;
      // Closure payout for the day, less whatever was already paid before injection.
      run.closurePaidPence =
        world.town.depositMovementToday[targetProduct].closedPence - closedPenceBefore;
      break;
    }
    if (world.tick > endTick - 1) break;
  }
  return run;
}

describe('overlapping visits for one account', () => {
  it('never pays out more than the account holds when a holder withdrawal overlaps a leaver closure', () => {
    const world = createWorld({ seed: 11 });
    buildBank(world);
    while (world.tick < 4 * 1440) step(world);
    expect(world.savingsAccounts.length).toBeGreaterThan(0);

    const run = runOverlapScenario(world);

    // The scenario must genuinely happen, or the assertions below prove nothing.
    expect(run.injected).toBe(true);
    expect(run.sawOverlap).toBe(true);
    expect(run.accountClosed).toBe(true);
    expect(run.withdrawServedFirst).toBe(true);

    // The closure pays exactly what is actually left after the withdrawal —
    // balance at injection minus the withdrawal served first; nothing else
    // touches the account within the hour. On the unfixed code it pays the
    // full spawn-time balance (45951 against 42494 with this seed) and the
    // ledger no longer reconciles with the per-account records.
    expect(run.closurePaidPence).toBe(run.balanceAtInjection - run.withdrawAmount);
    expect(run.reconciliationViolations).toEqual([]);
  });

  it('pays nothing and is not refused when a part move empties the account before the closure', () => {
    const world = createWorld({ seed: 11 });
    buildBank(world);
    while (world.tick < 4 * 1440) step(world);
    const account = world.savingsAccounts.find((candidate) => candidate.balance >= 5000);
    expect(account).toBeDefined();
    if (account === undefined) return;
    const branch = getActiveBranch(world);

    // A part move for the whole balance, then a leaver for the same account —
    // both through the pendingVisits mechanism midnight scheduling uses. The
    // part move sets off first and is ahead in the single queue.
    let phase: 'inject-part-move' | 'inject-leaver' | 'watch' = 'inject-part-move';
    const originalBalance = account.balance;
    let partMoveInside = false;
    let leaverSpawned = false;
    let paidTotal = 0;
    let accountClosed = false;
    let leaverFrozenAmount: number | null = null;
    let withdrawRefusedDelta = 0;
    let missedWithdrawalSeen = false;
    const refusedBefore = world.customerFiguresToday.withdrawalsRefused;
    const closedPenceBefore = world.town.depositMovementToday[account.product].closedPence;
    let closedPencePaid: number | null = null;
    const endTick = world.tick + 2 * 1440;

    while (world.tick < endTick) {
      const time = worldTimeAtTick(world.tick);
      if (phase === 'inject-part-move' && time.minuteOfDay >= 9 * 60 + 30) {
        world.town.pendingVisits.push({
          kind: 'part-move',
          product: account.product,
          accountId: account.id,
          residentId: account.residentId,
          person: account.person,
          minute: time.minuteOfDay + 2,
          amountPence: originalBalance,
        });
        phase = 'inject-leaver';
      } else if (phase === 'inject-leaver') {
        // Wait for the part move to reach the counter, not just the plot:
        // service goes in queue order, so a leaver who sets off now must be
        // served after it no matter which door either of them came in by.
        // Injecting at first sight of the plot was a race — the two customers
        // can enter through different doors, and a lucky leaver used to reach
        // the counter first.
        const atCounter = branch.customers.some(
          (customer) =>
            customer.accountId === account.id &&
            customer.visitType === 'part-move' &&
            (customer.status === 'queuing' || customer.status === 'being-served'),
        );
        if (atCounter) {
          partMoveInside = true;
          account.leaving = true;
          world.town.pendingVisits.push({
            kind: 'leaver',
            product: account.product,
            accountId: account.id,
            residentId: account.residentId,
            person: account.person,
            minute: time.minuteOfDay + 2,
          });
          phase = 'watch';
        }
      }
      step(world);
      if (world.insolvency.missedWithdrawalToday) missedWithdrawalSeen = true;
      if (phase === 'watch') {
        const leaverCustomer = branch.customers.find(
          (customer) =>
            customer.accountId === account.id && customer.x >= 0 && customer.visitType === 'leaver',
        );
        if (leaverCustomer !== undefined) {
          leaverSpawned = true;
          if (leaverFrozenAmount === null) leaverFrozenAmount = leaverCustomer.transactionAmount;
        }
        if (!world.savingsAccounts.some((candidate) => candidate.id === account.id)) {
          accountClosed = true;
          withdrawRefusedDelta = world.customerFiguresToday.withdrawalsRefused - refusedBefore;
          // What this account paid out, measured on the account itself: the
          // window never crosses midnight and a leaving account draws no
          // routine visits, so every balance movement is a counter payout.
          // The branch-wide withdrawn figure cannot serve here — it mixes in
          // every other holder's organic withdrawal in the same window.
          paidTotal = originalBalance - account.balance;
          closedPencePaid =
            world.town.depositMovementToday[account.product].closedPence - closedPenceBefore;
          break;
        }
      }
      if (worldTimeAtTick(world.tick).minuteOfDay >= 16 * 60) break;
    }

    // The overlap must genuinely happen, or the assertions below prove nothing.
    expect(partMoveInside).toBe(true);
    expect(leaverSpawned).toBe(true);
    expect(accountClosed).toBe(true);
    // The leaver set off while the account still held everything — the closure
    // visit carried the full amount. Without that, paying nothing at the
    // counter would be trivially true rather than the service-time cap at work.
    expect(leaverFrozenAmount).toBe(originalBalance);
    // The part move paid the whole balance; the closure then had nothing left
    // to pay. In total the account paid out exactly what it held — on the
    // unfixed code the closure pays the spawn-time balance on top, and the
    // account would sit negative had it not been removed.
    expect(paidTotal).toBe(originalBalance);
    expect(closedPencePaid).toBe(0);
    // Nothing left is not a refusal: the bank was never short of cash.
    expect(withdrawRefusedDelta).toBe(0);
    expect(missedWithdrawalSeen).toBe(false);
    expect(productReconciliationViolations(world)).toEqual([]);
  });

  it('does not send a part move while a customer for the account is in a branch', () => {
    const world = createWorld({ seed: 11 });
    buildBank(world);
    while (world.tick < 4 * 1440) step(world);
    const account = world.savingsAccounts.find((candidate) => candidate.balance >= 5000);
    expect(account).toBeDefined();
    if (account === undefined) return;
    const branch = getActiveBranch(world);

    // Wait for a routine holder visit for any account, then use that account:
    // the part move is injected while its holder is verifiably inside.
    let holderAccountId: string | null = null;
    const endTick = world.tick + 6 * 1440;
    let partMoveSpawnedWhileInside = false;
    let partMoveSpawnedAfterLeaving = false;
    let phase: 'wait-holder' | 'inside-window' | 'after-leaving' = 'wait-holder';
    while (world.tick < endTick) {
      step(world);
      const time = worldTimeAtTick(world.tick);
      if (time.minuteOfDay >= 15 * 60) {
        // Late in the day injected visits would never fire; reset the phase machine.
        if (phase !== 'wait-holder') break;
        continue;
      }
      if (phase === 'wait-holder' && time.minuteOfDay >= 9 * 60 && time.minuteOfDay < 12 * 60) {
        for (const customer of branch.customers) {
          if (
            customer.x < 0 ||
            (customer.visitType !== 'cash-draw' &&
              customer.visitType !== 'savings-withdrawal' &&
              customer.visitType !== 'cash-payin')
          )
            continue;
          const holderAccount = world.savingsAccounts.find((a) => a.id === customer.accountId);
          if (holderAccount === undefined || holderAccount.leaving) continue;
          holderAccountId = holderAccount.id;
          world.town.pendingVisits.push({
            kind: 'part-move',
            product: holderAccount.product,
            accountId: holderAccount.id,
            residentId: holderAccount.residentId,
            person: holderAccount.person,
            minute: time.minuteOfDay + 1,
            amountPence: 1000,
          });
          phase = 'inside-window';
          break;
        }
        continue;
      }
      if (phase === 'inside-window') {
        const holderStillInside = branch.customers.some(
          (customer) => customer.accountId === holderAccountId && customer.x >= 0,
        );
        const partMoveInside = branch.customers.some(
          (customer) =>
            customer.accountId === holderAccountId &&
            customer.x >= 0 &&
            customer.visitType === 'part-move',
        );
        if (partMoveInside && holderStillInside) partMoveSpawnedWhileInside = true;
        if (!holderStillInside) {
          // The holder has left; any part-move customer inside now proves nothing
          // about the overlap window, so watch for a fresh injection instead.
          if (!partMoveInside) {
            const account2 = world.savingsAccounts.find((a) => a.id === holderAccountId);
            if (account2 !== undefined && time.minuteOfDay < 15 * 60) {
              world.town.pendingVisits.push({
                kind: 'part-move',
                product: account2.product,
                accountId: account2.id,
                residentId: account2.residentId,
                person: account2.person,
                minute: time.minuteOfDay + 1,
                amountPence: 1000,
              });
              phase = 'after-leaving';
            } else break;
          } else break;
        }
        continue;
      }
      if (phase === 'after-leaving') {
        const partMoveInside = branch.customers.some(
          (customer) =>
            customer.accountId === holderAccountId &&
            customer.x >= 0 &&
            customer.visitType === 'part-move',
        );
        if (partMoveInside) {
          partMoveSpawnedAfterLeaving = true;
          break;
        }
      }
    }

    expect(holderAccountId).not.toBeNull();
    // While the holder was inside the part move never set off…
    expect(partMoveSpawnedWhileInside).toBe(false);
    // …and once the branch was clear of the account, it did.
    expect(partMoveSpawnedAfterLeaving).toBe(true);
  });

  it('never lets a balance go negative across a long overlapping crisis run', () => {
    const world = createWorld({ seed: 11 });
    buildBank(world);
    // Floor-rate appeal keeps leaver closures plentiful; offers and forced
    // overlaps add the part moves and the collisions. Current accounts on, so
    // both products are exercised.
    applyCommand(world, { type: 'savings.set-rate', rateBps: 0 });
    const branch = getActiveBranch(world);
    while (world.tick < 3 * 1440) step(world);
    expect(world.savingsAccounts.length).toBeGreaterThan(0);

    const negativeSightings: string[] = [];
    const reconciliationSightings: string[] = [];
    const overlapAccountIds = new Set<string>();
    const cappedCustomerIds = new Set<string>();
    let injectedOverlaps = 0;
    let offersForced = 0;
    let closuresSeen = 0;
    let limitEnabled = false;
    const endTick = world.tick + 14 * 1440;

    while (world.tick < endTick) {
      const timeBefore = worldTimeAtTick(world.tick);

      // Offers forced back on whenever they lapse: part moves and leavers
      // keep flowing for the whole run.
      if (world.town.rival.offer === null && timeBefore.minuteOfDay === 0) {
        forceRivalOffer(world.town.rival, timeBefore.day, world.town.rivalSavingsRateBps);
        offersForced += 1;
      }
      // The crisis machinery switched on for the middle stretch only.
      if (!limitEnabled && timeBefore.day === 6 && timeBefore.minuteOfDay === 0) {
        applyCommand(world, { type: 'cash.set-daily-limit', enabled: true, limitPence: 50_000 });
        applyCommand(world, {
          type: 'cash.set-notice-threshold',
          enabled: true,
          thresholdPence: 200_000,
          branchId: branch.id,
        });
        limitEnabled = true;
      }
      if (limitEnabled && timeBefore.day === 10 && timeBefore.minuteOfDay === 0) {
        applyCommand(world, { type: 'cash.set-daily-limit', enabled: false, limitPence: 50_000 });
        applyCommand(world, {
          type: 'cash.set-notice-threshold',
          enabled: false,
          thresholdPence: 200_000,
          branchId: branch.id,
        });
      }

      // Harness-forced overlaps through the world's own pendingVisits: when a
      // holder is verifiably inside queuing to withdraw, a leaver for the same
      // account sets off — the collision midnight scheduling cannot be made to
      // produce on cue, produced through the same mechanism. Capped in count so
      // the run stays mostly organic.
      if (
        injectedOverlaps < 6 &&
        timeBefore.minuteOfDay >= 9 * 60 + 30 &&
        timeBefore.minuteOfDay < 13 * 60
      ) {
        for (const customer of branch.customers) {
          if (customer.x < 0) continue;
          if (
            (customer.visitType !== 'cash-draw' &&
              customer.visitType !== 'savings-withdrawal' &&
              customer.visitType !== 'cash-payin') ||
            customer.transactionType !== 'withdraw'
          )
            continue;
          if (customer.status !== 'queuing' && customer.status !== 'being-served') continue;
          const account = world.savingsAccounts.find((a) => a.id === customer.accountId);
          if (account === undefined || account.leaving || account.balance < 500) continue;
          account.leaving = true;
          world.town.pendingVisits.push({
            kind: 'leaver',
            product: account.product,
            accountId: account.id,
            residentId: account.residentId,
            person: account.person,
            minute: timeBefore.minuteOfDay + 2,
          });
          injectedOverlaps += 1;
          break;
        }
      }

      const accountsBefore = new Set(world.savingsAccounts.map((a) => a.id));
      step(world);

      // The invariant itself: after every tick, no balance below zero.
      for (const account of world.savingsAccounts) {
        if (account.balance < 0) {
          negativeSightings.push(`${account.id} at tick ${world.tick}: ${account.balance}`);
        }
      }
      reconciliationSightings.push(...productReconciliationViolations(world));

      for (const id of accountsBefore) {
        if (!world.savingsAccounts.some((a) => a.id === id)) closuresSeen += 1;
      }

      // Occurrence tracking: two customers for one account inside at once…
      const insideByAccount = new Map<string, number>();
      for (const customer of branch.customers) {
        if (customer.accountId === null || customer.x < 0) continue;
        insideByAccount.set(customer.accountId, (insideByAccount.get(customer.accountId) ?? 0) + 1);
        // …and a served customer whose fixed amount exceeds what the account
        // still holds — the moment the service-time cap engages.
        if (customer.status === 'being-served' && customer.transactionAmount > 0) {
          const account = world.savingsAccounts.find((a) => a.id === customer.accountId);
          if (
            account !== undefined &&
            (customer.transactionType === 'withdraw' || customer.transactionType === 'close') &&
            customer.transactionAmount > account.balance
          ) {
            cappedCustomerIds.add(customer.id);
          }
        }
      }
      for (const [accountId, count] of insideByAccount) {
        if (count >= 2) overlapAccountIds.add(accountId);
      }
    }

    // The scenario must genuinely happen, or the invariant proves nothing.
    expect(closuresSeen).toBeGreaterThan(0);
    expect(offersForced).toBeGreaterThan(0);
    expect(limitEnabled).toBe(true);
    expect(injectedOverlaps).toBeGreaterThan(0);
    expect(overlapAccountIds.size).toBeGreaterThan(0);
    expect(cappedCustomerIds.size).toBeGreaterThan(0);
    // The invariant.
    expect(negativeSightings).toEqual([]);
    expect([...new Set(reconciliationSightings)]).toEqual([]);
  });
});
