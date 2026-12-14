import { createPrngState, nextPrng, type PrngState } from './prng.js';

/**
 * How a person in town earns their living. Drawn once when the person is
 * created and fixed for life. Downturns hit one group hard rather than
 * everyone a little: when the works cut shifts, the factory hands default in
 * numbers and the schoolmistress carries on.
 */
export type Livelihood = 'trades-and-works' | 'shops-and-market' | 'public-jobs' | 'farming';

export const LIVELIHOODS = [
  'trades-and-works',
  'shops-and-market',
  'public-jobs',
  'farming',
] as const;

/** Weights are relative shares of the town population; they need not sum to 1. */
export type LivelihoodMix = Record<Livelihood, number>;

/**
 * The livelihood mix of each town, keyed by town id — adding a town is a data
 * change here, not a code change. Ashcombe is a working town: everyday people
 * outnumber suits at the counter about ten to one, so the blue-collar group
 * is the largest. Only Ashcombe is playable now; other towns (a mill town
 * would be mostly trades and works) arrive with their own mixes when they
 * unlock.
 */
export const TOWN_LIVELIHOOD_MIXES: Record<'ashcombe', LivelihoodMix> = {
  ashcombe: {
    'trades-and-works': 45,
    'shops-and-market': 25,
    'public-jobs': 15,
    farming: 15,
  },
};

/** One seeded draw from the livelihood stream, proportional to the mix. The
 * stream is independent of every other generator, so adding livelihoods does
 * not reshuffle any existing randomness — the same approach as
 * LOCAL_ECONOMY_SEED_XOR. */
export function drawLivelihood(prng: PrngState, mix: LivelihoodMix): Livelihood {
  const total = LIVELIHOODS.reduce((sum, group) => sum + mix[group], 0);
  const draw = nextPrng(prng) * total;
  let cursor = 0;
  for (const group of LIVELIHOODS) {
    cursor += mix[group];
    if (draw < cursor) return group;
  }
  return 'farming';
}

/** The band one step worse, used by shocks and rumour caution. High has
 * nowhere worse to go: it stays high, and the raised default chance is
 * applied separately wherever chances are computed. */
type Band = 'low' | 'medium' | 'high';

export function worsenBand(risk: Band): Band {
  if (risk === 'low') return 'medium';
  return 'high';
}

/** A rumour circulating in town: the group it concerns, the story line, and
 * the hidden resolution — pre-drawn at inception so the draw order is fixed.
 * When resolveDay arrives the rumour either becomes a shock or comes to
 * nothing. */
export interface LivelihoodRumour {
  group: Livelihood;
  startDay: number;
  resolveDay: number;
  falseAlarm: boolean;
  lineIndex: number;
}

/** A downturn hitting one livelihood group. startDay is the first affected
 * day; effects run for shockDurationDays from it. */
export interface LivelihoodShock {
  group: Livelihood;
  startDay: number;
  lineIndex: number;
}

/** One extra default check scheduled for a loan that was already active when
 * a shock hit its borrower's group: on `day`, test `stressValue` against the
 * worsened band's chance with the economy factor. Moot once the loan leaves
 * the active book for any reason. */
export interface LivelihoodExtraCheck {
  loanId: string;
  day: number;
  stressValue: number;
}

/**
 * The whole rumours-and-shocks state. At most one rumour and one shock exist
 * at a time; inceptions are paused while either is active. The streams live
 * here so every shock mechanic — scheduling, resolution, extra checks, rumour
 * caution — draws from generators nothing else shares. The scheduler stream
 * and the caution stream are deliberately separate: the caution roll fires
 * once per hit-group applicant, and applicant counts depend on how the bank
 * lends. If caution shared the scheduler's stream, the town's news schedule
 * would silently depend on the player's behaviour.
 */
export interface LivelihoodShockState {
  shockPrng: PrngState;
  cautionPrng: PrngState;
  rumour: LivelihoodRumour | null;
  shock: LivelihoodShock | null;
  extraChecks: LivelihoodExtraCheck[];
}

const LIVELIHOOD_SEED_XOR = 0x27d4eb2f;
const SHOCK_SEED_XOR = 0x165667b1;
const CAUTION_SEED_XOR = 0x2f1b0e5d;

export function createLivelihoodPrng(seed: number): PrngState {
  return createPrngState(seed ^ LIVELIHOOD_SEED_XOR);
}

