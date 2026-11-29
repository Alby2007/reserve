import { describe, expect, it } from 'vitest';

import { GameController } from '../packages/game/src/gameController';

describe('game room analysis cache', () => {
  it('reuses room evaluations until tiles or items change', () => {
    const controller = new GameController(11);
    const initial = controller.getRoomEvaluations();
    expect(controller.getRoomEvaluations()).toBe(initial);

    controller.setSpeed(0);
    controller.toggleEnclosureHighlight();
    expect(controller.getRoomEvaluations()).toBe(initial);

    controller.sendCommand({ type: 'build.floor', x: 2, y: 2, width: 1, height: 1 });
    const afterBuild = controller.getRoomEvaluations();
    expect(afterBuild).not.toBe(initial);
    expect(controller.getRoomEvaluations()).toBe(afterBuild);

    controller.sendCommand({ type: 'item.place', itemType: 'chair', x: 2, y: 2, facing: 'north' });
    const afterItem = controller.getRoomEvaluations();
    expect(afterItem).not.toBe(afterBuild);
    expect(controller.getRoomEvaluations()).toBe(afterItem);
  });
});
