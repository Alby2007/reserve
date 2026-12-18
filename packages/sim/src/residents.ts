/**
 * The town register: Ashcombe as a list of real people. Every resident has a
 * permanent identity, a livelihood, the hidden traits lending reads
 * (creditworthiness, means, rate tolerance), a memory of everything this bank
 * ever assessed or lent them, and exactly one bank — you or Castlegate, never
 * both, never neither. Savers are residents who switched; borrowers are
 * residents with the hidden would-ever-borrow flag; the same person can be
 * both, and the bank recognises them when they walk in.
 *
 * This module owns the register itself: generation, the unique-name rule,
 * arrivals, the would-borrow flag lifecycle and the market reads. The pure
 * credit primitives — the interview noise, the memory window, the cooling-off
 * arithmetic — stay in borrowers.ts and operate on the credit-record shape
 * the resident satisfies structurally.
 */
import {
  BORROWER_DAILY_REFRESH_CHANCE,
  BORROWER_DEFAULTER_COOLING_OFF_DAYS,
  BORROWER_POOL_MAX,
  BORROWER_POOL_SIZE,
  BORROWER_REFRESH_CHANCE_CAP,
  STARTING_TRUST,
} from './constants.js';
import { oneClockEconomy, ONE_CLOCK_LEVERS } from './oneClock.js';
import { localEconomyBorrowerGrowthFactor, type LocalEconomyCondition } from './localEconomy.js';
import { trustAppealFactor } from './trust.js';
import { TOWN_LIVELIHOOD_MIXES, type LivelihoodMix } from './livelihoods.js';
import { drawPerson, type Person, type Personality } from './people.js';
import { nextPrng, type PrngState } from './prng.js';
import {
  BORROWER_PERSON_WEIGHTS,
  drawCreditworthiness,
  drawMeans,
  drawRateThresholdBps,
  effectiveRateThresholdBps,
  repaymentCoolingOffDays,
  type CreditAssessment,
  type CreditOutcome,
  type LoanRatesBps,
  type LoanRisk,
} from './borrowers.js';
import { worldTimeAtTick } from './time.js';

/** Who a resident banks with. Everyone banks with exactly one, always. */
export type ResidentBank = 'you' | 'castlegate';

/**
 * One person in town. The hidden traits are drawn once at creation and fixed
 * for life, exactly as the retired borrower pool drew them; they are never
 * displayed. Credit memory is permanent: every interview assessment and every
 * completed loan outcome, dated. The bank field is the whole of the loyalty
 * state — switching to you is opening a first account, and going back is
 * closing the last one.
 */
export interface Resident {
  id: string;
  person: Person;
  /** Raw hidden rate tolerance before the creditworthiness shift, drawn as
   *  the pool drew it. Never displayed. */
  rateThresholdBps: number;
  /** Hidden persistent creditworthiness, drawn once, fixed for life. */
  creditworthiness: LoanRisk;
  /** Hidden recoverable wealth in [0,1]. Never displayed. */
  means: number;
  /** Hidden flag: would this person ever consider a loan at all. About one in
   *  seven townsfolk — the calibration the retired 300-strong pool embodied. */
  wouldEverBorrow: boolean;
  bank: ResidentBank;
  /** Credit memory: every interview assessment, dated and tagged with the
   *  bank whose file it sits in. Banks don't forget — and never share: your
   *  underwriting reads only your entries, Castlegate's only its own. */
  assessments: CreditAssessment[];
  /** Credit memory: every completed loan outcome, dated and lender-tagged.
   *  A default recorded against one bank binds that bank forever (the
   *  strictness override derives from these entries); the other bank never
   *  learns of it. The resident's own cooling-off counts both banks'
   *  outcomes, because the borrower knows their whole history. */
  creditOutcomes: CreditOutcome[];
  coolingUntilDay: number | null;
  /** The most recent loan setback — which bank turned this resident down on
   *  risk or quoted a rate they refused — or null. Consumed by the next
   *  application, when the resident may try the other bank instead. */
  lastLoanSetback: { day: number; lender: ResidentBank } | null;
}

/**
 * Town demography, keyed by town id like the livelihood mix: how many people
 * the town starts with, the most it will hold, how often newcomers arrive and
 * the share of people who would ever consider a loan. Only Ashcombe is
 * playable; a new town is a data change here.
 */
