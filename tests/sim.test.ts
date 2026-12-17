import { describe, expect, it } from 'vitest';
import { testPerson } from './helpers/people.js';

import {
  ACCOUNT_IDS,
  applyCommand,
  createInitialLedger,
  createPrngState,
  createWorld,
  deserialise,
  getCashBalance,
  vaultCashAccountId,
  hashWorld,
  LEDGER_TRANSACTION_HISTORY_LIMIT,
  nextPrng,
  postTransaction,
  replay,
  SAVE_VERSION,
  serialise,
  step,
  toMoney,
  worldTimeAtTick,
  type Command,
  type CommandLogEntry,
  type World,
} from '@reserve/sim';

function spend(amount: number): Command {
  return { type: 'debug.spend', amount };
}

function reorderKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => reorderKeys(item));
  }

  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.keys(value)
        .reverse()
        .map((key) => [key, reorderKeys((value as Record<string, unknown>)[key])]),
    );
  }

  return value;
}

function ledgerTotal(world: World): number {
  return Object.values(world.ledger.balances).reduce((total, balance) => total + balance, 0);
}

function expectJsonSafe(value: unknown, path = 'world'): void {
  if (value === undefined) {
    throw new Error(`${path} contains undefined`);
  }

  if (typeof value === 'number' && !Number.isFinite(value)) {
    throw new Error(`${path} contains a non-finite number`);
  }

  if (typeof value === 'object' && value !== null) {
    expect(value).not.toBeInstanceOf(Map);
    expect(value).not.toBeInstanceOf(Set);

    if (!Array.isArray(value)) {
      const prototype = Object.getPrototypeOf(value) as object | null;
      expect(prototype === Object.prototype || prototype === null).toBe(true);
    }

    for (const [key, child] of Object.entries(value)) {
      expectJsonSafe(child, `${path}.${key}`);
    }
  }
}

describe('prng', () => {
  it('mixes small sequential seeds into uniformly distributed first values', () => {
    let valuesBelowThreshold = 0;
    let sum = 0;

    for (let seed = 1; seed <= 1_000; seed += 1) {
      const state = createPrngState(seed);
      const firstValue = nextPrng(state);

      sum += firstValue;
      if (firstValue < 0.07) {
        valuesBelowThreshold += 1;
      }
    }

    expect(valuesBelowThreshold / 1_000).toBeGreaterThanOrEqual(0.04);
    expect(valuesBelowThreshold / 1_000).toBeLessThanOrEqual(0.1);
    expect(sum / 1_000).toBeGreaterThanOrEqual(0.45);
    expect(sum / 1_000).toBeLessThanOrEqual(0.55);
  });
});

describe('time', () => {
  it('starts on Day 1 at 08:00 and rolls over at midnight', () => {
    expect(worldTimeAtTick(0)).toMatchObject({ day: 1, hour: 8, minute: 0 });
    expect(worldTimeAtTick(60)).toMatchObject({ day: 1, hour: 9, minute: 0 });
    expect(worldTimeAtTick(16 * 60)).toMatchObject({ day: 2, hour: 0, minute: 0 });
  });
});

describe('ledger', () => {
  it('posts opening capital through the ledger', () => {
    const world = createWorld({ seed: 42 });

    expect(getCashBalance(world)).toBe(15_000_000);
    expect(world.ledger.transactions).toHaveLength(1);
    expect(world.ledger.transactions[0]).toMatchObject({
      tick: 0,
      description: 'Opening capital',
    });
    expect(ledgerTotal(world)).toBe(0);
  });

  it('rejects an unbalanced transaction without mutating the ledger', () => {
    const ledger = createInitialLedger();
    const result = postTransaction(ledger, 0, 'Unbalanced', [
      { accountId: ACCOUNT_IDS.reserves, amount: toMoney(100) },
      { accountId: ACCOUNT_IDS.shareCapital, amount: toMoney(-99) },
    ]);

    expect(result).toMatchObject({ ok: false, reason: 'transaction entries do not sum to zero' });
    expect(ledger.balances[ACCOUNT_IDS.reserves]).toBe(0);
    expect(ledger.transactions).toHaveLength(0);
  });

  it('rejects a transaction that would make cash negative', () => {
    const ledger = createInitialLedger();
    ledger.accounts['cash-branch-1'] = { type: 'asset' };
    ledger.balances['cash-branch-1'] = toMoney(0);
    const result = postTransaction(ledger, 0, 'Overdraw', [
      { accountId: ACCOUNT_IDS.miscellaneousExpense, amount: toMoney(1) },
      { accountId: 'cash-branch-1', amount: toMoney(-1) },
    ]);

    expect(result).toMatchObject({ ok: false, reason: 'transaction would make cash negative' });
    expect(ledger.balances['cash-branch-1']).toBe(0);
    expect(ledger.transactions).toHaveLength(0);
  });

  it('caps stored transaction history without changing balances', () => {
    const world = createWorld({ seed: 42, startingCash: 2_000 });

    for (let index = 0; index < LEDGER_TRANSACTION_HISTORY_LIMIT + 1; index += 1) {
      applyCommand(world, spend(1));
    }

    expect(world.ledger.transactions).toHaveLength(LEDGER_TRANSACTION_HISTORY_LIMIT);
    expect(getCashBalance(world)).toBe(999);
    expect(ledgerTotal(world)).toBe(0);
  });
});

