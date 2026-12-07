import {
  STAFF_CANDIDATE_EXPIRY_DAYS,
  STAFF_CANDIDATE_SLOTS_PER_ROLE,
  STAFF_REFILL_AFTER_EXPIRY_DAYS,
  STAFF_REFILL_AFTER_EXPIRY_JITTER_DAYS,
  STAFF_REFILL_AFTER_HIRE_DAYS,
  STAFF_REFILL_AFTER_HIRE_JITTER_DAYS,
  STAFF_REFILL_AFTER_PASS_DAYS,
  STAFF_REFILL_AFTER_PASS_JITTER_DAYS,
} from './constants.js';
import type { Money } from './money.js';
import { createPrngState, nextPrng, type PrngState } from './prng.js';
import {
  drawStaffProfile,
  drawStaffRarity,
  STAFF_NAMES,
  staffWagePence,
  validateStaffProfile,
  type StaffProfile,
  type StaffRarity,
  type StaffRole,
} from './staffProfile.js';
import { worldTimeAtTick } from './time.js';

export interface StaffCandidate {
  id: string;
  role: StaffRole;
  name: string;
  /** Cosmetic portrait seed for Part 3. The simulation never interprets it. */
  look: number;
  rarity: StaffRarity;
  ratings: StaffProfile['ratings'];
  dailyWagePence: Money;
  arrivedDay: number;
  expiresDay: number;
}

export interface StaffCandidateSlot {
  candidate: StaffCandidate | null;
  refillDay: number | null;
}

export interface StaffPoolState {
  slots: Record<StaffRole, StaffCandidateSlot[]>;
  nextCandidateNumber: number;
  prng: PrngState;
}

export interface StaffCandidateReference {
  role: StaffRole;
  slotIndex: number;
  slot: StaffCandidateSlot;
  candidate: StaffCandidate;
}

interface StaffPoolWorld {
  branches: Array<{ staff: Array<{ name: string }> }>;
  staffPool: StaffPoolState;
}

const STAFF_ROLES: readonly StaffRole[] = ['teller', 'loan-officer'];
const STAFF_POOL_SEED_XOR = 0x51f15eed;

function drawInteger(prng: PrngState, min: number, maxInclusive: number): number {
  return min + Math.floor(nextPrng(prng) * (maxInclusive - min + 1));
}

function usedNames(world: StaffPoolWorld): Set<string> {
  const used = new Set<string>();
  for (const branch of world.branches) for (const staff of branch.staff) used.add(staff.name);
  for (const role of STAFF_ROLES) {
    for (const slot of world.staffPool.slots[role]) {
      if (slot.candidate !== null) used.add(slot.candidate.name);
    }
  }
  return used;
}

function drawName(prng: PrngState, used: ReadonlySet<string>): string {
  const unused = STAFF_NAMES.filter((name) => !used.has(name));
  const choices = unused.length > 0 ? unused : STAFF_NAMES;
  return choices[Math.floor(nextPrng(prng) * choices.length)] ?? STAFF_NAMES[0];
}

function generateCandidate(
  pool: StaffPoolState,
  role: StaffRole,
  day: number,
  used: ReadonlySet<string>,
): StaffCandidate {
  const rarity = drawStaffRarity(pool.prng);
  const profile = drawStaffProfile(pool.prng, role, rarity);
  const look = Math.floor(nextPrng(pool.prng) * 0x1_0000_0000);
  const name = drawName(pool.prng, used);
  const id = `candidate-${pool.nextCandidateNumber}`;
  pool.nextCandidateNumber += 1;
  return {
    id,
    role,
    name,
    look,
    rarity,
    ratings: profile.ratings,
    dailyWagePence: staffWagePence(role, profile),
    arrivedDay: day,
    expiresDay: day + STAFF_CANDIDATE_EXPIRY_DAYS,
  };
}

/** Initial pool: all slots filled without disturbing any legacy random stream. */
export function createStaffPoolState(seed: number): StaffPoolState {
  const pool: StaffPoolState = {
    slots: { teller: [], 'loan-officer': [] },
    nextCandidateNumber: 1,
    prng: createPrngState(seed ^ STAFF_POOL_SEED_XOR),
  };
  const shell: StaffPoolWorld = { branches: [], staffPool: pool };
  for (const role of STAFF_ROLES) {
    for (let index = 0; index < STAFF_CANDIDATE_SLOTS_PER_ROLE; index += 1) {
      const candidate = generateCandidate(pool, role, 1, usedNames(shell));
      pool.slots[role].push({ candidate, refillDay: null });
    }
  }
  return pool;
}

