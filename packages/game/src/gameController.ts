import {
  applyCommand,
  createWorld,
  getCashBalance,
  step,
  worldTimeAtTick,
  type CommandRejectedEvent,
  type GameSpeed,
  type Money,
  type SimEvent,
  type World,
} from '@reserve/sim';

import { calculateTimestepAdvance } from './fixedTimestep';

export interface HudSnapshot {
  day: number;
  timeText: string;
  cashPence: Money;
  seed: number;
  speed: GameSpeed;
  lastMessage: string | null;
}

function formatClock(time: { hour: number; minute: number }): string {
  return `${time.hour.toString().padStart(2, '0')}:${time.minute.toString().padStart(2, '0')}`;
}

export class GameController {
  private readonly world: World;
  private readonly listeners = new Set<() => void>();
  private animationFrameHandle: number | null = null;
  private lastTimestampMs: number | null = null;
  private accumulatorMs = 0;
  private speed: GameSpeed = 1;
  private lastMessage: string | null = null;
  private snapshot: HudSnapshot;

  public constructor(seed: number) {
    this.world = createWorld({ seed });
    this.snapshot = this.createSnapshot();
  }

  public readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  public readonly getSnapshot = (): HudSnapshot => this.snapshot;

  public start(): void {
    if (this.animationFrameHandle !== null) {
      return;
    }

    this.lastTimestampMs = null;
    this.animationFrameHandle = requestAnimationFrame(this.onFrame);
  }

  public stop(): void {
    if (this.animationFrameHandle !== null) {
      cancelAnimationFrame(this.animationFrameHandle);
      this.animationFrameHandle = null;
    }

    this.lastTimestampMs = null;
  }

  public setSpeed(speed: GameSpeed): void {
    if (this.speed === speed) {
      return;
    }

    this.speed = speed;
    this.notify();
  }

  public spend(amountPence: number): SimEvent[] {
    const events = applyCommand(this.world, { type: 'debug.spend', amount: amountPence });
    const rejection = events.find(
      (event): event is CommandRejectedEvent => event.type === 'command.rejected',
    );

    this.lastMessage =
      rejection === undefined ? 'Debug spend accepted' : `Rejected: ${rejection.reason}`;

    this.notify();
    return events;
  }

  private readonly onFrame = (timestampMs: number): void => {
    if (this.animationFrameHandle === null) {
      return;
    }

    const elapsedMs = this.lastTimestampMs === null ? 0 : timestampMs - this.lastTimestampMs;
    this.lastTimestampMs = timestampMs;

    const advance = calculateTimestepAdvance(elapsedMs, this.speed, this.accumulatorMs);
    this.accumulatorMs = advance.accumulatorMs;

    if (advance.ticks > 0) {
      for (let index = 0; index < advance.ticks; index += 1) {
        step(this.world);
      }

      this.notify();
    }

    this.animationFrameHandle = requestAnimationFrame(this.onFrame);
  };

  private createSnapshot(): HudSnapshot {
    const time = worldTimeAtTick(this.world.tick);

    return {
      day: time.day,
      timeText: formatClock(time),
      cashPence: getCashBalance(this.world),
      seed: this.world.seed,
      speed: this.speed,
      lastMessage: this.lastMessage,
    };
  }

  private notify(): void {
    this.snapshot = this.createSnapshot();
    for (const listener of this.listeners) {
      listener();
    }
  }
}
