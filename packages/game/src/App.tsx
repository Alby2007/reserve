import { useEffect, useState } from 'react';

import { GameController } from './gameController';
import { isEditableKeyTarget } from './keyboardTargets';
import { Hud } from './Hud';
import { PixiStage } from './PixiStage';

const GAME_SEED = 42;

export function App() {
  const [controller] = useState(() => new GameController(GAME_SEED));

  useEffect(() => {
    controller.start();
    return () => controller.stop();
  }, [controller]);

  useEffect(() => {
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

  return (
    <main className="app-shell">
      <PixiStage controller={controller} />
      <Hud controller={controller} />
    </main>
  );
}
