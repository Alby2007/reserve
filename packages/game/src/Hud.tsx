import { formatMoney, GAME_SPEEDS, TELLER_DAILY_WAGE_PENCE, toMoney } from '@reserve/sim';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import type { GameController } from './gameController';
import { measuredPanelTop } from './panelLayout';
import { formatStaffStatus } from './staffText';
import { TOOL_GROUPS } from './toolGroups';

interface HudProps {
  controller: GameController;
}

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
  const [staffOpen, setStaffOpen] = useState(false);
  const [todayOpen, setTodayOpen] = useState(false);
  const headerRef = useRef<HTMLElement | null>(null);
  const [panelTop, setPanelTop] = useState('3rem');

  useEffect(() => {
    const header = headerRef.current;
    if (header === null) return;
    const update = () => setPanelTop(measuredPanelTop(header.getBoundingClientRect().bottom));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(header);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
  }, []);

  return (
    <>
      <header ref={headerRef} className="status-bar" aria-label="Bank status">
        <h1>Reserve</h1>
        <span>Day {snapshot.day}</span>
        <span>{snapshot.timeText}</span>
        <span className="cash-status">{formatMoney(snapshot.cashPence)}</span>
        <span>Vault {formatMoney(snapshot.vaultCapacityPence)}</span>
        <span>
          Counters {snapshot.staffedCounters}/{snapshot.usableCounters}
        </span>
        <span>Served {snapshot.servedToday}</span>
        <span>Gave up {snapshot.gaveUpToday}</span>
        <span>Queuing {snapshot.queuingCustomers}</span>
        <button type="button" onClick={() => setStaffOpen((open) => !open)}>
          Staff
        </button>
        <button type="button" onClick={() => setTodayOpen((open) => !open)}>
          Today
        </button>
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

      {staffOpen && (
        <aside className="staff-panel" style={{ top: panelTop }} aria-label="Staff">
          <div className="staff-panel-heading">
            <strong>Staff</strong>
            <button type="button" onClick={() => controller.hireTeller()}>
              Hire teller
            </button>
          </div>
          <p>Daily wage {formatMoney(toMoney(TELLER_DAILY_WAGE_PENCE))}</p>
          {snapshot.staff.length === 0 ? (
            <p>No staff hired.</p>
          ) : (
            <ul>
              {snapshot.staff.map((staff) => (
                <li key={staff.id}>
                  <span>
                    {staff.name} — {formatStaffStatus(staff.status)}
                  </span>
                  {!staff.fired && (
                    <button type="button" onClick={() => controller.fireStaff(staff.id)}>
                      Fire
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </aside>
      )}

      {todayOpen && (
        <aside className="staff-panel today-panel" style={{ top: panelTop }} aria-label="Today">
          <strong>Today / Yesterday</strong>
          <ul>
            <li>
              Arrived {snapshot.customerFiguresToday.arrived} /{' '}
              {snapshot.customerFiguresYesterday.arrived}
            </li>
            <li>
              Served {snapshot.customerFiguresToday.served} /{' '}
              {snapshot.customerFiguresYesterday.served}
            </li>
            <li>
              Gave up {snapshot.customerFiguresToday.gaveUp} /{' '}
              {snapshot.customerFiguresYesterday.gaveUp}
            </li>
            <li>
              Unserved at closing {snapshot.customerFiguresToday.unservedAtClosing} /{' '}
              {snapshot.customerFiguresYesterday.unservedAtClosing}
            </li>
            <li>
              Turned away {snapshot.customerFiguresToday.turnedAway} /{' '}
              {snapshot.customerFiguresYesterday.turnedAway}
            </li>
            <li>
              Average wait {snapshot.customerFiguresToday.averageWaitMinutes.toFixed(1)} /{' '}
              {snapshot.customerFiguresYesterday.averageWaitMinutes.toFixed(1)} min
            </li>
          </ul>
        </aside>
      )}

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
