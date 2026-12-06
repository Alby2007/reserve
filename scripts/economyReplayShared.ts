import { SAVE_VERSION, type Command, type CommandLogEntry, type WorldConfig } from '@reserve/sim';

export interface ExportedReplay {
  saveVersion: number;
  config: WorldConfig;
  commandLog: CommandLogEntry[];
  finalTick: number;
  finalHash: string;
}

export interface ReplayWindow {
  firstDay: number;
  lastDay: number;
  label: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireSafeInteger(value: unknown, name: string): number {
  if (!Number.isSafeInteger(value)) throw new Error(`${name} must be a safe integer`);
  return value as number;
}

function parseConfig(value: unknown): WorldConfig {
  if (!isRecord(value)) throw new Error('replay config must be an object');
  const config: WorldConfig = { seed: requireSafeInteger(value['seed'], 'replay config seed') };
  if (value['startingCash'] !== undefined) {
    config.startingCash = requireSafeInteger(value['startingCash'], 'replay config startingCash');
  }
  if (value['width'] !== undefined) {
    config.width = requireSafeInteger(value['width'], 'replay config width');
  }
  if (value['height'] !== undefined) {
    config.height = requireSafeInteger(value['height'], 'replay config height');
  }
  if (value['plotId'] !== undefined) {
    if (value['plotId'] !== 'edge-of-town' && value['plotId'] !== 'high-street') {
      throw new Error('replay config plotId must be a known plot id');
    }
    config.plotId = value['plotId'];
  }
  return config;
}

export function parseExportedReplay(text: string): ExportedReplay {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new Error(
      `replay file is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
  if (!isRecord(value)) throw new Error('replay file must contain an object');
  const saveVersion = requireSafeInteger(value['saveVersion'], 'replay saveVersion');
  if (saveVersion !== SAVE_VERSION) {
    throw new Error(`unsupported replay save version ${saveVersion}; expected ${SAVE_VERSION}`);
  }
  const finalTick = requireSafeInteger(value['finalTick'], 'replay finalTick');
  if (finalTick < 0) throw new Error('replay finalTick must be non-negative');
  if (typeof value['finalHash'] !== 'string' || value['finalHash'].length === 0) {
    throw new Error('replay finalHash must be a non-empty string');
  }
  if (!Array.isArray(value['commandLog'])) throw new Error('replay commandLog must be an array');
  let previousTick = -1;
  const commandLog = value['commandLog'].map((entryValue, index) => {
    if (!isRecord(entryValue)) throw new Error(`replay command ${index} must be an object`);
    const tick = requireSafeInteger(entryValue['tick'], `replay command ${index} tick`);
    if (tick < 0) throw new Error(`replay command ${index} tick must be non-negative`);
    if (tick < previousTick) throw new Error('replay command ticks must be non-decreasing');
    previousTick = tick;
    if (!isRecord(entryValue['command']) || typeof entryValue['command']['type'] !== 'string') {
      throw new Error(`replay command ${index} must have a command object with a type`);
    }
    return { tick, command: entryValue['command'] as unknown as Command };
  });
  return {
    saveVersion,
    config: parseConfig(value['config']),
    commandLog,
    finalTick,
    finalHash: value['finalHash'],
  };
}

export function replayWindows(runLengthDays: number): ReplayWindow[] {
  if (!Number.isSafeInteger(runLengthDays) || runLengthDays < 0) {
    throw new Error('run length must be a non-negative safe integer number of days');
  }
  const fixed: Array<[number, number]> = [
    [1, 7],
    [8, 14],
    [15, 28],
    [29, 42],
    [43, 56],
    [57, 74],
  ];
  const windows: ReplayWindow[] = [];
  for (const [firstDay, fixedLastDay] of fixed) {
    if (firstDay > runLengthDays) break;
    const lastDay = firstDay === 57 ? runLengthDays : Math.min(fixedLastDay, runLengthDays);
    windows.push({ firstDay, lastDay, label: `${firstDay}–${lastDay}` });
  }
  return windows;
}
