import type { PlotId } from '@reserve/sim';
import { useEffect, useState } from 'react';

import { GameController } from './gameController';
import { isEditableKeyTarget } from './keyboardTargets';
import { Hud } from './Hud';
import { newGameSeed } from './newGameSeed';
import { PixiStage } from './PixiStage';
import { RegionMap } from './RegionMap';
import { SavesScreen } from './SavesScreen';

type Screen = 'map' | 'saves' | 'game';

export function App() {
  const [screen, setScreen] = useState<Screen>('map');
  const [controller, setController] = useState<GameController | null>(null);

  useEffect(() => {
    if (controller === null || screen !== 'game') return;
    controller.start();
    return () => controller.stop();
  }, [controller, screen]);

  useEffect(() => {
    if (controller === null || screen !== 'game') return;

    const onKeyDown = (event: KeyboardEvent): void => {
      if (isEditableKeyTarget(event.target)) {
        return;
      }

      if (event.key === ' ') {
        controller.togglePause();
        event.preventDefault();
      } else if (event.key === '1') {
        controller.setSpeed(1);
      } else if (event.key === '2') {
        controller.setSpeed(2);
      } else if (event.key === '3') {
        controller.setSpeed(4);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [controller, screen]);

  const startGame = (plotId: PlotId, regulatorEnabled: boolean): void => {
    setController(new GameController(newGameSeed(), plotId, regulatorEnabled));
    setScreen('game');
  };

  const loadGame = (loaded: GameController): void => {
    setController(loaded);
    setScreen('game');
  };

  const returnToMap = (): void => {
    setScreen('map');
    setController(null);
  };

  return (
    <main className="app-shell">
      {screen === 'map' && (
        <RegionMap onStart={startGame} onChooseSave={() => setScreen('saves')} />
      )}
      {screen === 'saves' && <SavesScreen onBack={returnToMap} onLoad={loadGame} />}
      {screen === 'game' && controller !== null && (
        <>
          <PixiStage controller={controller} />
          <Hud
            controller={controller}
            onMainMenu={returnToMap}
            onChooseSave={() => setScreen('saves')}
          />
        </>
      )}
    </main>
  );
}
