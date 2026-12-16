import type { PlotId } from '@reserve/sim';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { GameController } from './gameController';
import { isEditableKeyTarget } from './keyboardTargets';
import { Hud } from './Hud';
import {
  gameClockShouldRun,
  gameInputEnabled,
  initialGameShellState,
  openCountyMap,
  returnFromCountyMap,
  type GameShellState,
} from './mapShell';
import { newGameSeed } from './newGameSeed';
import { PixiStage } from './PixiStage';
import { RegionMap } from './RegionMap';
import { SavesScreen } from './SavesScreen';

interface VisitingCountyMapProps {
  controller: GameController;
  onReturn: () => void;
}

function VisitingCountyMap({ controller, onReturn }: VisitingCountyMapProps) {
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  return (
    <RegionMap
      mode="visit"
      visitFacts={{
        population: snapshot.town.population,
        bankingWithYou: snapshot.town.bankingWithYou,
        castlegateCustomers: snapshot.town.castlegateCustomers,
      }}
      onReturn={onReturn}
    />
  );
}

export function App() {
  const [shell, setShell] = useState<GameShellState<GameController>>(initialGameShellState);
  const { screen, controller, countyMapOpen } = shell;
  const clockRunning = gameClockShouldRun(shell);
  const inputEnabled = gameInputEnabled(shell);

  useEffect(() => {
    if (controller === null || !clockRunning) return;
    controller.start();
    return () => controller.stop();
  }, [controller, clockRunning]);

  useEffect(() => {
    if (controller === null || !inputEnabled) return;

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
  }, [controller, inputEnabled]);

  useEffect(() => {
    if (!countyMapOpen) return;

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || isEditableKeyTarget(event.target)) {
        return;
      }
      event.preventDefault();
      setShell((current) => returnFromCountyMap(current));
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [countyMapOpen]);

  const startGame = (plotId: PlotId, regulatorEnabled: boolean): void => {
    setShell({
      screen: 'game',
      controller: new GameController(newGameSeed(), plotId, regulatorEnabled),
      countyMapOpen: false,
    });
  };

  const loadGame = (loaded: GameController): void => {
    setShell({ screen: 'game', controller: loaded, countyMapOpen: false });
  };

  const returnToMap = (): void => {
    setShell({ screen: 'map', controller: null, countyMapOpen: false });
  };

  const openMapVisit = (): void => {
    // Stop in the click handler, not after paint: no frame that can already
    // see the map gets a chance to advance the branch clock.
    controller?.stop();
    setShell((current) => openCountyMap(current));
  };

  const returnToBranch = (): void => {
    setShell((current) => returnFromCountyMap(current));
  };

  return (
    <main className="app-shell">
      {screen === 'map' && (
        <RegionMap
          onStart={startGame}
          onChooseSave={() => setShell((current) => ({ ...current, screen: 'saves' }))}
        />
      )}
      {screen === 'saves' && <SavesScreen onBack={returnToMap} onLoad={loadGame} />}
      {screen === 'game' && controller !== null && (
        <div className="game-shell" aria-hidden={countyMapOpen || undefined} inert={countyMapOpen}>
          <PixiStage controller={controller} inputEnabled={inputEnabled} />
          <Hud
            controller={controller}
            inputEnabled={inputEnabled}
            onMainMenu={returnToMap}
            onChooseSave={() => setShell((current) => ({ ...current, screen: 'saves' }))}
            onVisitMap={openMapVisit}
          />
        </div>
      )}
      {countyMapOpen && controller !== null && (
        <div className="county-map-overlay">
          <VisitingCountyMap controller={controller} onReturn={returnToBranch} />
        </div>
      )}
    </main>
  );
}