export interface TownDemography {
  startResidents: number;
  capResidents: number;
  /** Mean days between newcomer arrivals — arrivals are a nightly chance of
   *  one in this many, so the spacing is irregular rather than metronomic. */
  arrivalEveryDays: number;
  /** The share of residents drawing the would-ever-borrow flag at creation,
   *  calibrated so the starting count matches the retired pool of 300. */
  wouldBorrowShare: number;
}

export const TOWN_DEMOGRAPHY: Record<'ashcombe', TownDemography> = {
  ashcombe: {
    startResidents: 2_000,
    capResidents: 2_500,
    arrivalEveryDays: 3,
    wouldBorrowShare: BORROWER_POOL_SIZE / 2_000,
  },
};

/**
 * Personality mix of the general population — the same base weights the
 * joiner and borrower draws apply before price tilts them, so neither stream
 * of newcomers is pre-filtered.
 */
export const POPULATION_PERSON_WEIGHTS = {
  ordinary: 60,
  loyal: 10,
  bargain: 10,
  impatient: 10,
  worrier: 10,
} as const;

/**
 * A person draw whose full name is not already taken. Names are the town's
 * one piece of identity the player reads, and two George Parkers opening and
 * closing accounts on one day read as a bug even when they are honestly
 * drawn: redraw until the pair is unused. With 4,851 combinations against a
 * 2,500-person cap the loop always terminates; the redraw count is part of
 * the seeded stream, so identical seeds still produce identical towns.
 */
export function drawUniquePerson(
  prng: PrngState,
  weights: Readonly<Record<Personality, number>>,
  livelihoodPrng: PrngState,
  livelihoodMix: LivelihoodMix,
  usedNames: ReadonlySet<string>,
): Person {
  for (let attempt = 0; attempt < 10_000; attempt += 1) {
    const person = drawPerson(prng, weights, livelihoodPrng, livelihoodMix);
    if (!usedNames.has(person.name)) return person;
  }
  throw new Error('town register: no unused names remain');
}

function drawResident(
  prng: PrngState,
  creditPrng: PrngState,
  livelihoodPrng: PrngState,
  livelihoodMix: LivelihoodMix,
  borrowShare: number,
  usedNames: ReadonlySet<string>,
  nextNumber: number,
): Resident {
  const person = drawUniquePerson(
    prng,
    POPULATION_PERSON_WEIGHTS,
    livelihoodPrng,
    livelihoodMix,
    usedNames,
  );
  const rateThresholdBps = drawRateThresholdBps(prng);
  const creditworthiness = drawCreditworthiness(prng);
  return {
    id: `resident-${nextNumber}`,
    person,
    rateThresholdBps,
    creditworthiness,
    means: drawMeans(creditPrng, creditworthiness),
    wouldEverBorrow:
      nextPrng(prng) < borrowShare * (oneClockEconomy() ? ONE_CLOCK_LEVERS.borrowShareScale : 1),
    bank: 'castlegate',
    assessments: [],
    creditOutcomes: [],
    coolingUntilDay: null,
    lastLoanSetback: null,
  };
}

/**
 * The starting register: a town full of people, all banking with Castlegate
 * because the player's bank has just opened. Draw order is fixed so identical
 * seeds produce identical towns.
 */
export function generateInitialResidents(
  prng: PrngState,
  creditPrng: PrngState,
  livelihoodPrng: PrngState,
  townId: 'ashcombe',
): { residents: Resident[]; nextResidentNumber: number } {
  const demography = TOWN_DEMOGRAPHY[townId];
  const mix = TOWN_LIVELIHOOD_MIXES[townId];
  const usedNames = new Set<string>();
  const residents: Resident[] = [];
  for (let index = 0; index < demography.startResidents; index += 1) {
    const resident = drawResident(
      prng,
      creditPrng,
      livelihoodPrng,
      mix,
      demography.wouldBorrowShare,
      usedNames,
      index + 1,
    );
    usedNames.add(resident.person.name);
    residents.push(resident);
  }
  return { residents, nextResidentNumber: demography.startResidents + 1 };
}

