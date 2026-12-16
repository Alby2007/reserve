import { afterEach, describe, expect, it, vi } from 'vitest';

import { calculateTimestepAdvance, frameElapsedMs } from '../packages/game/src/fixedTimestep';
import { GameController } from '../packages/game/src/gameController';
import {
  gameClockShouldRun,
  gameInputEnabled,
  openCountyMap,
  returnFromCountyMap,
  type GameShellState,
} from '../packages/game/src/mapShell';
import { REGION_TOWNS } from '../packages/game/src/region';
import {
  displayedTownPopulation,
  isPlayerBranch,
  regionMapViewModel,
  townPopulationText,
  type VisitingAshcombeFacts,
} from '../packages/game/src/regionMapModel';

interface FakeController {
  tick: number;
  speed: number;
}

function gameShell(controller: FakeController): GameShellState<FakeController> {
  return { screen: 'game', controller, countyMapOpen: false };
}

const ashcombe = REGION_TOWNS.find((town) => town.id === 'ashcombe')!;
const saltby = REGION_TOWNS.find((town) => town.id === 'saltby-on-sea')!;
const visitFacts: VisitingAshcombeFacts = {
  population: 2_034,
  bankingWithYou: 412,
  castlegateCustomers: 1_622,
};

describe('county map visit shell state', () => {
  it('passes the same controller through a visit without touching it', () => {
    const controller: FakeController = { tick: 12_345, speed: 4 };
    const before = gameShell(controller);

    const visiting = openCountyMap(before);
    expect(visiting.countyMapOpen).toBe(true);
    expect(visiting.controller).toBe(controller);
    expect(visiting.controller?.tick).toBe(12_345);
    expect(visiting.controller?.speed).toBe(4);
    expect(gameClockShouldRun(visiting)).toBe(false);
    expect(gameInputEnabled(visiting)).toBe(false);

    const returned = returnFromCountyMap(visiting);
    expect(returned.countyMapOpen).toBe(false);
    expect(returned.controller).toBe(controller);
    expect(returned.controller?.tick).toBe(12_345);
    expect(returned.controller?.speed).toBe(4);
    expect(gameClockShouldRun(returned)).toBe(true);
    expect(gameInputEnabled(returned)).toBe(true);
  });

  it('does not open the visit overlay when there is no live game controller', () => {
    const empty: GameShellState<FakeController> = {
      screen: 'map',
      controller: null,
      countyMapOpen: false,
    };
    expect(openCountyMap(empty)).toBe(empty);
  });

  it('reports zero elapsed time for the first frame after a restart', () => {
    const elapsedAfterRestart = frameElapsedMs(null, 10 * 60 * 1000);
    expect(elapsedAfterRestart).toBe(0);
    expect(calculateTimestepAdvance(elapsedAfterRestart, 4, 0)).toEqual({
      ticks: 0,
      accumulatorMs: 0,
      droppedTicks: 0,
    });

    expect(frameElapsedMs(600_000, 600_100)).toBe(100);
  });
});

