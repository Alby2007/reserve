import { formatMoney, GAME_SPEEDS } from '@reserve/sim';
import { useState, useSyncExternalStore, type FormEvent } from 'react';

import type { GameController } from './gameController';

interface HudProps {
  controller: GameController;
}

function speedLabel(speed: number): string {
  return speed === 0 ? 'Pause' : `${speed}x`;
}

export function Hud({ controller }: HudProps) {
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const [amountInput, setAmountInput] = useState('100000');

  const submitSpend = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    controller.spend(Number(amountInput));
  };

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

      <form className="spend-controls" onSubmit={submitSpend}>
        <label htmlFor="debug-spend-amount">Debug spend (pence)</label>
        <div className="spend-input-row">
          <input
            id="debug-spend-amount"
            inputMode="numeric"
            min="1"
            onChange={(event) => setAmountInput(event.target.value)}
            step="1"
            type="number"
            value={amountInput}
          />
          <button type="submit">Spend</button>
        </div>
      </form>

      {snapshot.lastMessage !== null && <p role="status">{snapshot.lastMessage}</p>}
    </aside>
  );
}