describe('commands', () => {
  it('accepts debug.spend and moves cash to miscellaneous expense', () => {
    const world = createWorld({ seed: 42 });
    const events = applyCommand(world, spend(125));

    expect(getCashBalance(world)).toBe(14_999_875);
    expect(world.ledger.balances[ACCOUNT_IDS.miscellaneousExpense]).toBe(125);
    expect(events.map((event) => event.type)).toEqual([
      'ledger.transaction-posted',
      'command.accepted',
    ]);
    expect(ledgerTotal(world)).toBe(0);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])(
    'rejects invalid or unsafe spend amount %s without mutation',
    (amount) => {
      const world = createWorld({ seed: 42 });
      const before = hashWorld(world);
      const events = applyCommand(world, spend(amount));

      expect(events).toHaveLength(1);
      expect(events[0]?.type).toBe('command.rejected');
      expect(hashWorld(world)).toBe(before);
    },
  );

  it('rejects overspending without mutation', () => {
    const world = createWorld({ seed: 42, startingCash: 100 });
    const before = hashWorld(world);
    const events = applyCommand(world, spend(101));

    expect(events[0]).toMatchObject({
      type: 'command.rejected',
      reason: 'insufficient cash: cost is £1.01 but only £1.00 is available',
    });
    expect(hashWorld(world)).toBe(before);
  });

  it('rejects an unknown command without mutation', () => {
    const world = createWorld({ seed: 42 });
    const before = hashWorld(world);
    const unknownCommand = { type: 'build.bank' } as unknown as Command;
    const events = applyCommand(world, unknownCommand);

    expect(events[0]).toMatchObject({
      type: 'command.rejected',
      reason: 'unknown command: build.bank',
    });
    expect(hashWorld(world)).toBe(before);
  });
});

describe('world data shape', () => {
  it('contains only plain JSON-safe data', () => {
    const world = createWorld({ seed: 42 });
    applyCommand(world, spend(1_234));
    step(world);

    expectJsonSafe(world);
    expect(() => serialise(world)).not.toThrow();
  });
});

describe('determinism and replay', () => {
  it('same seed and commands give the same hash over 10,000 ticks', () => {
    const commandLog: CommandLogEntry[] = [
      { tick: 0, command: spend(1_000) },
      { tick: 123, command: spend(2_000) },
      { tick: 5_000, command: spend(3_000) },
      { tick: 9_999, command: spend(4_000) },
      { tick: 10_000, command: spend(5_000) },
    ];

    const first = replay({ seed: 42 }, commandLog, 10_000);
    const second = replay({ seed: 42 }, commandLog, 10_000);

    expect(second.hash).toBe(first.hash);
    expect(second.world.tick).toBe(10_000);
  });

  it('different seeds produce different hashes', () => {
    const first = replay({ seed: 42 }, [], 1_000);
    const second = replay({ seed: 43 }, [], 1_000);

    expect(second.hash).not.toBe(first.hash);
  });

  it('hash is stable regardless of object key order', () => {
    const world = createWorld({ seed: 42 });
    applyCommand(world, spend(1_234));
    step(world);

    const reordered = reorderKeys(world) as World;
    expect(hashWorld(reordered)).toBe(hashWorld(world));
  });

  it('preserves the order of multiple paused commands at one tick', () => {
    const nineMillion = { tick: 20, command: spend(9_000_000) };
    const sevenMillion = { tick: 20, command: spend(7_000_000) };

    const manual = createWorld({ seed: 42 });
    while (manual.tick < 20) {
      step(manual);
    }
    applyCommand(manual, nineMillion.command);
    applyCommand(manual, sevenMillion.command);
    while (manual.tick < 50) {
      step(manual);
    }

    const replayed = replay({ seed: 42 }, [nineMillion, sevenMillion], 50);
    const reversed = replay({ seed: 42 }, [sevenMillion, nineMillion], 50);

    expect(replayed.hash).toBe(hashWorld(manual));
    expect(getCashBalance(replayed.world)).toBe(6_000_000);
    expect(getCashBalance(reversed.world)).toBe(8_000_000);
    expect(reversed.hash).not.toBe(replayed.hash);
  });

  it('applies commands recorded at the final replay tick', () => {
    const result = replay({ seed: 42 }, [{ tick: 10, command: spend(1_000) }], 10);

    expect(result.world.tick).toBe(10);
    expect(getCashBalance(result.world)).toBe(14_999_000);
  });
});

