import {
  LOAN_OFFICER_DAILY_WAGE_PENCE,
  STAFF_RARITY_MEAN_RATING_BANDS,
  STAFF_RARITY_WEIGHT_BPS,
  TELLER_DAILY_WAGE_PENCE,
} from './constants.js';
import { toMoney, type Money } from './money.js';
import { nextPrng, type PrngState } from './prng.js';
export type StaffRole = 'teller' | 'loan-officer';

export type StaffRarity = 'common' | 'skilled' | 'rare' | 'legendary';

export interface TellerRatings {
  speed: number;
  friendliness: number;
}

export interface LoanOfficerRatings {
  accuracy: number;
  speed: number;
}

export type StaffRatings = TellerRatings | LoanOfficerRatings;

export interface StaffProfile {
  rarity: StaffRarity;
  ratings: StaffRatings;
}

const RARITIES: readonly StaffRarity[] = ['common', 'skilled', 'rare', 'legendary'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validRating(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= 100;
}

/** Baseline exactly reproduces the pre-quality staff behaviour and wages. */
export function baselineStaffProfile(role: StaffRole): StaffProfile {
  return {
    rarity: 'common',
    ratings: role === 'teller' ? { speed: 50, friendliness: 50 } : { accuracy: 50, speed: 50 },
  };
}

/** Validate a command-supplied profile without mutating or aliasing it. The
 * rating object must contain exactly the two stats meaningful for the role. */
export function validateStaffProfile(
  role: StaffRole,
  value: unknown,
): { ok: true; profile: StaffProfile } | { ok: false; reason: string } {
  if (!isRecord(value)) return { ok: false, reason: 'staff profile must be an object' };
  const rarity = value['rarity'];
  if (typeof rarity !== 'string' || !RARITIES.includes(rarity as StaffRarity)) {
    return { ok: false, reason: 'staff rarity must be common, skilled, rare or legendary' };
  }
  const ratings = value['ratings'];
  if (!isRecord(ratings)) return { ok: false, reason: 'staff profile ratings must be an object' };
  const required = role === 'teller' ? ['speed', 'friendliness'] : ['accuracy', 'speed'];
  const keys = Object.keys(ratings).sort();
  if (keys.join(',') !== [...required].sort().join(',')) {
    return {
      ok: false,
      reason: `${role} profile ratings must be exactly ${required.join(' and ')}`,
    };
  }
  for (const key of required) {
    if (!validRating(ratings[key])) {
      return { ok: false, reason: `staff ${key} rating must be an integer from 0 to 100` };
    }
  }
  const profileRatings =
    role === 'teller'
      ? { speed: ratings['speed'] as number, friendliness: ratings['friendliness'] as number }
      : { accuracy: ratings['accuracy'] as number, speed: ratings['speed'] as number };
  return {
    ok: true,
    profile: { rarity: rarity as StaffRarity, ratings: profileRatings },
  };
}

function drawInteger(prng: PrngState, min: number, maxInclusive: number): number {
  return min + Math.floor(nextPrng(prng) * (maxInclusive - min + 1));
}

/** Future candidate-pool rarity draw. Not called by live gameplay in part 1. */
export function drawStaffRarity(prng: PrngState): StaffRarity {
  const draw = Math.floor(nextPrng(prng) * 10_000);
  let cumulative = 0;
  for (const rarity of RARITIES) {
    cumulative += STAFF_RARITY_WEIGHT_BPS[rarity];
    if (draw < cumulative) return rarity;
  }
  return 'legendary';
}

/** Future candidate-pool profile draw. It consumes exactly two draws: mean
 * budget m, then split d. stat A is accuracy/speed for officer/teller and
 * stat B is speed/friendliness respectively; A=m+d and B=m-d, conserving 2m. */
export function drawStaffProfile(
  prng: PrngState,
  role: StaffRole,
  rarity: StaffRarity,
): StaffProfile {
  const band = STAFF_RARITY_MEAN_RATING_BANDS[rarity];
  const mean = drawInteger(prng, band[0], band[1]);
  const spread = Math.min(20, mean, 100 - mean);
  const difference = drawInteger(prng, -spread, spread);
  const first = mean + difference;
  const second = mean - difference;
  return {
    rarity,
    ratings:
      role === 'teller'
        ? { speed: first, friendliness: second }
        : { accuracy: first, speed: second },
  };
}

/** PROVISIONAL wage curve, deliberately not calibrated: average rating 50 is
 * the legacy wage exactly. Part 1 measures value; a later PR decides the real
 * curve. Hired staff store the resulting wage so retunes never rewrite pay. */
export function staffWagePence(role: StaffRole, profile: StaffProfile): Money {
  const average =
    'accuracy' in profile.ratings
      ? (profile.ratings.accuracy + profile.ratings.speed) / 2
      : (profile.ratings.speed + profile.ratings.friendliness) / 2;
  const base = role === 'teller' ? TELLER_DAILY_WAGE_PENCE : LOAN_OFFICER_DAILY_WAGE_PENCE;
  return toMoney(Math.round((base * (50 + average)) / 100));
}

/** Piecewise-linear correct-assessment probability in integer basis points:
 * 0→40%, 50→60%, 100→90%. */
export function assessmentCorrectBps(accuracy: number): number {
  return accuracy <= 50 ? 4_000 + accuracy * 40 : 6_000 + (accuracy - 50) * 60;
}

/** Linear duration multiplier in basis points: 0→140%, 50→100%, 100→60%. */
export function staffSpeedMultiplierBps(speed: number): number {
  return 14_000 - speed * 80;
}

/** Scale a deterministic duration in integer arithmetic, preserving the input
 * exactly at multiplier 10,000bps and never producing zero-length service. */
export function scaleStaffDurationTicks(baseTicks: number, speed: number): number {
  return Math.max(1, Math.floor((baseTicks * staffSpeedMultiplierBps(speed)) / 10_000));
}

/** Piecewise-linear patience multiplier in basis points: 0→80%, 50→100%,
 * 100→130%. */
export function friendlinessMultiplierBps(friendliness: number): number {
  return friendliness <= 50 ? 8_000 + friendliness * 40 : 10_000 + (friendliness - 50) * 60;
}

/** Scale a patience budget in integer arithmetic. At 10,000bps this returns
 * the unchanged budget; otherwise partial ticks are floored, with one tick as
 * the minimum possible budget. */
export function scalePatienceTicks(baseTicks: number, friendliness: number): number {
  return Math.max(1, Math.floor((baseTicks * friendlinessMultiplierBps(friendliness)) / 10_000));
}
