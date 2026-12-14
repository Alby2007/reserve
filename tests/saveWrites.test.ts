import { describe, expect, it } from 'vitest';

import { ACCOUNT_IDS, toMoney, type World } from '@reserve/sim';

import { GameController } from '../packages/game/src/gameController';
import { attemptManualSave, createAutosaveWriter } from '../packages/game/src/saveWrites';
import type { ReserveSaveFile } from '../packages/game/src/saveFormat';
import { allocateResidentOwner } from './helpers/residents.js';

function mutableWorld(controller: GameController): World {
  return (controller as unknown as { world: World }).world;
}

/**
 * Keeps the save validation honest for a synthetic account: the deposits
 * liability must mirror the per-account balances exactly, and the ledger as a
 * whole must still sum to zero — so the balancing asset entry goes to
 * reserves. Without this the fixture is invalid for the wrong reason.
 */
function mirrorAccountInLedger(world: World, balancePence: number): void {
  const deposits = world.ledger.balances[ACCOUNT_IDS.deposits] ?? 0;
  world.ledger.balances[ACCOUNT_IDS.deposits] = toMoney(deposits - balancePence);
  const reserves = world.ledger.balances[ACCOUNT_IDS.reserves] ?? 0;
  world.ledger.balances[ACCOUNT_IDS.reserves] = toMoney(reserves + balancePence);
}

/** An account fixture whose only deliberate invalidity may be its balance. */
function addFixtureAccount(world: World, balancePence: number): void {
  const owner = allocateResidentOwner(world);
  world.savingsAccounts.push({
    id: 'account-1',
    product: 'savings',
    openedDay: 1,
    residentId: owner.id,
    person: { ...owner.person },
    mood: 70,
    balance: toMoney(balancePence),
    interestRemainder: 0,
    cashPaidTodayPence: 0,
    leaving: false,
    lastPartMoveDay: null,
  });
  world.nextSavingsAccountNumber = 2;
  mirrorAccountInLedger(world, balancePence);
}

/** A controller whose world deliberately fails the save validation. */
function controllerWithNegativeBalance(): GameController {
  const controller = new GameController(11, 'edge-of-town');
  addFixtureAccount(mutableWorld(controller), -5736);
  return controller;
}

function fakeFile(): ReserveSaveFile {
  return { reserveSave: 1 } as unknown as ReserveSaveFile;
}

describe('attemptManualSave', () => {
  it('reports a failure while building the file and resolves false rather than throwing', async () => {
    const controller = controllerWithNegativeBalance();
    // Control: the same account with a positive balance saves fine, so the
    // failure below is caused by the negative balance and nothing else.
    const control = new GameController(11, 'edge-of-town');
    addFixtureAccount(mutableWorld(control), 5736);
    expect(() => control.createSaveFile('x', 'manual')).not.toThrow();
    // The world really is invalid: building the save through the production
    // path throws before any write is attempted.
    expect(() => controller.createSaveFile('x', 'manual')).toThrow();
    const failures: string[] = [];
    let postSaveCalled = false;
    const result = await attemptManualSave(
      () => controller.createSaveFile('x', 'manual'),
      () => Promise.resolve(),
      () => {
        postSaveCalled = true;
        return Promise.resolve();
      },
      () => undefined,
      (message) => failures.push(message),
    );
    expect(result).toBe(false);
    expect(failures.length).toBe(1);
    expect(failures[0]?.length).toBeGreaterThan(0);
    // The write was never reached, so nothing half-saved.
    expect(postSaveCalled).toBe(false);
  });

  it('builds the file before the first await, so the saved world is the click moment', async () => {
    const order: string[] = [];
    const result = await attemptManualSave(
      () => {
        order.push('build');
        return fakeFile();
      },
      () => {
        order.push('wait');
        return Promise.resolve();
      },
      () => {
        order.push('write');
        return Promise.resolve();
      },
      () => undefined,
      () => undefined,
    );
    expect(result).toBe(true);
    expect(order).toEqual(['build', 'wait', 'write']);
  });

  it('reports a write failure the same way and resolves false', async () => {
    const failures: string[] = [];
    const result = await attemptManualSave(
      () => fakeFile(),
      () => Promise.resolve(),
      () => Promise.reject(new Error('disk full')),
      () => undefined,
      (message) => failures.push(message),
    );
    expect(result).toBe(false);
    expect(failures).toEqual(['disk full']);
  });

  it('reports success through onSaved and resolves true', async () => {
    let saved = false;
    const failures: string[] = [];
    const result = await attemptManualSave(
      () => fakeFile(),
      () => Promise.resolve(),
      () => Promise.resolve(),
      () => {
        saved = true;
      },
      (message) => failures.push(message),
    );
    expect(result).toBe(true);
    expect(saved).toBe(true);
    expect(failures).toEqual([]);
  });
});

describe('createAutosaveWriter', () => {
  it('shows an autosave failure once, suppresses identical repeats, and still rejects', async () => {
    const messages: string[] = [];
    const write = createAutosaveWriter(
      () => fakeFile(),
      () => Promise.reject(new Error('negative balance')),
      (text) => messages.push(text),
    );
    await expect(write()).rejects.toThrow('negative balance');
    await expect(write()).rejects.toThrow('negative balance');
    await expect(write()).rejects.toThrow('negative balance');
    const failureMessages = messages.filter((text) => text.startsWith('Autosave failed'));
    expect(failureMessages).toEqual(['Autosave failed: negative balance']);
  });

  it('re-arms after a success and reports a changed failure', async () => {
    const messages: string[] = [];
    let failure: string | null = 'first';
    const write = createAutosaveWriter(
      () => fakeFile(),
      () => {
        if (failure !== null) return Promise.reject(new Error(failure));
        return Promise.resolve();
      },
      (text) => messages.push(text),
    );
    await expect(write()).rejects.toThrow();
    await expect(write()).rejects.toThrow();
    failure = null;
    await write();
    failure = 'second';
    await expect(write()).rejects.toThrow();
    expect(messages).toEqual(['Autosave failed: first', 'Autosaved', 'Autosave failed: second']);
  });
});
