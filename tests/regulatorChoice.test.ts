import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  applyCommand,
  createWorld,
  deserialise,
  getCashBalance,
  getNetWorthBalance,
  getYourMoneyBalance,
  hashWorld,
  postTransaction,
  SAVE_VERSION,
  serialise,
  step,
  toMoney,
  worldTimeAtTick,
  type SimEvent,
  type World,
} from '@reserve/sim';
import { GameController } from '../packages/game/src/gameController';
import { REGULATOR_CHOICES, DEFAULT_REGULATOR_ENABLED } from '../packages/game/src/region';
import { regulatorHudView } from '../packages/game/src/regulatorDisplay';

const TICKS_PER_DAY = 1440;

function isRegulatorEvent(event: SimEvent): boolean {
  return event.type.startsWith('regulator.');
}

function post(world: World, entries: Array<{ accountId: string; amount: number }>): void {
  const result = postTransaction(
    world.ledger,
    world.tick,
    'Regulator choice test adjustment',
    entries.map((entry) => ({ ...entry, amount: toMoney(entry.amount) })),
  );
  expect(result.ok).toBe(true);
}

function drivenIntoDebt(regulatorEnabled?: boolean): World {
  const world = createWorld(
    regulatorEnabled === undefined ? { seed: 77 } : { seed: 77, regulatorEnabled },
  );
  world.regulator.hasTakenDeposit = true;
  // Cash moves into equipment first: own money can then go negative while net
  // worth — own money plus what the bank owns — stays positive, so the
  // insolvency check never fires and these tests pin the regulator alone.
  const cash = getCashBalance(world);
  post(world, [
    { accountId: ACCOUNT_IDS.equipment, amount: cash },
    { accountId: ACCOUNT_IDS.reserves, amount: 0 - cash },
  ]);
  post(world, [
    { accountId: ACCOUNT_IDS.miscellaneousExpense, amount: 5_000_000 },
    { accountId: ACCOUNT_IDS.centralBankBorrowing, amount: toMoney(-5_000_000) },
  ]);
  expect(getYourMoneyBalance(world)).toBeLessThan(0);
  expect(getNetWorthBalance(world)).toBeGreaterThan(0);
  return world;
}

function withFlag(world: World, regulatorEnabled: boolean): World {
  const clone = deserialise(serialise(world));
  clone.regulatorEnabled = regulatorEnabled;
  return clone;
}

