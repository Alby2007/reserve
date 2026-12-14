import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  applyCommand,
  createPrngState,
  createWorld,
  deserialise,
  hashWorld,
  nextPrng,
  replay,
  serialise,
  step,
  type Command,
  type World,
} from '@reserve/sim';

function createLoanBankWorld(): World {
  const world = createWorld({ seed: 11 });
  const send = (command: Command) => applyCommand(world, command);
  send({ type: 'build.foundation', x: 1, y: 1, width: 7, height: 7 });
  send({ type: 'build.foundation', x: 7, y: 1, width: 5, height: 5 });
  send({ type: 'build.foundation', x: 11, y: 1, width: 8, height: 5 });
  send({ type: 'build.door', x: 3, y: 7 });
  send({ type: 'build.vault-door', x: 7, y: 3 });
  send({ type: 'build.door', x: 12, y: 5 });
  send({ type: 'item.place', itemType: 'teller-counter', x: 3, y: 3, facing: 'east' });
  send({ type: 'item.place', itemType: 'chair', x: 4, y: 3, facing: 'east' });
  send({ type: 'item.place', itemType: 'safe', x: 9, y: 3, facing: 'north' });
  send({ type: 'item.place', itemType: 'desk', x: 13, y: 3, facing: 'north' });
  send({ type: 'item.place', itemType: 'chair', x: 13, y: 2, facing: 'north' });
  send({ type: 'item.place', itemType: 'chair', x: 13, y: 4, facing: 'north' });
  // The cabinet must not sit at (14, 3): with the desk column at x=13 it walls
  // off the east side of the office and the room never validates, which left
  // the scenarios below exercising no banking at all.
  send({ type: 'item.place', itemType: 'filing-cabinet', x: 12, y: 2, facing: 'north' });
  send({ type: 'room.assign', x: 3, y: 3, roomType: 'banking-hall' });
  send({ type: 'room.assign', x: 9, y: 3, roomType: 'vault' });
  send({ type: 'room.assign', x: 13, y: 3, roomType: 'office' });
  send({ type: 'staff.hire', role: 'teller' });
  send({ type: 'staff.hire', role: 'loan-officer' });
  return world;
}

function ledgerBalanced(world: World): boolean {
  const total = Object.values(world.ledger.balances).reduce((sum, balance) => sum + balance, 0);
  return total === 0;
}

// Product-level reconciliation: for each deposit product the ledger liability
// must exactly mirror the negative sum of per-account balances. Aggregate
// double-entry cannot see a rotation between the two product liabilities -
// total debits still equal total credits - so this is checked per product,
// continuously, including through closures.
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

function chairSharingViolations(world: World): string[] {
  const occupied = new Map<string, string>();
  const violations: string[] = [];
  const people = [
    ...world.branches[0].staff.filter((person) => person.x >= 0),
    ...world.branches[0].customers.filter((person) => person.x >= 0),
  ];
  for (const person of people) {
    const chair = world.branches[0].items.find(
      (item) => item.type === 'chair' && item.x === person.x && item.y === person.y,
    );
    if (chair === undefined) continue;
    const key = chair.id;
    const existing = occupied.get(key);
    if (existing !== undefined) violations.push(`${key}: ${existing} and ${person.id}`);
    occupied.set(key, person.id);
  }
  return violations;
}

