import { describe, expect, it } from 'vitest';

import { calculateTimestepAdvance, frameElapsedMs } from '../packages/game/src/fixedTimestep';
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
  it.each([
    ['4x', 4],
    ['paused', 0],
  ])('keeps the same controller, tick and speed at %s', (_label, speed) => {
    const controller: FakeController = { tick: 12_345, speed };
    const before = gameShell(controller);

    const visiting = openCountyMap(before);
    expect(visiting.countyMapOpen).toBe(true);
    expect(visiting.controller).toBe(controller);
    expect(visiting.controller?.tick).toBe(12_345);
    expect(visiting.controller?.speed).toBe(speed);
    expect(gameClockShouldRun(visiting)).toBe(false);
    expect(gameInputEnabled(visiting)).toBe(false);

    const returned = returnFromCountyMap(visiting);
    expect(returned.countyMapOpen).toBe(false);
    expect(returned.controller).toBe(controller);
    expect(returned.controller?.tick).toBe(12_345);
    expect(returned.controller?.speed).toBe(speed);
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

  it('gives the first restarted frame zero elapsed time even after a long map visit', () => {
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

    expect(view.detailsPopulation).toBe(2_034);
    expect(view.ashcombeCustomerLine).toBe('412 bank with you, 1,622 with Castlegate.');
    expect(displayedTownPopulation(ashcombe, 'visit', visitFacts)).toBe(2_034);
    expect(displayedTownPopulation(saltby, 'visit', visitFacts)).toBe(5_000);
    expect(displayedTownPopulation(ashcombe, 'new-game', null)).toBe(2_000);
  });

  it('keeps return available when a locked town is selected', () => {
    const view = regionMapViewModel(saltby, 'visit', visitFacts);

    expect(view.showReturnToBranch).toBe(true);
    expect(view.detailsPopulation).toBe(5_000);
    expect(view.ashcombeCustomerLine).toBeNull();
    expect(view.showStartButton).toBe(false);
    expect(view.showChooseSave).toBe(false);
    expect(view.showLockedControl).toBe(false);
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