export function createLivelihoodShockState(seed: number): LivelihoodShockState {
  return {
    shockPrng: createPrngState(seed ^ SHOCK_SEED_XOR),
    cautionPrng: createPrngState(seed ^ CAUTION_SEED_XOR),
    rumour: null,
    shock: null,
    extraChecks: [],
  };
}

/** Whether `day` falls inside the shock's effect window. Pure. */
export function shockCoversDay(
  shock: LivelihoodShock | null,
  day: number,
  durationDays: number,
): boolean {
  return shock !== null && day >= shock.startDay && day < shock.startDay + durationDays;
}

/** The hidden truth about a borrower's creditworthiness on a given day: one
 * band worse while a shock hits their group, normal at all other times. High
 * stays high; its raised chance is applied where chances are computed. Pure. */
export function effectiveCreditworthiness(
  truth: 'low' | 'medium' | 'high',
  livelihood: Livelihood,
  shock: LivelihoodShock | null,
  day: number,
  durationDays: number,
): Band {
  if (!shockCoversDay(shock, day, durationDays)) return truth;
  if (shock?.group !== livelihood) return truth;
  return worsenBand(truth);
}

/** Multiplier applied to the band base default chance for high-risk borrowers
 * in a shocked group: high has no worse band, so the shock raises the chance
 * itself. Pure. */
export function shockHighDefaultMultiplier(
  truth: 'low' | 'medium' | 'high',
  livelihood: Livelihood,
  shock: LivelihoodShock | null,
  day: number,
  durationDays: number,
  multiplier: number,
): number {
  if (truth !== 'high') return 1;
  if (!shockCoversDay(shock, day, durationDays)) return 1;
  return shock?.group === livelihood ? multiplier : 1;
}

import { LIVELIHOOD_SHOCK_RULES } from './constants.js';

/** The structural slice of world the shock machinery reads and writes. World
 * satisfies it structurally; the leaf module never imports world.js. Draw
 * order guarantee: every roll below consumes the shock stream only, so a game
 * without shocks is bit-identical to one where the machinery does not exist. */
interface LivelihoodShockWorldView {
  livelihoodShocks: LivelihoodShockState;
  localEconomy: { condition: 'strong' | 'steady' | 'soft' | 'slump' };
  loans: readonly { id: string; borrowerId: string | null }[];
  town: {
    id: 'ashcombe';
    residents: readonly { id: string; person: { livelihood: Livelihood } }[];
    rival: { loans: readonly { id: string; borrowerId: string }[] };
  };
}

export interface LivelihoodMidnightEvent {
  type: 'livelihood.rumour' | 'livelihood.shock' | 'livelihood.rumour-faded';
  group: Livelihood;
  lineIndex: number;
}

/** How many story lines each group carries. The line index drawn at inception
 * picks one story; the game display owns the rumour and shock phrasings. */
export const LIVELIHOOD_LINE_COUNT = 2;

function drawGroup(prng: PrngState): Livelihood {
  return drawLivelihood(prng, TOWN_LIVELIHOOD_MIXES.ashcombe);
}

function scheduleExtraChecks(world: LivelihoodShockWorldView, shock: LivelihoodShock): void {
  const groupBorrowerIds = new Set(
    world.town.residents
      .filter((resident) => resident.person.livelihood === shock.group)
      .map((resident) => resident.id),
  );
  const window = LIVELIHOOD_SHOCK_RULES.extraCheckWindowDays;
  // Both books: the shock hits people, not lenders, so a Castlegate borrower
  // in the hit group is exactly as troubled as yours. The player's loans
  // first, then Castlegate's — a fixed order the shock stream draws against.
  for (const loan of world.loans) {
    if (loan.borrowerId === null || !groupBorrowerIds.has(loan.borrowerId)) continue;
    // One extra chance to go bad on a random day within the window, on top of
    // the loan's normal trouble day, so the shock is not diluted. Both inputs
    // are drawn now from the shock stream: the check itself is stored state.
    const day =
      shock.startDay + 1 + Math.floor(nextPrng(world.livelihoodShocks.shockPrng) * window);
    const stressValue = nextPrng(world.livelihoodShocks.shockPrng);
    world.livelihoodShocks.extraChecks.push({ loanId: loan.id, day, stressValue });
  }
  for (const loan of world.town.rival.loans) {
    if (!groupBorrowerIds.has(loan.borrowerId)) continue;
    const day =
      shock.startDay + 1 + Math.floor(nextPrng(world.livelihoodShocks.shockPrng) * window);
    const stressValue = nextPrng(world.livelihoodShocks.shockPrng);
    world.livelihoodShocks.extraChecks.push({ loanId: loan.id, day, stressValue });
  }
}