export function findStaffCandidate(
  pool: StaffPoolState,
  candidateId: string,
): StaffCandidateReference | undefined {
  for (const role of STAFF_ROLES) {
    for (let slotIndex = 0; slotIndex < pool.slots[role].length; slotIndex += 1) {
      const slot = pool.slots[role][slotIndex];
      if (slot?.candidate?.id === candidateId) {
        return { role, slotIndex, slot, candidate: slot.candidate };
      }
    }
  }
  return undefined;
}

export function candidateExpired(candidate: StaffCandidate, day: number): boolean {
  return day >= candidate.expiresDay;
}

function refillDelay(pool: StaffPoolState, base: number, jitterMax: number): number {
  return base + drawInteger(pool.prng, 0, jitterMax);
}

/** Vacate a candidate slot after hire, pass or expiry and draw that cause's refill day. */
export function vacateStaffCandidate(
  world: StaffPoolWorld,
  reference: StaffCandidateReference,
  cause: 'hire' | 'pass' | 'expiry',
  day: number,
): StaffCandidate {
  const base =
    cause === 'hire'
      ? STAFF_REFILL_AFTER_HIRE_DAYS
      : cause === 'pass'
        ? STAFF_REFILL_AFTER_PASS_DAYS
        : STAFF_REFILL_AFTER_EXPIRY_DAYS;
  const jitter =
    cause === 'hire'
      ? STAFF_REFILL_AFTER_HIRE_JITTER_DAYS
      : cause === 'pass'
        ? STAFF_REFILL_AFTER_PASS_JITTER_DAYS
        : STAFF_REFILL_AFTER_EXPIRY_JITTER_DAYS;
  const candidate = reference.slot.candidate;
  if (candidate === null) throw new Error('candidate slot is already empty');
  reference.slot.candidate = null;
  reference.slot.refillDay = day + refillDelay(world.staffPool, base, jitter);
  return candidate;
}

interface StaffPoolMidnightEvent {
  type: 'staff.candidate-left' | 'staff.candidate-arrived';
  tick: number;
  candidateId: string;
  name: string;
  role: StaffRole;
}

/** Midnight expiry/refill processing. Uses only the pool's own PRNG stream. The
 * structural event type is declared locally so this leaf module never joins a
 * dependency cycle through the central events union. */
export function processStaffPoolMidnight(
  world: StaffPoolWorld & { tick: number },
): StaffPoolMidnightEvent[] {
  const day = worldTimeAtTick(world.tick).day;
  const events: StaffPoolMidnightEvent[] = [];
  for (const role of STAFF_ROLES) {
    for (let slotIndex = 0; slotIndex < STAFF_CANDIDATE_SLOTS_PER_ROLE; slotIndex += 1) {
      const slot = world.staffPool.slots[role][slotIndex];
      if (slot === undefined) continue;
      if (slot.candidate !== null && candidateExpired(slot.candidate, day)) {
        const left = vacateStaffCandidate(
          world,
          { role, slotIndex, slot, candidate: slot.candidate },
          'expiry',
          day,
        );
        events.push({
          type: 'staff.candidate-left',
          tick: world.tick,
          candidateId: left.id,
          name: left.name,
          role,
        });
      }
      if (slot.candidate === null && slot.refillDay !== null && day >= slot.refillDay) {
        const candidate = generateCandidate(world.staffPool, role, day, usedNames(world));
        slot.candidate = candidate;
        slot.refillDay = null;
        events.push({
          type: 'staff.candidate-arrived',
          tick: world.tick,
          candidateId: candidate.id,
          name: candidate.name,
          role,
        });
      }
    }
  }
  return events;
}

function nonNegativeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

function positiveInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 1;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseCandidate(
  value: unknown,
  role: StaffRole,
  ids: Set<string>,
  fail: (reason: string) => never,
): StaffCandidate {
  if (!isRecord(value)) fail('staff candidate must be an object');
  const candidateRecord = value;
  const id = candidateRecord['id'];
  if (typeof id !== 'string') fail('staff candidate id must be a string');
  const match = /^candidate-([1-9]\d*)$/.exec(id);
  if (match === null || ids.has(id)) fail('staff candidate id is invalid or duplicate');
  ids.add(id);
  if (candidateRecord['role'] !== role) fail('staff candidate is in the wrong role slot');
  const name = candidateRecord['name'];
  if (typeof name !== 'string' || name.length === 0) fail('staff candidate name must be non-empty');
  const look = candidateRecord['look'];
  if (!nonNegativeInteger(look)) fail('staff candidate look is invalid');
  const validation = validateStaffProfile(role, {
    rarity: candidateRecord['rarity'],
    ratings: candidateRecord['ratings'],
  });
  if (!validation.ok) fail(`staff candidate ${validation.reason}`);
  const wage = candidateRecord['dailyWagePence'];
  if (!nonNegativeInteger(wage)) fail('staff candidate wage is invalid');
  const arrivedDay = candidateRecord['arrivedDay'];
  const expiresDay = candidateRecord['expiresDay'];
  if (!positiveInteger(arrivedDay) || !positiveInteger(expiresDay) || expiresDay <= arrivedDay) {
    fail('staff candidate arrival/expiry days are invalid');
  }
  return {
    id,
    role,
    name,
    look,
    rarity: validation.profile.rarity,
    ratings: validation.profile.ratings,
    dailyWagePence: wage as Money,
    arrivedDay,
    expiresDay,
  };
}

/** Strict structural validation used by save loading. Returns copies, never aliases. */
export function validateStaffPoolState(
  value: unknown,
): { ok: true; pool: StaffPoolState } | { ok: false; reason: string } {
  let reason = 'invalid staff pool';
  const fail = (message: string): never => {
    reason = message;
    throw new Error(message);
  };
  try {
    if (!isRecord(value)) fail('staff pool must be an object');
    const poolRecord = value as Record<string, unknown>;
    if (!isRecord(poolRecord['slots'])) fail('staff pool slots must be an object');
    if (!isRecord(poolRecord['prng'])) fail('staff pool prng must be an object');
    const prngState = (poolRecord['prng'] as Record<string, unknown>)['state'];
    if (!positiveInteger(prngState) || prngState > 0xffffffff) {
      fail('staff pool prng state is out of range');
    }
    const nextCandidateNumber = poolRecord['nextCandidateNumber'];
    if (!positiveInteger(nextCandidateNumber)) fail('next candidate number must be positive');
    const slotsValue = poolRecord['slots'] as Record<string, unknown>;
    const slots = {} as Record<StaffRole, StaffCandidateSlot[]>;
    const ids = new Set<string>();
    let highest = 0;
    for (const role of STAFF_ROLES) {
      const roleSlots = slotsValue[role];
      if (!Array.isArray(roleSlots) || roleSlots.length !== STAFF_CANDIDATE_SLOTS_PER_ROLE) {
        fail(`${role} staff pool must have exactly three slots`);
      }
      slots[role] = (roleSlots as unknown[]).map((slotValue): StaffCandidateSlot => {
        if (!isRecord(slotValue)) fail('staff pool slot must be an object');
        const slotRecord = slotValue as Record<string, unknown>;
        const candidateValue = slotRecord['candidate'];
        const refillDay = slotRecord['refillDay'];
        if ((candidateValue === null) === (refillDay === null)) {
          fail('staff pool slot must contain either a candidate or a refill day');
        }
        if (candidateValue === null) {
          if (!positiveInteger(refillDay)) fail('staff pool refill day is invalid');
          return { candidate: null, refillDay: refillDay as number };
        }
        const candidate = parseCandidate(candidateValue, role, ids, fail);
        highest = Math.max(highest, Number(idNumber(candidate.id)));
        return { candidate, refillDay: null };
      });
    }
    if ((nextCandidateNumber as number) <= highest)
      fail('next candidate number does not exceed existing ids');
    return {
      ok: true,
      pool: {
        slots,
        nextCandidateNumber: nextCandidateNumber as number,
        prng: { state: prngState as number },
      },
    };
  } catch {
    return { ok: false, reason };
  }
}

function idNumber(id: string): number {
  return Number(id.split('-')[1] ?? 0);
}