/** The uniqueness invariant the draw enforces and save validation checks. */
export function residentNamesAreUnique(residents: readonly Resident[]): boolean {
  const seen = new Set<string>();
  for (const resident of residents) {
    if (seen.has(resident.person.name)) return false;
    seen.add(resident.person.name);
  }
  return true;
}

/** The structural slice of world state the register reads. World satisfies
 *  it structurally; the leaf module never imports world.js. */
export interface ResidentWorldView {
  tick: number;
  loanRatesBps: LoanRatesBps;
  loans: readonly { borrowerId: string | null }[];
  town: {
    id: 'ashcombe';
    residents: Resident[];
    rivalLoanRatesBps: { low: number; medium: number };
    rival: { loans: readonly { borrowerId: string }[] };
  };
}

export function findResident(residents: readonly Resident[], id: string): Resident | undefined {
  return residents.find((candidate) => candidate.id === id);
}

function activeLoanBorrowerIds(world: ResidentWorldView): Set<string> {
  const ids = new Set<string>();
  for (const loan of world.loans) {
    if (loan.borrowerId !== null) ids.add(loan.borrowerId);
  }
  for (const loan of world.town.rival.loans) {
    ids.add(loan.borrowerId);
  }
  return ids;
}

/**
 * A resident is in the loan market when they would ever borrow at all, hold
 * no active loan at either bank, have finished any cooling-off, and the
 * cheapest advertised lowest-band rate in town is at or below their
 * effective hidden threshold. With two lenders the activation price is the
 * cheaper of the two advertised figures: borrowing is worth considering when
 * either bank prices within reach. Which bank they use for their savings is
 * irrelevant to being in the market at all — the home bank only tilts which
 * lender they choose. Defaulters re-enter on the same terms once their long
 * cooling-off elapses.
 */
export function isResidentInMarket(
  world: ResidentWorldView,
  resident: Resident,
  loanedIds: ReadonlySet<string>,
): boolean {
  if (!resident.wouldEverBorrow) return false;
  if (loanedIds.has(resident.id)) return false;
  const day = worldTimeAtTick(world.tick).day;
  if (resident.coolingUntilDay !== null && resident.coolingUntilDay > day) return false;
  const cheapestAdvertisedBps = Math.min(world.loanRatesBps.low, world.town.rivalLoanRatesBps.low);
  return (
    cheapestAdvertisedBps <=
    effectiveRateThresholdBps(resident.creditworthiness, resident.rateThresholdBps)
  );
}

export function getInMarketResidents(world: ResidentWorldView): Resident[] {
  const loanedIds = activeLoanBorrowerIds(world);
  return world.town.residents.filter((resident) => isResidentInMarket(world, resident, loanedIds));
}

/** Count of residents in the market at the current rate — the honest
 *  replacement for the old noiseless demand multiplier in the UI snapshot. */
export function countInMarketResidents(world: ResidentWorldView): number {
  return getInMarketResidents(world).length;
}

/** Record the interview assessment in the resident's credit memory, dated
 *  and filed under the assessing bank. The lender tag is what keeps the two
 *  banks' records separate: each bank's memory reads filter to its own. */
export function noteAssessed(
  world: { tick: number; town: { residents: Resident[] } },
  borrowerId: string | null,
  risk: LoanRisk,
  lender: ResidentBank = 'you',
): void {
  if (borrowerId === null) return;
  const resident = findResident(world.town.residents, borrowerId);
  if (resident === undefined) return;
  resident.assessments.push({ day: worldTimeAtTick(world.tick).day, risk, lender });
}

/** Release bookkeeping when a loan repays: the outcome enters credit memory
 *  and the resident cools off, then returns to the market. The count passed
 *  to the cooling-off arithmetic includes the outcome recorded just above,
 *  and the economy condition is the one in force on this repayment day. */
export function noteLoanRepaid(
  world: {
    tick: number;
    town: { residents: Resident[] };
    localEconomy: { condition: LocalEconomyCondition };
  },
  borrowerId: string | null,
  lender: ResidentBank = 'you',
): void {
  if (borrowerId === null) return;
  const resident = findResident(world.town.residents, borrowerId);
  if (resident === undefined) return;
  const day = worldTimeAtTick(world.tick).day;
  resident.creditOutcomes.push({ day, outcome: 'repaid', lender });
  const repaidCount = resident.creditOutcomes.filter((entry) => entry.outcome === 'repaid').length;
  resident.coolingUntilDay =
    day +
    repaymentCoolingOffDays(resident.person.personality, repaidCount, world.localEconomy.condition);
}