describe('save format', () => {
  function mutateSave(mutator: (world: World) => void): string {
    const parsed = JSON.parse(serialise(createWorld({ seed: 42 }))) as {
      version: number;
      world: World;
    };
    mutator(parsed.world);
    return JSON.stringify(parsed);
  }

  function runPositions(
    world: World,
    commandLog: readonly CommandLogEntry[],
    toTick: number,
  ): void {
    let commandIndex = 0;
    const startTick = world.tick;

    for (let position = startTick; position <= toTick; position += 1) {
      while (commandLog[commandIndex]?.tick === world.tick) {
        const entry = commandLog[commandIndex];
        if (entry !== undefined) {
          applyCommand(world, entry.command);
        }
        commandIndex += 1;
      }

      if (position < toTick) {
        step(world);
      }
    }
  }

  it('save and load mid-run matches an uninterrupted run', () => {
    const commandLog: CommandLogEntry[] = [
      { tick: 10, command: spend(10_000) },
      { tick: 500, command: spend(20_000) },
      { tick: 750, command: spend(30_000) },
      { tick: 1_000, command: spend(40_000) },
    ];

    const uninterrupted = replay({ seed: 42 }, commandLog, 1_000).world;

    const interrupted = createWorld({ seed: 42 });
    runPositions(
      interrupted,
      commandLog.filter((entry) => entry.tick <= 500),
      500,
    );

    const restored = deserialise(serialise(interrupted));
    runPositions(
      restored,
      commandLog.filter((entry) => entry.tick > 500),
      1_000,
    );

    expect(hashWorld(restored)).toBe(hashWorld(uninterrupted));
    expect(serialise(restored)).toBe(serialise(uninterrupted));
  });

  it('uses a versioned envelope and rejects unsupported versions', () => {
    const world = createWorld({ seed: 42 });
    const save = serialise(world);
    const parsed = JSON.parse(save) as { version: number };

    expect(parsed.version).toBe(SAVE_VERSION);
    expect(() => deserialise(save.replace(`"version":${SAVE_VERSION}`, '"version":999'))).toThrow(
      'unsupported save version',
    );
  });

  it('rejects account balances that do not sum to zero', () => {
    const save = mutateSave((world) => {
      const cashBalance = world.ledger.balances[vaultCashAccountId(world.branches[0])];
      if (cashBalance === undefined) {
        throw new Error('test save is missing its cash balance');
      }
      world.ledger.balances[vaultCashAccountId(world.branches[0])] = toMoney(cashBalance + 1);
    });

    expect(() => deserialise(save)).toThrow('ledger account balances do not sum to zero');
  });

  it('rejects a transaction id that does not have the form tx-N', () => {
    const save = mutateSave((world) => {
      const transaction = world.ledger.transactions[0];
      if (transaction === undefined) {
        throw new Error('test save is missing its opening transaction');
      }
      transaction.id = 'opening-transaction';
    });

    expect(() => deserialise(save)).toThrow('transaction id must have the form tx-N');
  });

  it('rejects a next transaction number that is not greater than every stored number', () => {
    const save = mutateSave((world) => {
      world.ledger.nextTransactionNumber = 1;
    });

    expect(() => deserialise(save)).toThrow(
      'next transaction number must be greater than every stored transaction number',
    );
  });

  it('rejects missing or invalid savings fields', () => {
    const missingAccounts = mutateSave((world) => {
      delete (world as Partial<World>).savingsAccounts;
    });
    expect(() => deserialise(missingAccounts)).toThrow('world state is invalid');

    const negativeRate = mutateSave((world) => {
      world.savingsRateBps = -25;
    });
    expect(() => deserialise(negativeRate)).toThrow('world state is invalid');

    const badAccount = mutateSave((world) => {
      const owner = world.town.residents[0];
      if (owner === undefined) throw new Error('register empty');
      owner.bank = 'you';
      world.savingsAccounts.push({
        id: 'not-an-account',
        product: 'savings',
        openedDay: 1,
        residentId: owner.id,
        person: owner.person,
        mood: 70,
        balance: toMoney(-1),
        interestRemainder: 0,
        cashPaidTodayPence: 0,
        lastPartMoveDay: null,
        leaving: false,
      });
    });
    expect(() => deserialise(badAccount)).toThrow('world state is invalid');
  });

  it('rejects savings balances that do not match the deposits ledger', () => {
    const save = mutateSave((world) => {
      const owner = world.town.residents[0];
      if (owner === undefined) throw new Error('register empty');
      owner.bank = 'you';
      world.savingsAccounts.push({
        id: 'account-1',
        product: 'savings',
        openedDay: 1,
        residentId: owner.id,
        person: owner.person,
        mood: 70,
        balance: toMoney(1_000),
        interestRemainder: 0,
        cashPaidTodayPence: 0,
        lastPartMoveDay: null,
        leaving: false,
      });
      world.nextSavingsAccountNumber = 2;
    });
    expect(() => deserialise(save)).toThrow('world state is invalid');
  });

  function savedCustomer(accountId: string | null): World['branches'][number]['customers'][number] {
    return {
      id: 'customer-1',
      residentId: null,
      x: 0,
      y: 0,
      status: 'walking-in',
      counterId: null,
      arrivedTick: 0,
      queueOrdinal: null,
      waitedTicks: 0,
      patienceRemainingTicks: 20,
      serviceStartedTick: null,
      serviceDurationTicks: null,
      served: false,
      joinerLossCounted: false,
      visitType: 'savings-withdrawal',
      borrowerId: null,
      product: 'savings',
      accountId,
      person: testPerson(),
      transactionType: 'withdraw',
      transactionAmount: toMoney(2_000),
      path: [],
      pathTargetX: null,
      pathTargetY: null,
      pathLayoutRevision: -1,
      routeFailedLayoutRevision: -1,
      routeFailedTargetX: null,
      routeFailedTargetY: null,
      leavingSinceTick: null,
      unstaffedSinceTick: null,
      queueRouteFailedSinceTick: null,
      arrivalEnd: 'south',
      departureEnd: null,
    };
  }

  function saveWithCustomer(
    customerOverrides: Partial<World['branches'][number]['customers'][number]> = {},
    mutateCustomer?: (customer: World['branches'][number]['customers'][number]) => void,
  ): string {
    return mutateSave((world) => {
      const owner = world.town.residents[0];
      if (owner === undefined) throw new Error('register empty');
      owner.bank = 'you';
      world.savingsAccounts.push({
        id: 'account-1',
        product: 'savings',
        openedDay: 1,
        residentId: owner.id,
        person: owner.person,
        mood: 70,
        balance: toMoney(1_000),
        interestRemainder: 0,
        cashPaidTodayPence: 0,
        lastPartMoveDay: null,
        leaving: false,
      });
      // A current account for the same holder too: the cash-draw and
      // cash-payin shapes are current-account visits, and validation checks
      // the customer's account against the product the visit claims.
      world.savingsAccounts.push({
        id: 'account-2',
        product: 'current',
        openedDay: 1,
        residentId: owner.id,
        person: owner.person,
        mood: 70,
        balance: toMoney(1_000),
        interestRemainder: 0,
        cashPaidTodayPence: 0,
        lastPartMoveDay: null,
        leaving: false,
      });
      world.nextSavingsAccountNumber = 3;
      world.ledger.balances[ACCOUNT_IDS.deposits] = toMoney(-1_000);
      world.ledger.balances[ACCOUNT_IDS.currentDeposits] = toMoney(-1_000);
      world.ledger.balances[ACCOUNT_IDS.reserves] = toMoney(
        (world.ledger.balances[ACCOUNT_IDS.reserves] ?? 0) + 2_000,
      );
      world.nextCustomerNumber = 2;
      const visiting = { ...savedCustomer('account-1'), ...customerOverrides };
      mutateCustomer?.(visiting);
      world.branches[0].customers.push(visiting);
    });
  }

  it('accepts the valid unserved visit shapes', () => {
    expect(() =>
      deserialise(
        saveWithCustomer({
          visitType: 'joiner',
          product: 'savings',
          accountId: null,
          borrowerId: null,
          transactionType: 'open',
        }),
      ),
    ).not.toThrow();

    // The reasoned money visits, each with the transaction its reason implies.
    expect(() => deserialise(saveWithCustomer({}))).not.toThrow(); // savings withdrawal
    expect(() =>
      deserialise(
        saveWithCustomer({
          visitType: 'cash-draw',
          product: 'current',
          accountId: 'account-2',
          transactionType: 'withdraw',
        }),
      ),
    ).not.toThrow();
    expect(() =>
      deserialise(
        saveWithCustomer({
          visitType: 'cash-payin',
          product: 'current',
          accountId: 'account-2',
          transactionType: 'deposit',
        }),
      ),
    ).not.toThrow();

    expect(() =>
      deserialise(
        saveWithCustomer({
          visitType: 'leaver',
          product: 'savings',
          transactionType: 'close',
        }),
      ),
    ).not.toThrow();
  });

  it('rejects contradictory visit shapes', () => {
    // A cash draw out of a savings account, a pay-in that withdraws, and a
    // savings withdrawal out of a current account are not real visits.
    expect(() =>
      deserialise(
        saveWithCustomer({
          visitType: 'cash-draw',
          product: 'savings',
          transactionType: 'withdraw',
        }),
      ),
    ).toThrow('Invalid save');
    expect(() =>
      deserialise(
        saveWithCustomer({
          visitType: 'cash-payin',
          product: 'current',
          transactionType: 'withdraw',
        }),
      ),
    ).toThrow('Invalid save');
    expect(() =>
      deserialise(
        saveWithCustomer({
          visitType: 'savings-withdrawal',
          product: 'current',
          transactionType: 'withdraw',
        }),
      ),
    ).toThrow('Invalid save');
  });

  it.each(['visitType', 'transactionType', 'transactionAmount'] as const)(
    'rejects a missing customer %s',
    (field) => {
      const save = saveWithCustomer({}, (visiting) => {
        delete (visiting as Partial<World['branches'][number]['customers'][number]>)[field];
      });
      expect(() => deserialise(save)).toThrow('Invalid save');
    },
  );

  it('rejects unknown customer visit and transaction types', () => {
    const badVisit = saveWithCustomer({}, (visiting) => {
      visiting.visitType = 'member' as World['branches'][number]['customers'][number]['visitType'];
    });
    expect(() => deserialise(badVisit)).toThrow('Invalid save');

    const badTransaction = saveWithCustomer({}, (visiting) => {
      visiting.transactionType =
        'transfer' as World['branches'][number]['customers'][number]['transactionType'];
    });
    expect(() => deserialise(badTransaction)).toThrow('Invalid save');
  });

  it('rejects a negative customer transaction amount', () => {
    const save = saveWithCustomer({ transactionAmount: toMoney(-1) });
    expect(() => deserialise(save)).toThrow('Invalid save');
  });

  it.each(['paidIn', 'withdrawn', 'interestPaid', 'interestEarned'] as const)(
    'rejects a missing or negative daily money figure: %s',
    (field) => {
      const missing = mutateSave((world) => {
        delete (world.customerFiguresToday as Partial<World['customerFiguresToday']>)[field];
      });
      expect(() => deserialise(missing)).toThrow('Invalid save');

      const negative = mutateSave((world) => {
        world.customerFiguresYesterday[field] = toMoney(-1);
      });
      expect(() => deserialise(negative)).toThrow('Invalid save');
    },
  );

  it.each([
    ['paying in', { transactionType: 'deposit' }],
    ['withdrawing', { transactionType: 'withdraw' }],
    ['closing', { transactionType: 'close' }],
    ['an account', { accountId: 'account-1' }],
  ] as Array<[string, Partial<World['branches'][number]['customers'][number]>]>)(
    'rejects an unserved applicant %s',
    (_label, overrides) => {
      const save = saveWithCustomer({
        visitType: 'joiner',
        product: 'savings',
        accountId: null,
        borrowerId: null,
        transactionType: 'open',
        ...overrides,
      });
      expect(() => deserialise(save)).toThrow('Invalid save');
    },
  );

  it.each([
    ['opening an account', { transactionType: 'open' }],
    ['without an account', { accountId: null }],
  ] as Array<[string, Partial<World['branches'][number]['customers'][number]>]>)(
    'rejects an unserved holder %s',
    (_label, overrides) => {
      const save = saveWithCustomer(overrides);
      expect(() => deserialise(save)).toThrow('Invalid save');
    },
  );

  it('rejects missing and duplicate customer account references', () => {
    const missing = mutateSave((world) => {
      world.nextCustomerNumber = 3;
      world.branches[0].customers.push(savedCustomer('account-1'));
    });
    expect(() => deserialise(missing)).toThrow('world state is invalid');

    const duplicate = mutateSave((world) => {
      const owner = world.town.residents[0];
      if (owner === undefined) throw new Error('register empty');
      owner.bank = 'you';
      world.savingsAccounts.push({
        id: 'account-1',
        product: 'savings',
        openedDay: 1,
        residentId: owner.id,
        person: owner.person,
        mood: 70,
        balance: toMoney(1_000),
        interestRemainder: 0,
        cashPaidTodayPence: 0,
        lastPartMoveDay: null,
        leaving: false,
      });
      world.nextSavingsAccountNumber = 2;
      world.ledger.balances[ACCOUNT_IDS.deposits] = toMoney(-1_000);
      world.ledger.balances[ACCOUNT_IDS.reserves] = toMoney(
        (world.ledger.balances[ACCOUNT_IDS.reserves] ?? 0) + 1_000,
      );
      world.nextCustomerNumber = 3;
      world.branches[0].customers.push(savedCustomer('account-1'), {
        ...savedCustomer('account-1'),
        id: 'customer-2',
      });
    });
    expect(() => deserialise(duplicate)).toThrow('world state is invalid');
  });

  it('rejects a missing vault cash account', () => {
    const save = mutateSave((world) => {
      delete world.ledger.accounts['cash-branch-1'];
      delete world.ledger.balances['cash-branch-1'];
    });
    expect(() => deserialise(save)).toThrow(
      'vault cash account for branch-1 must exist as a non-negative asset',
    );
  });

  it('rejects an extra vault cash account', () => {
    const save = mutateSave((world) => {
      world.ledger.accounts['cash-branch-9'] = { type: 'asset' };
      world.ledger.balances['cash-branch-9'] = toMoney(0);
    });
    expect(() => deserialise(save)).toThrow('unexpected vault cash account: cash-branch-9');
  });

  it('rejects a wrongly typed vault cash account', () => {
    const save = mutateSave((world) => {
      world.ledger.accounts['cash-branch-1'] = { type: 'liability' };
    });
    expect(() => deserialise(save)).toThrow('vault cash account for branch-1');
  });

  it('rejects vault cash above capacity', () => {
    const save = mutateSave((world) => {
      world.ledger.balances[vaultCashAccountId(world.branches[0])] = toMoney(1_000);
      world.ledger.balances[ACCOUNT_IDS.shareCapital] = toMoney(
        (world.ledger.balances[ACCOUNT_IDS.shareCapital] ?? 0) - 1_000,
      );
    });
    expect(() => deserialise(save)).toThrow(
      "vault cash for branch-1 exceeds that branch's capacity",
    );
  });
});

