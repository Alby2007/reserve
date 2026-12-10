import { describe, expect, it } from 'vitest';

import {
  deserialise,
  hashWorld,
  replay,
  SAVE_VERSION,
  step,
  type Command,
  type World,
} from '@reserve/sim';

import { GameController } from '../packages/game/src/gameController';
import type { ReserveSaveFile } from '../packages/game/src/saveFormat';
import { buildPaceBank, paceBankCommands } from '../scripts/paceBank.ts';

function mutableWorld(controller: GameController): World {
  return (controller as unknown as { world: World }).world;
}

function runTo(world: World, tick: number): void {
  while (world.tick < tick) step(world);
}

function lendingSetupCommands(): Command[] {
  return [
    ...paceBankCommands(false, { tellerCount: 2, completeLoanDesk: true }),
    { type: 'staff.hire', role: 'loan-officer', branchId: 'branch-1' },
    { type: 'service.set', service: 'personal-loans', enabled: true },
    { type: 'loans.set-rate', rateBps: 100 },
    { type: 'loans.set-strictness', strictness: 'loose' },
  ];
}

function workingLendingController(seed: number, directPaceBuild = false): GameController {
  const controller = new GameController(seed, 'edge-of-town');
  if (directPaceBuild) {
    buildPaceBank(mutableWorld(controller), false, { tellerCount: 2, completeLoanDesk: true });
    for (const command of lendingSetupCommands().slice(
      paceBankCommands(false, { tellerCount: 2, completeLoanDesk: true }).length,
    )) {
      controller.sendCommand(command);
    }
  } else {
    for (const command of lendingSetupCommands()) controller.sendCommand(command);
  }
  return controller;
}

function cloneSave(file: ReserveSaveFile): ReserveSaveFile {
  return JSON.parse(JSON.stringify(file)) as ReserveSaveFile;
}

describe('save and load controller round trips', () => {
  it.each([1, 2, 3])(
    'is deterministic through save/load with lending enabled for seed %i',
    (seed) => {
      const original = workingLendingController(seed, true);
      const originalWorld = mutableWorld(original);
      runTo(originalWorld, 720);

      const file = original.createSaveFile('Round trip', 'manual');
      const loaded = GameController.fromSave(file);
      const loadedWorld = mutableWorld(loaded);
      expect(loadedWorld.tick).toBe(originalWorld.tick);

      runTo(originalWorld, 1800);
      runTo(loadedWorld, 1800);
      expect(hashWorld(loadedWorld)).toBe(hashWorld(originalWorld));
    },
    30_000,
  );

  it('replays from tick 0 after loading and issuing more commands', () => {
    const original = workingLendingController(24);
    runTo(mutableWorld(original), 300);
    const loaded = GameController.fromSave(original.createSaveFile('Replay continuity', 'manual'));

    loaded.setSavingsRate(250);
    loaded.setLoanStrictness('strict');
    runTo(mutableWorld(loaded), 700);

    const exported = JSON.parse(loaded.exportReplay()) as {
      config: Parameters<typeof replay>[0];
      commandLog: Parameters<typeof replay>[1];
      finalTick: number;
      finalHash: string;
    };
    const verified = replay(exported.config, exported.commandLog, exported.finalTick);
    expect(verified.hash).toBe(exported.finalHash);
    expect(exported.finalHash).toBe(hashWorld(mutableWorld(loaded)));
  }, 30_000);

  it('fromSave starts paused and restores the speed pause returns to', () => {
    const original = new GameController(7, 'high-street');
    original.setSpeed(2);
    const loaded = GameController.fromSave(original.createSaveFile('Paused', 'manual'));

    expect(loaded.getSnapshot().speed).toBe(0);
    loaded.togglePause();
    expect(loaded.getSnapshot().speed).toBe(2);
  });

  it('older save versions are reported as not loadable', () => {
    const original = new GameController(7, 'high-street');
    const file = cloneSave(original.createSaveFile('Old', 'manual'));
    file.meta.saveVersion = SAVE_VERSION - 1;

    expect(() => GameController.fromSave(file)).toThrow(
      `Save uses version ${SAVE_VERSION - 1}; this build reads ${SAVE_VERSION}.`,
    );
  });

  it("corrupt state surfaces deserialise's own message", () => {
    const original = new GameController(7, 'high-street');
    const file = cloneSave(original.createSaveFile('Corrupt', 'manual'));
    file.state = { version: SAVE_VERSION, world: null };

    let expected = '';
    try {
      deserialise(JSON.stringify(file.state));
    } catch (error) {
      expected = error instanceof Error ? error.message : String(error);
    }
    expect(expected).not.toBe('');
    expect(() => GameController.fromSave(file)).toThrow(expected);
  });

  it('save metadata captures the HUD net worth and command log continuity data', () => {
    const controller = workingLendingController(9);
    const file = controller.createSaveFile('Metadata', 'manual');

    expect(file.reserveSave).toBe(1);
    expect(file.meta.saveVersion).toBe(SAVE_VERSION);
    expect(file.meta.netWorthPence).toBe(controller.getSnapshot().netWorthPence);
    expect(file.meta.townName).toBe(controller.getSnapshot().town.name);
    expect(file.meta.plotName).toBe(controller.getSnapshot().town.plotName);
    expect(file.config).toMatchObject({ seed: 9, plotId: 'edge-of-town' });
    expect(file.commandLog.length).toBe(lendingSetupCommands().length);
    expect(file.state).toMatchObject({ version: SAVE_VERSION });
  });
});
