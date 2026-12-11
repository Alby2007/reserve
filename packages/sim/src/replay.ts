import { applyCommand, type Command } from './commands.js';
import { hashWorld } from './hash.js';
import { step } from './step.js';
import { worldTimeAtTick } from './time.js';
import { createWorld, type World, type WorldConfig } from './world.js';

export interface CommandLogEntry {
  tick: number;
  command: Command;
}

export interface ReplayResult {
  world: World;
  hash: string;
  /** Day on which the regulator closed the bank during this replay, if it did. */
  regulatorClosedDay: number | null;
}

function validateCommandLog(commandLog: readonly CommandLogEntry[]): void {
  let previousTick = -1;

  for (const entry of commandLog) {
    if (!Number.isSafeInteger(entry.tick) || entry.tick < 0) {
      throw new Error('Command log ticks must be non-negative safe integers');
    }

    if (entry.tick < previousTick) {
      throw new Error('Command log ticks must be non-decreasing so log order is preserved');
    }

    previousTick = entry.tick;
  }
}

/**
 * Replays commands at their recorded world ticks. Commands at the final tick are included,
 * which is essential when they were issued while wall-clock time was paused.
 */
export function replay(
  config: WorldConfig,
  commandLog: readonly CommandLogEntry[],
  ticks: number,
): ReplayResult {
  if (!Number.isSafeInteger(ticks) || ticks < 0) {
    throw new Error('Replay ticks must be a non-negative safe integer');
  }

  validateCommandLog(commandLog);

  const world = createWorld(config);
  let regulatorClosedDay: number | null = null;
  let commandIndex = 0;

  for (let stepIndex = 0; stepIndex <= ticks; stepIndex += 1) {
    while (commandIndex < commandLog.length && commandLog[commandIndex]?.tick === world.tick) {
      const entry = commandLog[commandIndex];
      if (entry !== undefined) {
        applyCommand(world, entry.command);
      }
      commandIndex += 1;
    }

    if (stepIndex < ticks) {
      const events = step(world);
      if (
        regulatorClosedDay === null &&
        events.some((event) => event.type === 'regulator.closed')
      ) {
        regulatorClosedDay = worldTimeAtTick(world.tick).day;
      }
    }
  }

  if (commandIndex < commandLog.length) {
    throw new Error('Command log contains commands after the replay horizon');
  }

  return { world, hash: hashWorld(world), regulatorClosedDay };
}
