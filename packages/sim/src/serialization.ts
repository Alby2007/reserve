import { LEDGER_TRANSACTION_HISTORY_LIMIT, SAVE_VERSION } from './constants.js';
import {
  ACCOUNT_IDS,
  type AccountType,
  type LedgerEntry,
  type LedgerTransaction,
} from './ledger.js';
import { isMoneyValue } from './money.js';
import type { FloorKind, StructureKind, Tile, World } from './world.js';

const ACCOUNT_TYPES = new Set<AccountType>(['asset', 'liability', 'equity', 'income', 'expense']);
const FLOOR_KINDS = new Set<FloorKind>(['ground', 'indoor']);
const STRUCTURE_KINDS = new Set<StructureKind>(['none', 'wall', 'door']);
const TRANSACTION_ID_PATTERN = /^tx-([1-9]\d*)$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fail(reason: string): never {
  throw new Error(`Invalid save: ${reason}`);
}

function requireSafeInteger(value: unknown, name: string, minimum = 0): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < minimum ||
    Object.is(value, -0)
  ) {
    fail(`${name} must be a safe integer greater than or equal to ${minimum}`);
  }

  return value;
}

function requireString(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    fail(`${name} must be a non-empty string`);
  }

  return value;
}

function parseTransactionNumber(id: string): number {
  const match = TRANSACTION_ID_PATTERN.exec(id);
  if (match === null) {
    fail(`transaction id must have the form tx-N: ${id}`);
  }

  const transactionNumber = Number(match[1]);
  if (!Number.isSafeInteger(transactionNumber)) {
    fail(`transaction id number must be a safe integer: ${id}`);
  }

  return transactionNumber;
}

function normalizeEntries(value: unknown): LedgerEntry[] {
  if (!Array.isArray(value) || value.length < 2) {
    fail('transaction entries must be an array of at least two entries');
  }

  const entries = value.map((entry): LedgerEntry => {
    if (!isRecord(entry)) {
      fail('transaction entry must be an object');
    }

    const accountId = requireString(entry['accountId'], 'transaction entry account id');
    if (!isMoneyValue(entry['amount'])) {
      fail('transaction entry amount must be a safe integer number of pence');
    }

    return { accountId, amount: entry['amount'] };
  });

  const sum = entries.reduce((total, entry) => total + BigInt(entry['amount']), 0n);
  if (sum !== 0n) {
    fail('transaction entries do not sum to zero');
  }

  return entries;
}

