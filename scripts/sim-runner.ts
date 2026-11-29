import {
  createWorld,
  formatMoney,
  formatWorldTime,
  getCashBalance,
  hashWorld,
  step,
  worldTimeAtTick,
} from '@reserve/sim';

interface CliOptions {
  seed: number;
  ticks: number;
}

function usage(): string {
  return 'Usage: pnpm sim --seed <integer> --ticks <integer>';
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

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];

    if (arg === '--help' || arg === '-h') {
      console.log(usage());
      process.exit(0);
    }

    if (arg !== '--seed' && arg !== '--ticks') {
      throw new Error(`Unknown argument: ${String(arg)}`);
    }

    const value = args[index + 1];
    if (value === undefined) {
      throw new Error(`Missing value for ${arg}`);
    }

    if (arg === '--seed') {
      seed = parseInteger(value, '--seed');
    } else {
      ticks = parseInteger(value, '--ticks');
    }

    index += 1;
  }

  if (seed === undefined || ticks === undefined) {
    throw new Error(usage());
  }

  return { seed, ticks };
}

function formatDuration(milliseconds: number): string {
  if (milliseconds < 1_000) {
    return `${milliseconds.toFixed(1)} ms`;
  }

  return `${(milliseconds / 1_000).toFixed(2)} s`;
}

try {
  const options = parseArgs(process.argv.slice(2));

  // Wall-clock measurement is deliberately kept in this runner, outside packages/sim.
  const started = process.hrtime.bigint();
  const world = createWorld({ seed: options.seed });

  for (let tick = 0; tick < options.ticks; tick += 1) {
    step(world);
  }

  const durationMilliseconds = Number(process.hrtime.bigint() - started) / 1_000_000;
  const time = worldTimeAtTick(world.tick);

  console.log(`Final time: ${formatWorldTime(time)}`);
  console.log(`Cash: ${formatMoney(getCashBalance(world))}`);
  console.log(`State hash: ${hashWorld(world)}`);
  console.log(`Run duration: ${formatDuration(durationMilliseconds)}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