/** Default is a long absence, not an exit: the outcome enters credit memory
 *  under the lending bank — the strictness override derives from these
 *  entries, so the default binds the bank it happened at and stays invisible
 *  to the other — and the resident re-enters the market after the defaulter
 *  cooling-off. */
export function noteLoanDefaulted(
  world: { tick: number; town: { residents: Resident[] } },
  borrowerId: string | null,
  lender: ResidentBank = 'you',
): void {
  if (borrowerId === null) return;
  const resident = findResident(world.town.residents, borrowerId);
  if (resident === undefined) return;
  const day = worldTimeAtTick(world.tick).day;
  resident.creditOutcomes.push({ day, outcome: 'defaulted', lender });
  resident.coolingUntilDay = day + BORROWER_DEFAULTER_COOLING_OFF_DAYS;
}

/**
 * The daily probability that one more resident gains the would-borrow flag:
 * the base rate scaled by the trust the bank has earned (exactly 1.0 at the
 * starting trust) and by the town economy, hard-capped so demand never
 * becomes near-certain. Pure and draw-free.
 */
export function borrowFlagGrowthChance(trust: number, condition: LocalEconomyCondition): number {
  const trustFactor = trustAppealFactor(trust) / trustAppealFactor(STARTING_TRUST);
  return Math.min(
    BORROWER_REFRESH_CHANCE_CAP,
    Math.max(
      0,
      BORROWER_DAILY_REFRESH_CHANCE * trustFactor * localEconomyBorrowerGrowthFactor(condition),
    ),
  );
}

/**
 * Midnight population processing: residents who would never borrow come to
 * consider it, at the rate and to the ceiling the retired pool grew by. The
 * cap reads the count of flag-holders, so demand stays finite exactly as the
 * pool ceiling kept it finite. Exactly one generator draw per midnight in
 * the same position as before — consumed even when the count is at the
 * ceiling, so the draw stream never depends on it — plus, when someone gains
 * the flag, one more draw for the weighted pick of who.
 */
/** Rewrites the town's borrower-flag mirror: the register positions of every
 * flagged resident, ascending. Called wherever a flag can change — initial
 * generation, the nightly growth and arrivals — so the per-tick demand loop
 * never scans the whole register. Pure bookkeeping; consumes no draws. */
export function refreshBorrowerFlaggedPositions(town: {
  residents: Resident[];
  borrowerFlaggedPositions?: number[];
}): void {
  town.borrowerFlaggedPositions = town.residents.flatMap((resident, index) =>
    resident.wouldEverBorrow ? [index] : [],
  );
}

export function processBorrowFlagMidnight(world: {
  prng: PrngState;
  town: { residents: Resident[]; borrowerFlaggedPositions?: number[]; trust: number };
  localEconomy: { condition: LocalEconomyCondition };
}): void {
  const chance = borrowFlagGrowthChance(world.town.trust, world.localEconomy.condition);
  if (nextPrng(world.prng) >= chance) return;
  if (
    world.town.residents.filter((resident) => resident.wouldEverBorrow).length >= BORROWER_POOL_MAX
  )
    return;
  const candidates = world.town.residents.filter((resident) => !resident.wouldEverBorrow);
  if (candidates.length === 0) return;
  const weights = candidates.map(
    (resident) => BORROWER_PERSON_WEIGHTS[resident.person.personality],
  );
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let draw = nextPrng(world.prng) * total;
  for (let index = 0; index < candidates.length; index += 1) {
    draw -= weights[index] ?? 0;
    if (draw < 0) {
      const chosen = candidates[index];
      if (chosen !== undefined) {
        chosen.wouldEverBorrow = true;
        refreshBorrowerFlaggedPositions(world.town);
      }
      return;
    }
  }
}

/** Count of residents banking with each bank — display and validation both
 *  read this, so the two never disagree about the arithmetic. */
export function countByBank(residents: readonly Resident[]): { you: number; castlegate: number } {
  let you = 0;
  for (const resident of residents) {
    if (resident.bank === 'you') you += 1;
  }
  return { you, castlegate: residents.length - you };
}

