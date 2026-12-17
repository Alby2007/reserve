import { describe, expect, it } from 'vitest';

import { GameController } from '../packages/game/src/gameController';
import { newGameSeed } from '../packages/game/src/newGameSeed';
import { operatingBranchCommands } from './helpers/m5Branches';

describe('M6 game screen state', () => {
  it('chooses a different package-side seed for each new game and exports it', () => {
    const first = newGameSeed();
    const second = newGameSeed();
    expect(first).not.toBe(second);

    const controller = new GameController(first);
    const replay = JSON.parse(controller.exportReplay()) as { config: { seed: number } };
    expect(replay.config.seed).toBe(first);
  });

  it('exposes services, product deposits and the revised opening message', () => {
    const controller = new GameController(newGameSeed());
    for (const command of operatingBranchCommands('branch-1')) {
      if (command.type !== 'service.set') controller.sendCommand(command);
    }
    const snapshot = controller.getSnapshot();
    expect(snapshot.lastMessage).toEqual({
      text: 'Open. Customers can join from tomorrow.',
      tone: 'info',
    });
    expect(snapshot.services).toEqual({
      savings: true,
      current: true,
      'personal-loans': false,
    });
    expect(snapshot.savingsDepositsPence).toBe(0);
    expect(snapshot.currentDepositsPence).toBe(0);
    expect(snapshot.feeIncomePence).toBe(0);
    expect(snapshot.town.products.savings.customers).toBe(0);
    expect(snapshot.town.products.current.customers).toBe(0);
    controller.setService('current', false);
    expect(controller.getSnapshot().services.current).toBe(false);
    controller.setService('current', true);
    controller.setCurrentAccountFee(125);
    expect(controller.getSnapshot().services.current).toBe(true);
    expect(controller.getSnapshot().currentAccountFeePence).toBe(125);
  });
});
