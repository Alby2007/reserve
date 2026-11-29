export const MINUTES_PER_TICK = 1;
export const TICKS_PER_SECOND_AT_1X = 5;
export const FIXED_TIMESTEP_MS = 1_000 / TICKS_PER_SECOND_AT_1X;
export const MAX_CATCH_UP_TICKS = 50;

export const GAME_SPEEDS = [0, 1, 2, 4] as const;
export type GameSpeed = (typeof GAME_SPEEDS)[number];

export const START_OF_DAY_MINUTES = 8 * 60;
export const MINUTES_PER_HOUR = 60;
export const HOURS_PER_DAY = 24;
export const MINUTES_PER_DAY = MINUTES_PER_HOUR * HOURS_PER_DAY;

export const DEFAULT_STARTING_CASH_PENCE = 10_000_000;
export const LEDGER_TRANSACTION_HISTORY_LIMIT = 1_000;
export const SAVE_VERSION = 4;

export const DEFAULT_PLOT_WIDTH = 40;
export const DEFAULT_PLOT_HEIGHT = 30;
export const FLOOR_COST_PENCE = 20_000;
export const WALL_COST_PENCE = 50_000;
export const DOOR_COST_PREMIUM_PENCE = 150_000;

export const VAULT_DOOR_COST_PREMIUM_PENCE = 1_000_000;
export const TELLER_COUNTER_COST_PENCE = 200_000;
export const CHAIR_COST_PENCE = 15_000;
export const DESK_COST_PENCE = 60_000;
export const FILING_CABINET_COST_PENCE = 40_000;
export const SAFE_COST_PENCE = 800_000;
export const VAULT_CAPACITY_PER_SAFE_PENCE = 10_000_000;

export const TELLER_DAILY_WAGE_PENCE = 8_000;
export const SHIFT_START_MINUTE = 8 * 60 + 30;
export const SHIFT_END_MINUTE = 17 * 60;
export const EXIT_TIMEOUT_TICKS = 30;
