import { describe, expect, it } from 'vitest';

import { GameController } from '../packages/game/src/gameController';
import { plotJoinerEffectText } from '../packages/game/src/plotText';
import {
  canStartInTown,
  licenceText,
  moneyLeftAfterPlot,
  REGION_TOWNS,
} from '../packages/game/src/region';
import { getPlotDefinition } from '@reserve/sim';

describe('M5 part 4 region map model', () => {
  it('lists the five towns with their populations and licences', () => {
    expect(REGION_TOWNS.map((town) => [town.name, town.population, licenceText(town)])).toEqual([
      ['Ashcombe', 2_000, 'Open now'],
      ['Saltby-on-Sea', 5_000, 'Town licence'],
      ['Stourton Mills', 6_000, 'Town licence'],
      ['Hartwell Park', 3_000, 'Town licence'],
      ['Kingsford', 40_000, 'Regional licence'],
    ]);
  });

  it('allows only Ashcombe to start', () => {
    expect(REGION_TOWNS.map((town) => canStartInTown(town))).toEqual([
      true,
      false,
      false,
      false,
      false,
    ]);
  });

  it('describes plot joiner effects and money left', () => {
    const highStreet = getPlotDefinition('high-street');
    const edgeOfTown = getPlotDefinition('edge-of-town');

    expect(plotJoinerEffectText(highStreet.joinerFactor)).toBe('30% more people join you');
    expect(plotJoinerEffectText(edgeOfTown.joinerFactor)).toBe('Normal');
    expect(moneyLeftAfterPlot(highStreet)).toBe(12_000_000);
    expect(moneyLeftAfterPlot(edgeOfTown)).toBe(14_500_000);
  });
});

describe('M5 part 4 new game flow', () => {
  it.each([
    ['high-street', 24, 18, 12_000_000],
    ['edge-of-town', 40, 30, 14_500_000],
  ] as const)('creates the chosen %s plot', (plotId, width, height, reserves) => {
    const controller = new GameController(42, plotId);
    const world = controller.getWorld();
    const branch = world.branches[0]!;

    expect(branch.plotId).toBe(plotId);
    expect(branch.grid.width).toBe(width);
    expect(branch.grid.height).toBe(height);
    expect(controller.getSnapshot().reservesPence).toBe(reserves);
    expect(controller.getSnapshot().town.plotName).toBe(getPlotDefinition(plotId).name);
    const replayExport = JSON.parse(controller.exportReplay()) as {
      config: { seed: number; plotId: string; width?: number };
    };
    expect(replayExport).toMatchObject({
      config: { seed: 42, plotId },
    });
    expect(replayExport.config.width).toBeUndefined();
  });
});