function normalizeWorld(value: unknown): World {
  if (!isRecord(value)) {
    fail('world must be an object');
  }

  const seed = requireSafeInteger(value['seed'], 'world seed', Number.MIN_SAFE_INTEGER);
  const tick = requireSafeInteger(value['tick'], 'world tick');

  if (!isRecord(value['prng'])) {
    fail('world prng must be an object');
  }

  const prngState = requireSafeInteger(value['prng']['state'], 'world prng state', 1);
  if (prngState > 0xffffffff) {
    fail('world prng state must fit in an unsigned 32-bit integer');
  }

  if (!isRecord(value['grid'])) {
    fail('world grid must be an object');
  }

  const gridWidth = requireSafeInteger(value['grid']['width'], 'grid width', 1);
  const gridHeight = requireSafeInteger(value['grid']['height'], 'grid height', 1);
  const gridArea = gridWidth * gridHeight;
  if (!Number.isSafeInteger(gridArea)) {
    fail('grid area must be a safe integer');
  }
  if (!Array.isArray(value['grid']['tiles']) || value['grid']['tiles'].length !== gridArea) {
    fail('grid tiles length must equal width times height');
  }

  const tiles = value['grid']['tiles'].map((tileValue, index): Tile => {
    if (!isRecord(tileValue)) {
      fail(`grid tile ${index} must be an object`);
    }

    if (
      typeof tileValue['floor'] !== 'string' ||
      !FLOOR_KINDS.has(tileValue['floor'] as FloorKind)
    ) {
      fail(`grid tile ${index} has an unknown floor`);
    }
    if (
      typeof tileValue['structure'] !== 'string' ||
      !STRUCTURE_KINDS.has(tileValue['structure'] as StructureKind)
    ) {
      fail(`grid tile ${index} has an unknown structure`);
    }
    if (!isMoneyValue(tileValue['bookValue']) || tileValue['bookValue'] < 0) {
      fail(`grid tile ${index} book value must be a non-negative safe integer`);
    }

    return {
      floor: tileValue['floor'] as FloorKind,
      structure: tileValue['structure'] as StructureKind,
      bookValue: tileValue['bookValue'],
    };
  });

  if (!isRecord(value['ledger'])) {
    fail('world ledger must be an object');
  }

  if (!isRecord(value['ledger']['accounts']) || !isRecord(value['ledger']['balances'])) {
    fail('ledger accounts and balances must be objects');
  }

  const accountEntries = Object.entries(value['ledger']['accounts']).map(([accountId, account]) => {
    if (!isRecord(account) || typeof account['type'] !== 'string') {
      fail(`ledger account ${accountId} must have a type`);
    }

    if (!ACCOUNT_TYPES.has(account['type'] as AccountType)) {
      fail(`ledger account ${accountId} has an unknown type`);
    }

    return [accountId, { type: account['type'] as AccountType }] as const;
  });

  const balanceEntries = Object.entries(value['ledger']['balances']).map(([accountId, balance]) => {
    if (!isMoneyValue(balance)) {
      fail(`ledger balance ${accountId} must be a safe integer number of pence`);
    }

    return [accountId, balance] as const;
  });

  const accountIds = new Set(accountEntries.map(([accountId]) => accountId));
  const balanceIds = new Set(balanceEntries.map(([accountId]) => accountId));
  if (accountIds.size !== balanceIds.size || ![...accountIds].every((id) => balanceIds.has(id))) {
    fail('ledger accounts and balances must have the same account ids');
  }

  const balanceSum = balanceEntries.reduce((total, [, balance]) => total + BigInt(balance), 0n);
  if (balanceSum !== 0n) {
    fail('ledger account balances do not sum to zero');
  }

  if (!Array.isArray(value['ledger']['transactions'])) {
    fail('ledger transactions must be an array');
  }

  if (value['ledger']['transactions'].length > LEDGER_TRANSACTION_HISTORY_LIMIT) {
    fail('ledger transaction history exceeds its cap');
  }

  const transactionIds = new Set<string>();
  let highestTransactionNumber = 0;
  const transactions = value['ledger']['transactions'].map((transaction): LedgerTransaction => {
    if (!isRecord(transaction)) {
      fail('ledger transaction must be an object');
    }

    const id = requireString(transaction['id'], 'transaction id');
    const transactionNumber = parseTransactionNumber(id);
    highestTransactionNumber = Math.max(highestTransactionNumber, transactionNumber);

    if (transactionIds.has(id)) {
      fail(`duplicate transaction id: ${id}`);
    }
    transactionIds.add(id);

    const transactionTick = requireSafeInteger(transaction['tick'], 'transaction tick');
    if (transactionTick > tick) {
      fail('transaction tick must not be after the world tick');
    }

    const description = requireString(transaction['description'], 'transaction description');
    const entries = normalizeEntries(transaction['entries']);

    for (const entry of entries) {
      if (!accountIds.has(entry['accountId'])) {
        fail(`transaction references unknown account: ${entry['accountId']}`);
      }
    }

    return { id, tick: transactionTick, description, entries };
  });

  const nextTransactionNumber = requireSafeInteger(
    value['ledger']['nextTransactionNumber'],
    'next transaction number',
    1,
  );
  if (nextTransactionNumber <= highestTransactionNumber) {
    fail('next transaction number must be greater than every stored transaction number');
  }

  const cashBalance = balanceEntries.find(([accountId]) => accountId === 'cash')?.[1];
  if (cashBalance === undefined || cashBalance < 0) {
    fail('cash balance must exist and must not be negative');
  }

  const premisesBalance = balanceEntries.find(
    ([accountId]) => accountId === ACCOUNT_IDS.premises,
  )?.[1];
  if (premisesBalance === undefined) {
    fail('premises balance must exist');
  }
  const tileBookSum = tiles.reduce((total, tile) => total + BigInt(tile['bookValue']), 0n);
  if (BigInt(premisesBalance) !== tileBookSum) {
    fail('premises balance does not equal the sum of tile book values');
  }

  return {
    seed,
    tick,
    prng: { state: prngState },
    grid: { width: gridWidth, height: gridHeight, tiles },
    ledger: {
      accounts: Object.fromEntries(accountEntries),
      balances: Object.fromEntries(balanceEntries),
      transactions,
      nextTransactionNumber,
    },
  };
}

export function serialise(world: World): string {
  const normalizedWorld = normalizeWorld(world);
  return JSON.stringify({ version: SAVE_VERSION, world: normalizedWorld });
}

export function deserialise(text: string): World {
  let parsed: unknown;

  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    fail('save text is not valid JSON');
  }

  if (!isRecord(parsed)) {
    fail('save must be an object');
  }

  if (parsed['version'] !== SAVE_VERSION) {
    fail(`unsupported save version: ${String(parsed['version'])}`);
  }

  return normalizeWorld(parsed['world']);
}
