import {
  DEFAULT_PLOT_HEIGHT,
  DEFAULT_PLOT_WIDTH,
  DEFAULT_STARTING_CASH_PENCE,
} from './constants.js';
import { ACCOUNT_IDS, createInitialLedger, postTransaction, type LedgerState } from './ledger.js';
import { toMoney, type Money } from './money.js';
import { createPrngState, type PrngState } from './prng.js';

export type FloorKind = 'ground' | 'indoor';
export type StructureKind = 'none' | 'wall' | 'door';

export interface Tile {
  floor: FloorKind;
  structure: StructureKind;
  bookValue: Money;
}

export interface GridState {
  width: number;
  height: number;
  tiles: Tile[];
}

export interface WorldConfig {
  seed: number;
  startingCash?: number;
  width?: number;
  height?: number;
}

export interface World {
  seed: number;
  tick: number;
  prng: PrngState;
  grid: GridState;
  ledger: LedgerState;
}

function requireDimension(value: number, name: string): number {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive safe integer`);
  }

  return value;
}

function createTile(): Tile {
  return { floor: 'ground', structure: 'none', bookValue: toMoney(0) };
}

export function createWorld(config: WorldConfig): World {
  if (!Number.isSafeInteger(config.seed)) {
    throw new Error('World seed must be a safe integer');
  }

  const width = requireDimension(config.width ?? DEFAULT_PLOT_WIDTH, 'Plot width');
  const height = requireDimension(config.height ?? DEFAULT_PLOT_HEIGHT, 'Plot height');
  if (!Number.isSafeInteger(width * height)) {
    throw new Error('Plot area must be a safe integer');
  }

  const startingCash = toMoney(config.startingCash ?? DEFAULT_STARTING_CASH_PENCE);
  if (startingCash < 0) {
    throw new Error('Starting cash must not be negative');
  }

  const ledger = createInitialLedger();
  const openingCapital = postTransaction(ledger, 0, 'Opening capital', [
    { accountId: ACCOUNT_IDS.cash, amount: startingCash },
    { accountId: ACCOUNT_IDS.shareCapital, amount: toMoney(0 - startingCash) },
  ]);

  if (!openingCapital.ok) {
    throw new Error(`Could not post opening capital: ${openingCapital.reason}`);
  }

  return {
    seed: config.seed,
    tick: 0,
    prng: createPrngState(config.seed),
    grid: {
      width,
      height,
      tiles: Array.from({ length: width * height }, createTile),
    },
    ledger,
  };
}

export function getCashBalance(world: World): Money {
  return world.ledger.balances[ACCOUNT_IDS.cash] ?? toMoney(0);
}
