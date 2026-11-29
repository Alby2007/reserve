import { formatMoney, GAME_SPEEDS } from '@reserve/sim';
import { useSyncExternalStore } from 'react';

import type { BuildTool, GameController } from './gameController';

interface HudProps {
  controller: GameController;
}

const TOOLS: Array<{ id: BuildTool; label: string }> = [
  { id: 'foundation', label: 'Foundation' },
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
    <aside className="hud" aria-label="Bank status">
      <h1>Reserve</h1>

      <dl className="status-grid">
        <dt>Day</dt>
        <dd>{snapshot.day}</dd>
        <dt>Time</dt>
        <dd>{snapshot.timeText}</dd>
        <dt>Cash</dt>
        <dd>{formatMoney(snapshot.cashPence)}</dd>
        <dt>Seed</dt>
        <dd>{snapshot.seed}</dd>
      </dl>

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

      <div className="toolbar" aria-label="Construction tools">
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
      </div>

      <button
        aria-pressed={snapshot.highlightEnclosed}
        className={snapshot.highlightEnclosed ? 'active wide-control' : 'wide-control'}
        onClick={() => controller.toggleEnclosureHighlight()}
        type="button"
      >
        Highlight indoor areas
      </button>

      <button className="wide-control" onClick={() => downloadReplay(controller)} type="button">
        Export replay
      </button>

      {snapshot.preview !== null && (
        <p className={snapshot.preview.ok ? 'preview-valid' : 'preview-invalid'} role="status">
          {snapshot.preview.text}
        </p>
      )}
      {snapshot.preview === null && snapshot.lastMessage !== null && (
        <p role="status">{snapshot.lastMessage}</p>
      )}
    </aside>
  );
}
