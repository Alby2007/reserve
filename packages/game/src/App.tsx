import { useEffect, useState } from 'react';

import { GameController } from './gameController';
import { Hud } from './Hud';
import { PixiStage } from './PixiStage';

const GAME_SEED = 42;

export function App() {
  const [controller] = useState(() => new GameController(GAME_SEED));

  useEffect(() => {
    controller.start();
    return () => controller.stop();
  }, [controller]);

  return (
    <main className="app-shell">
      <PixiStage />
      <Hud controller={controller} />
    </main>
  );
}