describe('regulator choice: world flag', () => {
  it('defaults to on and a world with no option matches an explicit true', () => {
    const plain = createWorld({ seed: 5 });
    const explicit = createWorld({ seed: 5, regulatorEnabled: true });
    expect(plain.regulatorEnabled).toBe(true);
    expect(hashWorld(plain)).toBe(hashWorld(explicit));
    for (let tick = 0; tick < 3 * TICKS_PER_DAY; tick += 1) {
      expect(step(plain)).toEqual(step(explicit));
    }
    expect(hashWorld(plain)).toBe(hashWorld(explicit));
  });

  it('is part of the world hash', () => {
    expect(hashWorld(createWorld({ seed: 5, regulatorEnabled: false }))).not.toBe(
      hashWorld(createWorld({ seed: 5 })),
    );
  });

  it('replays identically both ways up to the first regulator action', () => {
    const make = (enabled: boolean): World => {
      const world = createWorld({ seed: 301, startingCash: 200_000, regulatorEnabled: enabled });
      post(world, [
        { accountId: ACCOUNT_IDS.miscellaneousExpense, amount: 250_000 },
        { accountId: ACCOUNT_IDS.centralBankBorrowing, amount: -250_000 },
      ]);
      expect(getYourMoneyBalance(world)).toBeLessThan(0);
      world.regulator.hasTakenDeposit = true;
      return world;
    };
    const on = make(true);
    const off = make(false);
    // Step only the midnight ticks, as in tests/regulator.test.ts: day-internal
    // ticks are identical in both worlds by construction and cost minutes to run.
    const midnightStep = (world: World): SimEvent[] => {
      const minute = worldTimeAtTick(world.tick).minuteOfDay;
      const ticksToMidnight = minute === 0 ? TICKS_PER_DAY : TICKS_PER_DAY - minute;
      world.tick += ticksToMidnight - 1;
      return step(world);
    };
    let firstAction: SimEvent | null = null;
    for (let day = 0; day < 20 && firstAction === null; day += 1) {
      const onEvents = midnightStep(on);
      const offEvents = midnightStep(off);
      expect(offEvents.filter(isRegulatorEvent)).toEqual([]);
      firstAction = onEvents.find(isRegulatorEvent) ?? null;
      expect(offEvents).toEqual(onEvents.filter((event) => !isRegulatorEvent(event)));
      if (firstAction === null) {
        expect(hashWorld(withFlag(off, true))).toBe(hashWorld(on));
      }
    }
    expect(firstAction).not.toBeNull();
    expect(on.regulator.state).not.toBe('healthy');
    expect(off.regulator.state).toBe('healthy');
  });

  it('keeps a bank open for 60 days with no regulator events when off', () => {
    const world = drivenIntoDebt(false);
    const events: SimEvent[] = [];
    for (let tick = 0; tick < 60 * TICKS_PER_DAY; tick += 1) events.push(...step(world));
    expect(events.filter(isRegulatorEvent)).toEqual([]);
    expect(world.regulator.state).toBe('healthy');
    const accepted = applyCommand(world, { type: 'savings.set-rate', rateBps: 100 });
    expect(accepted.some((event) => event.type === 'command.accepted')).toBe(true);
  });

  it('still closes the same bank when on', () => {
    const world = drivenIntoDebt();
    const events: SimEvent[] = [];
    for (let tick = 0; tick < 60 * TICKS_PER_DAY; tick += 1) events.push(...step(world));
    expect(events.some((event) => event.type === 'regulator.closed')).toBe(true);
  });

  it('survives save and reload', () => {
    for (const enabled of [true, false]) {
      const world = createWorld({ seed: 9, regulatorEnabled: enabled });
      expect(deserialise(serialise(world)).regulatorEnabled).toBe(enabled);
    }
  });

  it('rejects a save with a missing or non-boolean flag', () => {
    const parsed = JSON.parse(serialise(createWorld({ seed: 9 }))) as {
      version: number;
      world: Record<string, unknown>;
    };
    expect(parsed.version).toBe(SAVE_VERSION);
    for (const value of [undefined, 1, 'false', null]) {
      const copy = { ...parsed, world: { ...parsed.world, regulatorEnabled: value } };
      expect(() => deserialise(JSON.stringify(copy))).toThrow();
    }
  });

  it('rejects a free-run save that claims a regulator state', () => {
    const parsed = JSON.parse(serialise(createWorld({ seed: 9, regulatorEnabled: false }))) as {
      world: { regulator: { state: string } };
    };
    parsed.world.regulator.state = 'closed';
    expect(() => deserialise(JSON.stringify(parsed))).toThrow();
  });

  it('turns away the previous save version', () => {
    const parsed = JSON.parse(serialise(createWorld({ seed: 9 }))) as { version: number };
    parsed.version = SAVE_VERSION - 1;
    expect(() => deserialise(JSON.stringify(parsed))).toThrow();
  });

  it('cannot be changed by any command', () => {
    for (const enabled of [true, false]) {
      const world = createWorld({ seed: 3, regulatorEnabled: enabled });
      const attempts: unknown[] = [
        { type: 'regulator.set-enabled', enabled: !enabled },
        { type: 'debug.spend', amount: 1, regulatorEnabled: !enabled },
        { type: 'savings.set-rate', rateBps: 100, regulatorEnabled: !enabled },
      ];
      for (const command of attempts) applyCommand(world, command);
      expect(world.regulatorEnabled).toBe(enabled);
    }
  });
});

describe('regulator choice: game layer', () => {
  it('offers Regulated first and selected by default, then Free run', () => {
    expect(REGULATOR_CHOICES.map((choice) => [choice.label, choice.enabled])).toEqual([
      ['Regulated', true],
      ['Free run', false],
    ]);
    expect(DEFAULT_REGULATOR_ENABLED).toBe(true);
  });

  it('starts a controller with the chosen value', () => {
    expect(new GameController(11, 'edge-of-town').getSnapshot().regulatorEnabled).toBe(true);
    const free = new GameController(11, 'edge-of-town', false);
    expect(free.getSnapshot().regulatorEnabled).toBe(false);
    expect(free.getWorld().regulatorEnabled).toBe(false);
  });

  it('hides regulator guidance and shows plain cushion text when off', () => {
    const status = new GameController(11, 'edge-of-town').getSnapshot().regulator;
    const on = regulatorHudView(true, {
      ...status,
      state: 'thin',
      belowMinimumNow: true,
      hasTakenDeposit: true,
    });
    expect(on.failingNowLine).not.toBeNull();
    expect(on.modeLabel).toBeNull();
    const off = regulatorHudView(false, {
      ...status,
      state: 'thin',
      belowMinimumNow: true,
      hasTakenDeposit: true,
    });
    expect(off.failingNowLine).toBeNull();
    expect(off.guidanceLine).toBeNull();
    expect(off.modeLabel).toBe('Free run');
    expect(off.cushionText).not.toMatch(/\b(thin|notice|regulator)\b/i);
  });
});
