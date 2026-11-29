import { DEFAULT_STARTING_CASH_PENCE } from './constants.js';
import { ACCOUNT_IDS, createInitialLedger, postTransaction, type LedgerState } from './ledger.js';
import { toMoney, type Money } from './money.js';
import { createPrngState, type PrngState } from './prng.js';

export interface WorldConfig {
  seed: number;
  startingCash?: number;
}

export interface World {
  seed: number;
  tick: number;
  prng: PrngState;
  ledger: LedgerState;
}

export function createWorld(config: WorldConfig): World {
  if (!Number.isSafeInteger(config.seed)) {
    throw new Error('World seed must be a safe integer');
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
    ledger,
  };
}

export function getCashBalance(world: World): Money {
  return world.ledger.balances[ACCOUNT_IDS.cash] ?? toMoney(0);
}
