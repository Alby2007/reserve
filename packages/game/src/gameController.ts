import {
  applyCommand,
  createWorld,
  formatMoney,
  getCashBalance,
  hashWorld,
  quoteCommand,
  SAVE_VERSION,
  step,
  worldTimeAtTick,
  type Command,
  type CommandLogEntry,
  type CommandRejectedEvent,
  type GameSpeed,
  type Money,
  type SimEvent,
  type World,
  type WorldConfig,
} from '@reserve/sim';

import { calculateTimestepAdvance } from './fixedTimestep';

export type BuildTool = 'foundation' | 'wall' | 'door' | 'demolish';

export interface PreviewSnapshot {
  ok: boolean;
  text: string;
}

export interface HudSnapshot {
  day: number;
  timeText: string;
  cashPence: Money;
  seed: number;
  speed: GameSpeed;
  tool: BuildTool;
  highlightEnclosed: boolean;
  preview: PreviewSnapshot | null;
  lastMessage: string | null;
}

function formatClock(time: { hour: number; minute: number }): string {
  return `${time.hour.toString().padStart(2, '0')}:${time.minute.toString().padStart(2, '0')}`;
}

function cloneCommand(command: Command): Command {
  return JSON.parse(JSON.stringify(command)) as Command;
}

function commandLabel(command: Command): string {
  switch (command.type) {
    case 'build.foundation':
      return 'Foundation';
    case 'build.wall':
      return 'Wall';
    case 'build.door':
      return 'Door';
    case 'build.demolish':
      return 'Demolition';
    case 'debug.spend':
      return 'Debug spend';
  }
}

export class GameController {
  private readonly world: World;
  private readonly config: WorldConfig;
  private readonly commandLog: CommandLogEntry[] = [];
  private readonly listeners = new Set<() => void>();
  private readonly eventListeners = new Set<(events: SimEvent[]) => void>();
  private animationFrameHandle: number | null = null;
  private lastTimestampMs: number | null = null;
  private accumulatorMs = 0;
  private speed: GameSpeed = 1;
  private tool: BuildTool = 'foundation';
  private highlightEnclosed = false;
  private preview: PreviewSnapshot | null = null;
  private lastMessage: string | null = null;
  private snapshot: HudSnapshot;

  public constructor(seed: number) {
    this.config = { seed };
    this.world = createWorld(this.config);
    this.snapshot = this.createSnapshot();
  }

  public readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  public readonly subscribeEvents = (listener: (events: SimEvent[]) => void): (() => void) => {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  };

  public readonly getSnapshot = (): HudSnapshot => this.snapshot;

  public getWorld(): Readonly<World> {
    return this.world;
  }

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

  public togglePause(): void {
    this.setSpeed(this.speed === 0 ? 1 : 0);
  }

  public setTool(tool: BuildTool): void {
    if (this.tool === tool) {
      return;
    }

    this.tool = tool;
    this.preview = null;
    this.notify();
  }

  public toggleEnclosureHighlight(): void {
    this.highlightEnclosed = !this.highlightEnclosed;
    this.notify();
  }

  public quote(command: Command) {
    return quoteCommand(this.world, command);
  }

  public setPreview(command: Command | null): void {
    if (command === null) {
      if (this.preview !== null) {
        this.preview = null;
        this.notify();
      }
      return;
    }

    const quote = quoteCommand(this.world, command);
    this.preview = quote.ok
      ? {
          ok: true,
          text:
            quote.cost > 0
              ? `Cost ${formatMoney(quote.cost)}`
              : `Refund ${formatMoney(quote.refund)}`,
        }
      : { ok: false, text: quote.reason };
    this.notify();
  }

  public sendCommand(command: Command): SimEvent[] {
    this.commandLog.push({ tick: this.world.tick, command: cloneCommand(command) });
    const events = applyCommand(this.world, command);
    const rejection = events.find(
      (event): event is CommandRejectedEvent => event.type === 'command.rejected',
    );

    this.lastMessage =
      rejection === undefined
        ? `${commandLabel(command)} accepted`
        : `Rejected: ${rejection.reason}`;
    this.preview = null;
    this.emitEvents(events);
    this.notify();
    return events;
  }

  public exportReplay(): string {
    return JSON.stringify(
      {
        saveVersion: SAVE_VERSION,
        config: this.config,
        commandLog: this.commandLog,
        finalTick: this.world.tick,
        finalHash: hashWorld(this.world),
      },
      null,
      2,
    );
  }

  private emitEvents(events: SimEvent[]): void {
    for (const listener of this.eventListeners) {
      listener(events);
    }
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
      const events: SimEvent[] = [];
      for (let index = 0; index < advance.ticks; index += 1) {
        events.push(...step(this.world));
      }

      this.emitEvents(events);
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
      tool: this.tool,
      highlightEnclosed: this.highlightEnclosed,
      preview: this.preview,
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