describe('county map visit view model', () => {
  it('removes every new-game action while visiting and offers return instead', () => {
    const view = regionMapViewModel(ashcombe, 'visit', visitFacts);

    expect(view.subtitle).toBe('Your county.');
    expect(view.showPlotChoices).toBe(false);
    expect(view.showRegulatorChoices).toBe(false);
    expect(view.showStartButton).toBe(false);
    expect(view.showChooseSave).toBe(false);
    expect(view.showReturnToBranch).toBe(true);
    expect(view.showLockedControl).toBe(false);
  });

  it('keeps plot choice, regulator choice, start and save choice in the new-game view', () => {
    const view = regionMapViewModel(ashcombe, 'new-game', null);

    expect(view.subtitle).toBe('Choose where to open your first branch.');
    expect(view.showPlotChoices).toBe(true);
    expect(view.showRegulatorChoices).toBe(true);
    expect(view.showStartButton).toBe(true);
    expect(view.showChooseSave).toBe(true);
    expect(view.showReturnToBranch).toBe(false);
  });

  it('uses live Ashcombe population and banking figures only in the visiting view', () => {
    const view = regionMapViewModel(ashcombe, 'visit', visitFacts);

    expect(view.ashcombeCustomerLine).toBe('412 bank with you, 1,622 with Castlegate.');
    expect(displayedTownPopulation(ashcombe, 'visit', visitFacts)).toBe(2_034);
    expect(displayedTownPopulation(saltby, 'visit', visitFacts)).toBe(5_000);
    expect(displayedTownPopulation(ashcombe, 'new-game', null)).toBe(2_000);
  });

  it('states the exact live Ashcombe population while visiting and estimates elsewhere', () => {
    expect(regionMapViewModel(ashcombe, 'visit', visitFacts).detailsPopulationText).toBe('2,034');
    expect(townPopulationText(ashcombe, 'visit', visitFacts)).toBe('2,034');

    expect(townPopulationText(saltby, 'visit', visitFacts)).toBe('About 5,000');
    expect(regionMapViewModel(saltby, 'visit', visitFacts).detailsPopulationText).toBe(
      'About 5,000',
    );
    expect(townPopulationText(ashcombe, 'new-game', null)).toBe('About 2,000');
    expect(regionMapViewModel(ashcombe, 'new-game', null).detailsPopulationText).toBe(
      'About 2,000',
    );
  });

  it('keeps return available when a locked town is selected', () => {
    const view = regionMapViewModel(saltby, 'visit', visitFacts);

    expect(view.showReturnToBranch).toBe(true);
    expect(view.detailsPopulationText).toBe('About 5,000');
    expect(view.ashcombeCustomerLine).toBeNull();
    expect(view.showStartButton).toBe(false);
    expect(view.showChooseSave).toBe(false);
    expect(view.showLockedControl).toBe(false);
  });

  it('words the locked-town note as opening a branch while visiting', () => {
    expect(regionMapViewModel(saltby, 'visit', visitFacts).lockedTownLine).toBe(
      "You can't open a branch in Saltby-on-Sea yet. It needs a Town licence.",
    );
    expect(regionMapViewModel(saltby, 'new-game', null).lockedTownLine).toBe(
      'Saltby-on-Sea cannot be started yet. It needs a Town licence.',
    );
    expect(regionMapViewModel(ashcombe, 'visit', visitFacts).lockedTownLine).toBeNull();
    expect(regionMapViewModel(ashcombe, 'new-game', null).lockedTownLine).toBeNull();
  });

  it('keeps the locked control itself in the new-game view', () => {
    expect(regionMapViewModel(saltby, 'new-game', null).showLockedControl).toBe(true);
  });

  it('marks only Ashcombe as the player branch, and only while visiting', () => {
    expect(isPlayerBranch(ashcombe, 'visit')).toBe(true);
    expect(isPlayerBranch(saltby, 'visit')).toBe(false);
    expect(isPlayerBranch(ashcombe, 'new-game')).toBe(false);
  });
});

interface ManualFrames {
  runFrame: (timestampMs: number) => void;
}

function installManualFrames(): ManualFrames {
  const pending = new Map<number, (timestampMs: number) => void>();
  let nextHandle = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: (timestampMs: number) => void): number => {
    nextHandle += 1;
    pending.set(nextHandle, callback);
    return nextHandle;
  });
  vi.stubGlobal('cancelAnimationFrame', (handle: number): void => {
    pending.delete(handle);
  });
  return {
    runFrame(timestampMs: number): void {
      const callbacks = [...pending.values()];
      pending.clear();
      for (const callback of callbacks) {
        callback(timestampMs);
      }
    },
  };
}

describe('real controller clock across a stop and restart', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('does not make up the stopped time when the clock restarts at 4x', () => {
    const frames = installManualFrames();
    const controller = new GameController(42);
    controller.setSpeed(4);
    controller.start();

    frames.runFrame(1_000);
    const firstTick = controller.getWorld().tick;
    frames.runFrame(1_200);
    const tickBeforeStop = controller.getWorld().tick;
    expect(tickBeforeStop).toBeGreaterThan(firstTick);

    controller.stop();
    controller.start();
    frames.runFrame(1_200 + 10 * 60 * 1000);
    expect(controller.getWorld().tick).toBe(tickBeforeStop);

    frames.runFrame(1_200 + 10 * 60 * 1000 + 200);
    expect(controller.getWorld().tick).toBe(tickBeforeStop + 4);
    controller.stop();
  });

  it('stays paused across the restart and never ticks', () => {
    const frames = installManualFrames();
    const controller = new GameController(42);
    controller.setSpeed(0);
    controller.start();

    const initialTick = controller.getWorld().tick;
    frames.runFrame(1_000);
    frames.runFrame(1_200);
    expect(controller.getWorld().tick).toBe(initialTick);

    controller.stop();
    controller.start();
    frames.runFrame(1_200 + 10 * 60 * 1000);
    frames.runFrame(1_200 + 10 * 60 * 1000 + 200);
    expect(controller.getWorld().tick).toBe(initialTick);
    expect(controller.getSnapshot().speed).toBe(0);
    controller.stop();
  });
});