/**
 * Measurement and test support: force a shock on a group right now, replacing
 * whatever is afoot. Runs exactly the production shock start — the mood tips
 * and the extra checks are scheduled from the shock stream — so a forced
 * shock is indistinguishable from a natural one except that no rumour led it.
 * Players never see this; the harness uses it for controlled comparisons.
 */
export function forceLivelihoodShock(
  world: LivelihoodShockWorldView,
  group: Livelihood,
  lineIndex: number,
  startDay: number,
): void {
  world.livelihoodShocks.rumour = null;
  startShock(world, group, lineIndex, startDay);
}

function startShock(
  world: LivelihoodShockWorldView,
  group: Livelihood,
  lineIndex: number,
  startDay: number,
): void {
  world.livelihoodShocks.shock = { group, startDay, lineIndex };
  // The town's mood tips: strong or steady goes to soft, soft goes to slump,
  // slump stays slump.
  const condition = world.localEconomy.condition;
  if (condition === 'strong' || condition === 'steady') {
    world.localEconomy.condition = 'soft';
  } else if (condition === 'soft') {
    world.localEconomy.condition = 'slump';
  }
  scheduleExtraChecks(world, world.livelihoodShocks.shock);
}

/**
 * Midnight rumours-and-shocks processing. While nothing is active, exactly
 * two inception draws every midnight — rumour first, then unannounced shock —
 * so the draw order never depends on what is afoot. While a rumour or shock
 * is live, inceptions pause and no draws are consumed. A rumour resolves on
 * its resolve day: false alarms end with a notice, true ones become shocks.
 * The shock record clears when its effect window ends.
 */
export function processLivelihoodShocksMidnight(
  world: LivelihoodShockWorldView,
  day: number,
): LivelihoodMidnightEvent[] {
  const events: LivelihoodMidnightEvent[] = [];
  const state = world.livelihoodShocks;
  const rules = LIVELIHOOD_SHOCK_RULES;

  if (state.rumour !== null && day >= state.rumour.resolveDay) {
    const rumour = state.rumour;
    state.rumour = null;
    if (rumour.falseAlarm) {
      events.push({
        type: 'livelihood.rumour-faded',
        group: rumour.group,
        lineIndex: rumour.lineIndex,
      });
    } else {
      startShock(world, rumour.group, rumour.lineIndex, day);
      events.push({ type: 'livelihood.shock', group: rumour.group, lineIndex: rumour.lineIndex });
    }
  }

  if (
    state.shock !== null &&
    day >= state.shock.startDay + LIVELIHOOD_SHOCK_RULES.shockDurationDays
  ) {
    state.shock = null;
  }

  if (state.rumour === null && state.shock === null) {
    const rumourDraw = nextPrng(state.shockPrng);
    const shockDraw = nextPrng(state.shockPrng);
    if (rumourDraw < rules.rumourNightlyChance) {
      const group = drawGroup(state.shockPrng);
      const lead =
        rules.rumourLeadMinDays + Math.floor(nextPrng(state.shockPrng) * rules.rumourLeadSpanDays);
      const falseAlarm = nextPrng(state.shockPrng) < rules.rumourFalseShare;
      const lineIndex = Math.floor(nextPrng(state.shockPrng) * LIVELIHOOD_LINE_COUNT);
      state.rumour = {
        group,
        startDay: day,
        resolveDay: day + lead,
        falseAlarm,
        lineIndex,
      };
      events.push({ type: 'livelihood.rumour', group, lineIndex });
    } else if (shockDraw < rules.unannouncedShockNightlyChance) {
      const group = drawGroup(state.shockPrng);
      const lineIndex = Math.floor(nextPrng(state.shockPrng) * LIVELIHOOD_LINE_COUNT);
      startShock(world, group, lineIndex, day);
      events.push({ type: 'livelihood.shock', group, lineIndex });
    }
  }

  return events;
}
