import { formatMoney, GAME_SPEEDS } from '@reserve/sim';
import { useSyncExternalStore } from 'react';

import type { BuildTool, GameController } from './gameController';

interface HudProps {
  controller: GameController;
}

const TOOLS: Array<{ id: BuildTool; label: string }> = [
  { id: 'foundation', label: 'Foundation' },
  { id: 'floor', label: 'Floor' },
  { id: 'wall', label: 'Wall' },
  { id: 'door', label: 'Door' },
  { id: 'demolish', label: 'Demolish' },
];

function speedLabel(speed: number): string {
  return speed === 0 ? 'Pause' : `${speed}x`;
}

function downloadReplay(controller: GameController): void {
  const blob = new Blob([controller.exportReplay()], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `reserve-replay-tick-${controller.getWorld().tick}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

export function Hud({ controller }: HudProps) {
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot);

  return (
    <>
      <header className="status-bar" aria-label="Bank status">
        <h1>Reserve</h1>
        <span>Day {snapshot.day}</span>
        <span>{snapshot.timeText}</span>
        <span className="cash-status">{formatMoney(snapshot.cashPence)}</span>
        <span>Seed {snapshot.seed}</span>
        <div className="speed-controls" aria-label="Simulation speed">
          {GAME_SPEEDS.map((speed) => (
            <button
              aria-pressed={snapshot.speed === speed}
              className={snapshot.speed === speed ? 'active' : ''}
              key={speed}
              onClick={() => controller.setSpeed(speed)}
              type="button"
            >
              {speedLabel(speed)}
            </button>
          ))}
        </div>
        {snapshot.lastMessage !== null && (
          <span className="status-message" role="status">
            {snapshot.lastMessage}
          </span>
        )}
      </header>

      <footer className="tool-bar" aria-label="Construction tools">
        {TOOLS.map((tool) => (
          <button
            aria-pressed={snapshot.tool === tool.id}
            className={snapshot.tool === tool.id ? 'active' : ''}
            key={tool.id}
            onClick={() => controller.setTool(tool.id)}
            type="button"
          >
            {tool.label}
          </button>
        ))}
        <button
          aria-pressed={snapshot.highlightEnclosed}
          className={snapshot.highlightEnclosed ? 'active' : ''}
          onClick={() => controller.toggleEnclosureHighlight()}
          type="button"
        >
          Indoor
        </button>
        <button onClick={() => downloadReplay(controller)} type="button">
          Export replay
        </button>
      </footer>
    </>
  );
}
