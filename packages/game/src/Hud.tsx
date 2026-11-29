import { formatMoney, GAME_SPEEDS } from '@reserve/sim';
import { useSyncExternalStore } from 'react';

import type { BuildTool, GameController } from './gameController';

interface HudProps {
  controller: GameController;
}

const TOOL_GROUPS: Array<{ label: string; tools: Array<{ id: BuildTool; label: string }> }> = [
  {
    label: 'Build',
    tools: [
      { id: 'foundation', label: 'Fnd' },
      { id: 'floor', label: 'Floor' },
      { id: 'wall', label: 'Wall' },
      { id: 'door', label: 'Door' },
      { id: 'vault-door', label: 'Vault dr' },
      { id: 'demolish', label: 'Demol' },
    ],
  },
  {
    label: 'Rooms',
    tools: [
      { id: 'room-banking-hall', label: 'Hall' },
      { id: 'room-vault', label: 'Vault' },
      { id: 'room-office', label: 'Office' },
      { id: 'room-clear', label: 'Clear' },
    ],
  },
  {
    label: 'Items',
    tools: [
      { id: 'item-teller-counter', label: 'Counter' },
      { id: 'item-chair', label: 'Chair' },
      { id: 'item-desk', label: 'Desk' },
      { id: 'item-filing-cabinet', label: 'Cabinet' },
      { id: 'item-safe', label: 'Safe' },
      { id: 'item-remove', label: 'Remove' },
    ],
  },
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
        <span>Vault {formatMoney(snapshot.vaultCapacityPence)}</span>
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
        {TOOL_GROUPS.map((group) => (
          <div className="tool-group" key={group.label}>
            <span>{group.label}</span>
            {group.tools.map((tool) => (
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
        ))}
        {snapshot.tool.startsWith('item-') && snapshot.tool !== 'item-remove' && (
          <span className="facing-status">Facing {snapshot.itemFacing} (R)</span>
        )}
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