describe('M4b mixed random commands and ticks', () => {
  it('keeps saves valid, chairs single-occupancy and the ledger balanced', () => {
    const world = createLoanBankWorld();
    // Open the branch properly: without this the scenario exercises no banking
    // and the product-reconciliation invariant below would be vacuous.
    applyCommand(world, { type: 'service.set', service: 'current', enabled: true });
    applyCommand(world, { type: 'cash.order', amount: 500_000 });
    applyCommand(world, { type: 'branch.open' });
    // Run through the first night and most of day two so joiners actually arrive and open accounts
    // before the mixed loop starts: the product-reconciliation invariant is
    // only meaningful once per-account balances exist to reconcile.
    while (world.tick < 2900) step(world);
    expect(world.savingsAccounts.length).toBeGreaterThan(0);
    const random = createPrngState(99);
    const commands: Array<Command> = [
      { type: 'staff.hire', role: 'teller' },
      { type: 'staff.hire', role: 'loan-officer' },
      { type: 'savings.set-rate', rateBps: 300 },
      { type: 'cash.order', amount: 500_000 },
      { type: 'cash.order', amount: 0 },
    ];
    for (let index = 0; index < 240; index += 1) {
      let commandIssued = false;
      if (nextPrng(random) < 0.4) {
        const command = commands[Math.floor(nextPrng(random) * commands.length)];
        if (command !== undefined) {
          applyCommand(world, command);
          commandIssued = true;
        }
      }
      step(world);
      expect(ledgerBalanced(world)).toBe(true);
      expect(productReconciliationViolations(world)).toEqual([]);
      expect(chairSharingViolations(world)).toEqual([]);
      // Saves are validated after every command, otherwise every few ticks.
      if (commandIssued || index % 4 === 0) {
        const restored = deserialise(serialise(world));
        expect(hashWorld(restored)).toBe(hashWorld(world));
      }
    }
    // Repeated serialization of register worlds needs a longer budget under load.
  }, 30_000);

  it('save and reload at every tick of a busy scenario matches an uninterrupted run', () => {
    const world = createLoanBankWorld();
    step(world);
    const startTick = world.tick;
    const ticks = 180;
    const uninterrupted = createLoanBankWorld();
    step(uninterrupted);
    while (uninterrupted.tick < startTick + ticks) step(uninterrupted);

    for (let tick = 0; tick < ticks; tick += 1) {
      const saved = serialise(world);
      const restored = deserialise(saved);
      step(world);
      step(restored);
      // The reloaded copy must evolve identically on every tick.
      expect(hashWorld(restored)).toBe(hashWorld(world));
    }
    expect(hashWorld(world)).toBe(hashWorld(uninterrupted));
    // Per-tick save/reload over register worlds needs a longer budget under load.
  }, 30_000);

  it('leaves nobody stuck on the plot after closing', () => {
    const world = createLoanBankWorld();
    // Tick 1440 is 08:00 the next day, before the next shift: evening-empty
    // trips complete well within the evening, so the invariant holds here.
    while (world.tick < 1440) step(world);
    for (const person of world.branches[0].customers) {
      expect(person.x).toBe(-1);
    }
    for (const person of world.branches[0].staff) {
      expect(person.x).toBe(-1);
    }
  });

  it('keeps product reconciliation exact through closure-heavy play', () => {
    const world = createLoanBankWorld();
    // Rate at the floor: after the trust-recovery retune, a mid-rate bank's
    // trust climbs too fast for unhappiness-driven leavers to appear in both
    // products within twenty days. A rock-bottom rate keeps appeal-driven
    // leaver closures plentiful regardless of where trust sits, so the
    // scenario stays honestly closure-heavy.
    applyCommand(world, { type: 'savings.set-rate', rateBps: 0 });
    applyCommand(world, { type: 'service.set', service: 'current', enabled: true });
    applyCommand(world, { type: 'cash.order', amount: 500_000 });
    const opened = applyCommand(world, { type: 'branch.open' });
    expect(opened.some((event) => event.type === 'command.accepted')).toBe(true);
    const closedByProduct = { savings: 0, current: 0 };
    let sawClosureTick = false;
    // Twenty in-game days at floor-rate appeal is enough for opening, interest,
    // fees and - crucially - organic leaver closures of both products. The
    // count assertions below make the scenario honestly closure-heavy rather
    // than hoping.
    const endTick = world.tick + 20 * 1440;
    while (world.tick < endTick) {
      const before = new Map(
        world.savingsAccounts.map((account) => [account.id, account.product] as const),
      );
      step(world);
      for (const [id, product] of before) {
        if (!world.savingsAccounts.some((account) => account.id === id)) {
          closedByProduct[product] += 1;
          sawClosureTick = true;
        }
      }
      expect(productReconciliationViolations(world)).toEqual([]);
      expect(ledgerBalanced(world)).toBe(true);
    }
    // The scenario must genuinely exercise closure of both products, or the
    // invariant above proves nothing about the rotation's home ground.
    expect(sawClosureTick).toBe(true);
    expect(closedByProduct.savings).toBeGreaterThan(0);
    expect(closedByProduct.current).toBeGreaterThan(0);
  });

  it('replays a busy loan scenario to the same hash', () => {
    const config = { seed: 11 };
    const commandLog = [
      {
        tick: 0,
        command: { type: 'build.foundation', x: 1, y: 1, width: 5, height: 5 } as Command,
      },
      { tick: 0, command: { type: 'staff.hire', role: 'teller' } as Command },
    ];
    const first = replay(config, commandLog, 300);
    const second = replay(config, commandLog, 300);
    expect(first.hash).toBe(second.hash);
    expect((first.world.ledger.balances[ACCOUNT_IDS.reserves] ?? 0) >= 0).toBe(true);
  });
});