describe('ledger invariants over deterministic random command sequences', () => {
  it('always balances and never allows negative cash', () => {
    for (let sequence = 1; sequence <= 10; sequence += 1) {
      const world = createWorld({ seed: sequence, width: 4, height: 3 });
      const random = createPrngState(sequence);

      for (let index = 0; index < 150; index += 1) {
        const before = hashWorld(world);
        const choice = nextPrng(random);
        const magnitude = Math.floor(nextPrng(random) * 500_000) + 1;
        const amount =
          choice < 0.1 ? -magnitude : choice < 0.2 ? 0 : choice < 0.3 ? 20_000_000 : magnitude;
        const events = applyCommand(world, spend(amount));
        const rejected = events.some((event) => event.type === 'command.rejected');

        if (rejected) {
          expect(hashWorld(world)).toBe(before);
        }

        expect(getCashBalance(world)).toBeGreaterThanOrEqual(0);
        expect(ledgerTotal(world)).toBe(0);

        for (const transaction of world.ledger.transactions) {
          const sum = transaction.entries.reduce((total, entry) => total + entry.amount, 0);
          expect(sum).toBe(0);
        }

        if (index % 3 === 0) {
          step(world);
        }
      }
    }
    // 1,500 world hashes over a 2,000-resident register world: hashing is the
    // sweep's cost and scales with the serialized world, so the register makes
    // each hash inherently heavier — full-suite parallel load inflates it
    // several times beyond the solo cost.
  }, 120_000);
});
