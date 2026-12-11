import { readFileSync } from 'node:fs';

import {
  createWorld,
  formatMoney,
  formatWorldTime,
  getCashBalance,
  getVaultCashBalance,
  hashWorld,
  isPlotId,
  replay,
  SAVE_VERSION,
  step,
  worldTimeAtTick,
  type CommandLogEntry,
  type WorldConfig,
} from '@reserve/sim';

interface RunOptions {
  mode: 'run';
  seed: number;
  ticks: number;
}

interface ReplayOptions {
  mode: 'replay';
  file: string;
}

type CliOptions = RunOptions | ReplayOptions;

interface ReplayFile {
  saveVersion: number;
  config: WorldConfig;
  commandLog: CommandLogEntry[];
  finalTick: number;
  finalHash: string;
}

function usage(): string {
  return 'Usage: pnpm sim --seed <integer> --ticks <integer> OR pnpm sim --replay <file>';
}

function parseInteger(value: string, flag: string): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error(`${flag} must be a non-negative integer`);
  }

  return parsed;
}

function parseArgs(args: readonly string[]): CliOptions {
  let seed: number | undefined;
  let ticks: number | undefined;
  let replayFile: string | undefined;

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];

    if (arg === '--help' || arg === '-h') {
      console.log(usage());
      process.exit(0);
    }

    if (arg !== '--seed' && arg !== '--ticks' && arg !== '--replay') {
      throw new Error(`Unknown argument: ${String(arg)}`);
    }

    const value = args[index + 1];
    if (value === undefined) {
      throw new Error(`Missing value for ${arg}`);
    }

    if (arg === '--seed') {
      seed = parseInteger(value, '--seed');
    } else if (arg === '--ticks') {
      ticks = parseInteger(value, '--ticks');
    } else {
      replayFile = value;
    }

    index += 1;
  }

  if (replayFile !== undefined) {
    if (seed !== undefined || ticks !== undefined) {
      throw new Error('--replay cannot be combined with --seed or --ticks');
    }
    return { mode: 'replay', file: replayFile };
  }

  if (seed === undefined || ticks === undefined) {
    throw new Error(usage());
  }

  return { mode: 'run', seed, ticks };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readReplayFile(path: string): ReplayFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8')) as unknown;
  } catch (error) {
    throw new Error(
      `Could not read replay file: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }

  if (!isRecord(parsed)) {
    throw new Error('Replay file must contain an object');
  }
  if (parsed['saveVersion'] !== SAVE_VERSION) {
    throw new Error(
      `Unsupported replay save version ${String(parsed['saveVersion'])}; expected ${SAVE_VERSION}`,
    );
  }
  if (!isRecord(parsed['config'])) {
    throw new Error('Replay config must be an object');
  }
  const config = parsed['config'];
  if (!Number.isSafeInteger(config['seed'])) {
    throw new Error('Replay config seed must be an integer');
  }
  if (
    config['startingCash'] !== undefined &&
    (!Number.isSafeInteger(config['startingCash']) || (config['startingCash'] as number) < 0)
  ) {
    throw new Error('Replay config startingCash must be a non-negative integer');
  }
  if (
    config['width'] !== undefined &&
    (!Number.isSafeInteger(config['width']) || (config['width'] as number) < 1)
  ) {
    throw new Error('Replay config width must be a positive integer');
  }
  if (
    config['height'] !== undefined &&
    (!Number.isSafeInteger(config['height']) || (config['height'] as number) < 1)
  ) {
    throw new Error('Replay config height must be a positive integer');
  }
  if (config['plotId'] !== undefined && !isPlotId(config['plotId'])) {
    const plotId = config['plotId'];
    const shown = typeof plotId === 'string' ? plotId : typeof plotId;
    throw new Error(`Replay config plotId is unknown: ${shown}`);
  }
  if (!Array.isArray(parsed['commandLog'])) {
    throw new Error('Replay command log must be an array');
  }
  const finalTick = parsed['finalTick'];
  if (!Number.isSafeInteger(finalTick) || (finalTick as number) < 0) {
    throw new Error('Replay final tick must be a non-negative safe integer');
  }
  if (typeof parsed['finalHash'] !== 'string' || parsed['finalHash'].length === 0) {
    throw new Error('Replay final hash must be a non-empty string');
  }

  return {
    saveVersion: SAVE_VERSION,
    config: config as unknown as WorldConfig,
    commandLog: parsed['commandLog'] as CommandLogEntry[],
    finalTick: finalTick as number,
    finalHash: parsed['finalHash'],
  };
}

function formatDuration(milliseconds: number): string {
  if (milliseconds < 1_000) {
    return `${milliseconds.toFixed(1)} ms`;
  }

  return `${(milliseconds / 1_000).toFixed(2)} s`;
}

function printWorldSummary(
  world: ReturnType<typeof createWorld>,
  durationMilliseconds: number,
  regulatorClosedDay: number | null,
): void {
  const time = worldTimeAtTick(world.tick);
  console.log(`Final time: ${formatWorldTime(time)}`);
  console.log(`Cash: ${formatMoney(getCashBalance(world))}`);
  for (const branch of world.branches) {
    console.log(
      `${branch.id} vault cash: ${formatMoney(getVaultCashBalance(world, branch))}; pending order: ${formatMoney(branch.pendingCashOrderPence)}`,
    );
  }
  if (world.regulator.state === 'closed') {
    console.log(
      regulatorClosedDay === null
        ? 'Regulator: closed (closure day not seen while running)'
        : `Regulator: closed on day ${regulatorClosedDay}`,
    );
  }
  console.log(`State hash: ${hashWorld(world)}`);
  console.log(`Run duration: ${formatDuration(durationMilliseconds)}`);
}

try {
  const options = parseArgs(process.argv.slice(2));
  const started = process.hrtime.bigint();

  if (options.mode === 'run') {
    // Wall-clock measurement is deliberately kept in this runner, outside packages/sim.
    const world = createWorld({ seed: options.seed });

    let regulatorClosedDay: number | null = null;
    for (let tick = 0; tick < options.ticks; tick += 1) {
      const events = step(world);
      if (
        regulatorClosedDay === null &&
        events.some((event) => event.type === 'regulator.closed')
      ) {
        regulatorClosedDay = worldTimeAtTick(world.tick).day;
      }
    }

    printWorldSummary(
      world,
      Number(process.hrtime.bigint() - started) / 1_000_000,
      regulatorClosedDay,
    );
  } else {
    const replayFile = readReplayFile(options.file);
    const result = replay(replayFile.config, replayFile.commandLog, replayFile.finalTick);
    const durationMilliseconds = Number(process.hrtime.bigint() - started) / 1_000_000;

    printWorldSummary(result.world, durationMilliseconds, result.regulatorClosedDay);
    console.log(`Expected replay hash: ${replayFile.finalHash}`);
    if (result.hash !== replayFile.finalHash) {
      throw new Error(`Replay hash mismatch: expected ${replayFile.finalHash}, got ${result.hash}`);
    }
    console.log('Replay verified: hashes match');
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