/**
 * The chance a newcomer picks your bank over Castlegate: the same comparison
 * of appeals a joiner faces, folded into one draw. Castlegate is the parity
 * baseline — its appeal is exactly 1 — so the honest head-to-head is your
 * appeal against one unit of theirs: appeal / (appeal + 1). At parity that is
 * a coin flip; a bank twice as attractive takes two thirds of newcomers.
 * Pure and draw-free — the caller passes the appeal in force at the arrival
 * moment.
 */
export function newcomerPicksYouChance(appeal: number): number {
  return appeal / (appeal + 1);
}

/**
 * One newcomer draws their whole person from the arrival stream — identity,
 * livelihood, hidden traits and flag all come out of the dedicated generator,
 * so an arrival never reshuffles any other randomness in the game. The draws
 * are the same functions the starting register used; only the stream differs.
 */
function drawArrivingResident(
  arrivalPrng: PrngState,
  livelihoodMix: LivelihoodMix,
  borrowShare: number,
  usedNames: ReadonlySet<string>,
  nextNumber: number,
): Resident {
  const person = drawUniquePerson(
    arrivalPrng,
    POPULATION_PERSON_WEIGHTS,
    arrivalPrng,
    livelihoodMix,
    usedNames,
  );
  const rateThresholdBps = drawRateThresholdBps(arrivalPrng);
  const creditworthiness = drawCreditworthiness(arrivalPrng);
  return {
    id: `resident-${nextNumber}`,
    person,
    rateThresholdBps,
    creditworthiness,
    means: drawMeans(arrivalPrng, creditworthiness),
    wouldEverBorrow:
      nextPrng(arrivalPrng) <
      borrowShare * (oneClockEconomy() ? ONE_CLOCK_LEVERS.borrowShareScale : 1),
    bank: 'castlegate',
    assessments: [],
    creditOutcomes: [],
    coolingUntilDay: null,
    lastLoanSetback: null,
  };
}

export interface ArrivalOutcome {
  resident: Resident;
  /** True when the newcomer picked your bank at the arrival moment: the
   *  caller schedules their first account-opening visit. They still arrive
   *  banking with Castlegate — nobody banks with you before their first
   *  account opens, and if the visit never happens the choice lapses. */
  pickedYou: boolean;
}

/**
 * Midnight arrival processing: at most one newcomer a night, a one-in-N
 * chance where N is the town's arrival spacing, never above the town cap.
 * Every draw — the chance, the person, the traits, the bank choice — comes
 * from the dedicated arrival stream in a fixed order, so nothing else's
 * randomness changes because of them. Returns the newcomer and their choice
 * so the midnight orchestrator can schedule the account-opening visit;
 * nobody moves away, so there is no departure side. Every arrival banks
 * with Castlegate at first: the switch to your bank happens when the first
 * account opens, the same as every other joiner.
 */
export function processResidentArrivalsMidnight(
  world: {
    arrivalPrng: PrngState;
    nextResidentNumber: number;
    town: {
      id: 'ashcombe';
      residents: Resident[];
      borrowerFlaggedPositions?: number[];
      population: number;
    };
  },
  appeal: number,
): ArrivalOutcome | null {
  const demography = TOWN_DEMOGRAPHY[world.town.id];
  if (nextPrng(world.arrivalPrng) >= 1 / demography.arrivalEveryDays) return null;
  if (world.town.residents.length >= demography.capResidents) return null;
  const usedNames = new Set(world.town.residents.map((resident) => resident.person.name));
  const resident = drawArrivingResident(
    world.arrivalPrng,
    TOWN_LIVELIHOOD_MIXES[world.town.id],
    demography.wouldBorrowShare,
    usedNames,
    world.nextResidentNumber,
  );
  world.nextResidentNumber += 1;
  // The bank-choice draw happens whether or not the newcomer ever reaches
  // the counter: it decides whether their opening visit is scheduled, and
  // the draw order of the arrival stream must not depend on it. Everyone
  // arrives banking with Castlegate either way.
  const pickedYou = nextPrng(world.arrivalPrng) < newcomerPicksYouChance(appeal);
  world.town.residents.push(resident);
  if (resident.wouldEverBorrow) refreshBorrowerFlaggedPositions(world.town);
  world.town.population = world.town.residents.length;
  return { resident, pickedYou };
}
