import type { PlotId } from '@reserve/sim';
import { useEffect, useState } from 'react';

import { GameController } from './gameController';
import { isEditableKeyTarget } from './keyboardTargets';
import { Hud } from './Hud';
import { newGameSeed } from './newGameSeed';
import { PixiStage } from './PixiStage';
import { RegionMap } from './RegionMap';

export function App() {
  const [controller, setController] = useState<GameController | null>(null);

  useEffect(() => {
    if (controller === null) return;
    controller.start();
    return () => controller.stop();
  }, [controller]);

  useEffect(() => {
    if (controller === null) return;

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
  }, [controller]);

  const startGame = (plotId: PlotId): void => {
    const next = new GameController(newGameSeed(), plotId);
    if (import.meta.env.DEV) {
      // Dev-only verification hook: lets local art checks drive build commands.
      (window as unknown as Record<string, unknown>)['__reserveDev'] = next;
    }
    setController(next);
  };

  return (
    <main className="app-shell">
      {controller === null ? (
        <RegionMap onStart={startGame} />
      ) : (
        <>
          <PixiStage controller={controller} />
          <Hud controller={controller} />
        </>
      )}
    </main>
  );
}
