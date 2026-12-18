import {
  serialise,
  setOneClockEconomy,
  ONE_CLOCK_LEVERS,
  BANK_RUN_RULES,
  LIVELIHOOD_SHOCK_RULES,
  RIVAL_RULES,
  ACCOUNT_IDS,
  createWorld,
  forceLivelihoodShock,
  forceRivalOffer,
  getCashBalance,
  getActiveBranch,
  getVaultCashBalance,
  getDepositsBalance,
  getTotalOutstandingLoans,
  getYourMoneyBalance,
  currentBalancePence,
  savingsBalancePence,
  unlentDepositsPence,
  RESERVE_ANNUAL_RATE_BPS,
  step,
  worldTimeAtTick,
  type StaffRole,
  type StaffRarity,
  type World,
} from '@reserve/sim';
import { buildPaceBank, send } from './paceBank.ts';
import { maintainCarefulCash } from './carefulCash.ts';
import { splitIdleCarryPence } from './idleSplit.ts';

const BIG_WITHDRAWAL_PENCE = 100_000;
const TELLER_VISITORS_PER_DAY = 30;

type OfficerMode = 'start' | 'delayed' | 'never';
type Strictness = 'strict' | 'normal' | 'loose';

interface HarnessConfig {
  targetPence: number;
  seedStart: number;
  seedCount: number;
  lending: boolean;
  regulator: boolean;
  officer: OfficerMode;
  officerRarity: StaffRarity;
  officerAccuracy: number;
  officerSpeed: number;
  careful: boolean;
  carefulCushionBps: number;
  /** The careful-cash player: switches withdrawal notices on at the game's own
   * suggested threshold, and sets the standing cash rule's band from the
   * branch's recent withdrawal history, re-set once a week as the bank grows.
   * The documented sensible player does neither. */
  carefulCash: boolean;
  /** Staff the counters for the traffic: each morning, one teller per
   * TELLER_VISITORS_PER_DAY visitors a day over the last seven days (served,
   * gave up or turned away), up to the counters the branch has. Never fires.
   * The documented sensible player keeps its single teller. */
  tellersByTraffic: boolean;
  /** How the harness treats the cash rule and notices at setup:
   * 'manual' reproduces the documented sensible player - a fixed band set
   * once, notices switched off; 'auto' sends nothing at all, so the game's
   * own auto start state is what is measured; 'auto-band' switches only
   * notices off, isolating what the band alone does; 'off' switches both
   * off, the control for a player who never benefits from the feature. */
  cashMode: 'manual' | 'auto' | 'auto-band' | 'off';
  /** Measurement horizon in days (default 120). The one-clock study runs
   *  730 so a real year of loan book can build and mature. */
  horizonDays: number;
  /** Prototype switch: run the one-clock economy. Only meaningful on the
   *  prototype branch where the sim exports the flag; off everywhere else. */
  oneClock: boolean;
  ocFeeBps: number;
  ocTellerWageScale: number;
  ocOfficerWageScale: number;
  ocBorrowScale: number;
  ocSavingsScale: number;
  ocRunsOff: boolean;
  ocOpenDays: number;
  ocSingleStaff: boolean;
  ocMissedFeePence: number;
  ocFeeInChoice: boolean;
  currentFeePence: number | null;
  current: boolean;
  strictness: Strictness | null;
  /** Probe: switch strictness to strict while a rumour or shock is active,
    ocRunsOff: false,
    ocOpenDays: 7,
    ocSingleStaff: false,
    ocMissedFeePence: 0,
    ocFeeInChoice: false,
    currentFeePence: null,
   * back to the base strictness when the town is calm — what a careful human
   * player does with the controls that already exist. */
  adaptShocks: boolean;
  /** Probe: match Castlegate's savings rate whenever it rises above what the
   * bank's own rules would pay — what a human does when a competitor moves.
   * Relaxing back down follows the bank's ordinary rules. */
  adaptRival: boolean;
  minimumReservePence: number | null;
  loanRateBps: number | null;
  /** Experiment lever: override Castlegate's initial advertised low-band
   *  rate. Reviews may still move it from day 7 — the experiment reads the
   *  pre-review window. */
  rivalLoanLowBps: number | null;
  loanCapPence: number | null;
  savingsRateBps: number | null;
  savingsCutRateBps: number | null;
  savingsCutDepositsPence: number | null;
  minVaultPence: number;
  maxVaultPence: number;
  shockTrust: number | null;
  shockDay: number | null;
  forceShockGroup: string | null;
  forceShockDay: number | null;
  bankRunRuleOverrides: Record<string, number>;
  livelihoodRuleOverrides: Record<string, number>;
  rivalRuleOverrides: Record<string, number>;
  /** Measurement-only: force a Castlegate offer starting this day, through
   * the same machinery the nightly scheduler uses. */
  forceOfferDay: number | null;
  /** The savings-rate strategy the morning maintenance plays. 'fixed' is
   *  today's behaviour: the configured rate (or the 2% default) plus any
   *  deposit-triggered cut. 'match' pays exactly Castlegate's advertised
   *  rate each morning; 'minus' pays that rate less the margin, never below
   *  zero. Both competitive strategies replace the fixed/cut logic entirely
   *  — they are the idle-deposit study's rows. */
  savingsStrategy: 'fixed' | 'match' | 'minus';
  savingsMarginBps: number;
  label: string;
  json: boolean;
}

interface DaySnapshot {
  ownMoneyPence: number;
  loansOutstandingPence: number;
  depositsPence: number;
  /** Open savings+current accounts — the customer-base measurement. */
  accounts: number;
  /** The product split of the account count and the deposit balances. */
  savingsAccounts: number;
  currentAccounts: number;
  savingsDepositsPence: number;
  currentDepositsPence: number;
  /** Town population: the constant on pre-register saves, the register's
   *  length after the town-register milestone. */
  population: number;
  yourLoanCount: number;
  castlegateLoanCount: number;
}

interface RunResult {
  /** Standing-cash-rule orders in the run, counted as 'Cash order delivery'
   *  ledger transactions — the measure-4 evidence that the rule still fires. */
  cashOrderCount: number;
  /** Withdrawals and closures of £1,000 or more at the counter, by day —
   *  cash for the week and the pick-up of a booked withdrawal excluded, since
   *  the booking already counted. These are the big cash withdrawals the
   *  careful player has to plan for. */
  bigWithdrawalsByDay: Record<number, number>;
  /** Counter visits spawned per day, keyed by visit type — 'holder' on main,
   *  the reasoned kinds after wages and spending. Joiner/leaver/collection/
   *  part-move/loan appear under their own keys in both. */
  dailyVisits: Array<{ day: number; byType: Record<string, number> }>;
  /** Per-day customer-figure series the cash and teller measurements read:
   *  pence paid in and out over the counter, bookings and limit-capped
   *  withdrawals, and service outcomes. */
  dailyCash: Array<{
    day: number;
    paidInPence: number;
    withdrawnPence: number;
    booked: number;
    limited: number;
    refused: number;
    served: number;
    gaveUp: number;
    unserved: number;
  }>;
  /** Ledger balances at each sample day, for per-window income/cost rates. */
  ledgerSnaps: Record<
    number,
    {
      reserveInterestPence: number;
      currentFeesPence: number;
      savingsInterestPence: number;
      wagesPence: number;
      loanInterestPence: number;
      writeOffsPence: number;
      recoveriesPence: number;
      deliveryFeesPence: number;
      tellerCount: number;
      officerCount: number;
      policyMinPence: number;
      policyMaxPence: number;
      policyAuto: boolean;
      noticeEnabled: boolean;
    }
  >;
  /** Vault cash at each day's last minute - the idle-cash cost measurement. */
  dailyVaultCashPence: Array<{ day: number; vaultCashPence: number }>;
  /** Second study: forward instalment schedule per day, for pre-run
   *  liquidity-position reading. */
  instalmentsDueAhead: Array<{ day: number; due7Pence: number; due14Pence: number; due28Pence: number }>;
  /** Cash shipments in the run: rule or manual order deliveries plus
   *  rule-driven collections that moved cash, counted at runtime because the
   *  ledger transaction history is a capped rolling window. Rush deliveries
   *  are manual-only and do not occur in these rows. */
  shipmentCount: number;
  /** Resident money-flow tallies at the end, where the sim has them. */
  moneyFlows: Record<string, unknown> | null;
  stepMsPerDay: number;
  saveBytesDay9: number;
  saveBytesDay60: number;
  seed: number;
  closedDay: number | null;
  administrationDay: number | null;
  insolvencyWarningDay: number | null;
  firstRunDay: number | null;
  /** Shock test: total cash the bank held at the shock, or null when no
   * shock ran. */
  shockCashAfterPence: number | null;
  /** Every midnight's [day, accounts deciding to leave, total accounts], so
   * run-wave criteria (share thresholds, absolute minimums) can be evaluated
   * offline without re-running the seed. */
  nightlyLeavers: Array<[number, number, number]>;
  minTrust: number;
  staffQuits: number;
  elapsedDays: number;
  /** Livelihood episodes observed, in order, for window reconstruction. */
  livelihoodEvents: Array<{ type: string; day: number; group: string }>;
  /** Every write-off attributed by livelihood group at the midnight it
   * happened; walk-in loans land in "other". */
  writeOffs: Array<{ day: number; group: string; amountPence: number }>;
  /**
   * Every loan application with its borrower's group (walk-ins "other"),
   * plus the measurement-only attribution fields: the hidden truth (never
   * shown in game), the decline reason, and the window-independent raw memory
   * fact — the latest high rating at or before the application day — from
   * which any memory-window length can be reconstructed offline.
   */
  applications: Array<{
    day: number;
    group: string;
    result: string;
    assessment: string;
    reason: string | null;
    borrowerId: string | null;
    truth: string | null;
    rememberedHighDay: number | null;
  }>;
  /** Castlegate's savings-rate moves, observed at the midnight they happen. */
  rivalRateMoves: Array<{ day: number; direction: 'raise' | 'cut'; rateBps: number }>;
  /** Castlegate's current-account fee moves, observed the same way. */
  rivalFeeMoves: Array<{ day: number; direction: 'raise' | 'cut'; feePence: number }>;
  /** Castlegate's loan-rate moves per band, observed the same way. */
  rivalLoanRateMoves: Array<{
    day: number;
    band: 'low' | 'medium';
    direction: 'raise' | 'cut';
    rateBps: number;
  }>;
  /** The society's own loan applications: its half of the market. */
  rivalApplications: Array<{
    day: number;
    result: string;
    assessment: string;
    reason: string | null;
    borrowerId: string;
    truth: string | null;
  }>;
  /** The advertised low-band rate each bank showed each day — what the
   *  lender choice actually compared, so offline analysis can measure the
   *  dearer-bank share without reconstructing it. */
  dailyAdvertisedLowBps: Array<{ day: number; yours: number; castlegate: number }>;
  /** The society's savings price and fee each midnight: the base rate, the
   *  offer rate when one is running (null otherwise), the fee, and the economy
   *  condition — everything the review-mechanism reconstruction needs offline. */
  dailyRivalSavings: Array<{
    day: number;
    baseBps: number;
    offerBps: number | null;
    feePence: number;
    economy: string;
    joinersSavings: number;
    leaversSavings: number;
    joinersCurrent: number;
    leaversCurrent: number;
  }>;
  /** The idle-pile split each midnight: per-product carry in pence (positive
   *  a cost), the panel figure and its reconciliation, plus the balances the
   *  allocation read — enough for every offline window without reruns. */
  idleDaily: Array<{
    day: number;
    savingsCarryPence: number;
    currentCarryPence: number;
    panelCarryPence: number;
    reconciliationPence: number;
    savingsUnlentPence: number;
    currentUnlentPence: number;
    savingsBalancePence: number;
    currentBalancePence: number;
    unlentPence: number;
    reservesPence: number;
    savingsRateBps: number;
    reserveRateBps: number;
  }>;
  /** Player loans outstanding at the end of each day, before that night's
   *  interest accrual — the denominator for realized loan-yield analysis. */
  dailyLoansOutstandingPence: Array<{ day: number; outstandingPence: number }>;
  /** How often an offer started, observed at its first midnight. */
  rivalOffersStarted: number;
  /** Part-move drain: visits scheduled and the money they carried. */
  partMoves: { count: number; amountPence: number };
  /** Closure drain: accounts closed and the balances they took. */
  closures: { count: number; amountPence: number };
  /** What the log blamed for closures, for the attribution check. */
  leaverDrivers: Record<string, number>;
  /** Duplicate full names in the register at the run's end — the register's
   *  uniqueness invariant, measured rather than assumed. Always zero. */
  duplicateNames: number;
  snapshots: Record<number, DaySnapshot>;
  perDayPence: {
    loanInterest: number;
    reserveInterest: number;
    currentFees: number;
    savingsInterest: number;
    wages: number;
    deliveryFees: number;
    writeOffs: number;
    recoveries: number;
  };
  /** Lifetime emergency-borrowing interest paid, pence — zero in every run
   *  where the penalty-rate question never arises. */
  emergencyInterestPence: number;
}

const ALL_SAMPLE_DAYS = [14, 30, 35, 60, 90, 120, 180, 365, 730] as const;
const DEFAULT_HORIZON_DAY = 120;
/** The days a run snapshots and reports: the full study grid, cut to the
 * horizon so short rows report exactly what they always did. */
function sampleDaysFor(horizonDays: number): readonly number[] {
  return ALL_SAMPLE_DAYS.filter((day) => day <= horizonDays);
}
const PROBE_STARTING_CASH_PENCE = 50_000_000;

function usage(): string {
  return [
    'Usage: node scripts/leanBank.ts --target-pence 635000 --seeds 1-50 [options]',
    '',
    'Options:',
    '  --seeds 1-50                 inclusive seed range (default 1-50)',
    '  --target-pence 635000        required Your-money target after the standard build',
    '  --lending on|off             personal loans at start (default on)',
    '  --regulator on|off           play with the regulator (default on)',
    '  --officer start|delayed|never  loan officer timing (default start)',
    '  --officer-rarity common|skilled|rare|legendary',
    '  --officer-accuracy N           default 50',
    '  --officer-speed N              default 50',
    '  --careful on|off             each morning, stop lending below the careful cushion',
    '  --careful-cushion-bps N      careful cushion (default 1000 = 10%)',
    '  --tellers-by-traffic on|off  hire a teller per 30 visitors a day, up to the branch counters',
    '  --careful-cash on|off        notices on at the suggested threshold; cash band from recent withdrawals, weekly',
    '  --cash-mode MODE             manual (default), auto, auto-band or off - see the cash rows in the findings',
    '  --current on|off             build/enable current accounts (default off)',
    '  --horizon-days N             measurement horizon in days (default 120)',
    '  --one-clock on|off           prototype: the one-clock economy (default off)',
    '  --oc-fee-bps N               one-clock lever: arrangement fee bps of principal',
    '  --oc-teller-wage-scale X     one-clock lever: teller wage multiplier',
    '  --oc-officer-wage-scale X    one-clock lever: loan officer wage multiplier',
    '  --oc-borrow-scale X          one-clock lever: borrower participation multiplier',
    '  --oc-savings-scale X         one-clock lever: first-deposit size multiplier',
    '  --oc-runs-off on|off         one-clock lever: disable bank runs (economics-only rows)',
    '  --oc-open-days N             one-clock lever: branch open days per week (default 7)',
    '  --oc-single-staff on|off     one-clock lever: one hybrid employee instead of two roles',
    '  --oc-missed-fee-pence N      one-clock lever: flat missed-instalment fee',
    '  --oc-fee-in-choice on|off    one-clock lever: arrangement fee enters lender choice',
    '  --strictness strict|normal|loose',
    '  --adapt-shocks on|off      strict while a rumour or shock is active (probe)',
    '  --adapt-rival on|off       match Castlegate rate rises above the own target (probe)',
    '  --minimum-reserve-pence N',
    '  --loan-rate-bps N            sets all three band rates',
    '  --rival-loan-low-bps N       experiment: override Castlegate low band rate',
    '  --loan-cap-pence N             sets all three band caps',
    '  --savings-rate-bps N',
    '  --savings-cut-rate-bps N   after deposits pass the cut threshold',
    '  --savings-cut-deposits-pence N',
    '  --min-vault-pence N          standing cash rule vault minimum (default 300000)',
    '  --max-vault-pence N          standing cash rule vault maximum (default 600000)',
    '  --shock-trust N              shock test: set town trust to N on the shock day',
    '  --shock-day N                shock test: the day the trust shock lands',
    '  --force-shock-group GROUP    measurement only: force a livelihood shock on GROUP',
    '  --force-shock-day N          measurement only: the day the forced shock starts',
    '  --livelihood-rules k=v,k=v   override LIVELIHOOD_SHOCK_RULES entries (tuning only)',
    '  --rival-rules k=v,k=v        override RIVAL_RULES entries (tuning only)',
    '  --force-offer-day N          measurement only: force a Castlegate offer this day',
    '  --savings-strategy fixed|match|minus   savings strategy (default fixed)',
    '  --savings-margin-bps N       minus strategy: pay rival minus N, floor 0',
    '  --bank-run-rules k=v,k=v     override BANK_RUN_RULES entries (tuning only)',
    '  --label TEXT                 label included in output',
    '  --json                       machine-readable output only',
  ].join('\n');
}

function parseInteger(value: string, flag: string): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) throw new Error(`${flag} must be a safe integer`);
  return parsed;
}

function parseArgs(args: readonly string[]): HarnessConfig {
  const config: HarnessConfig = {
    targetPence: Number.NaN,
    seedStart: 1,
    seedCount: 50,
    lending: true,
    regulator: true,
    officer: 'start',
    officerRarity: 'common',
    officerAccuracy: 50,
    officerSpeed: 50,
    careful: false,
    carefulCushionBps: 1000,
    carefulCash: false,
    tellersByTraffic: false,
    cashMode: 'manual',
    horizonDays: DEFAULT_HORIZON_DAY,
    oneClock: false,
    ocFeeBps: 0,
    ocTellerWageScale: 1,
    ocOfficerWageScale: 1,
    ocBorrowScale: 1,
    ocSavingsScale: 1,
    ocRunsOff: false,
    ocOpenDays: 7,
    ocSingleStaff: false,
    ocMissedFeePence: 0,
    ocFeeInChoice: false,
    current: false,
    strictness: null,
    adaptShocks: false,
    adaptRival: false,
    minimumReservePence: null,
    loanRateBps: null,
    rivalLoanLowBps: null,
    loanCapPence: null,
    savingsRateBps: null,
    savingsCutRateBps: null,
    savingsCutDepositsPence: null,
    minVaultPence: 300_000,
    maxVaultPence: 600_000,
    shockTrust: null,
    shockDay: null,
    forceShockGroup: null,
    forceShockDay: null,
    bankRunRuleOverrides: {},
    livelihoodRuleOverrides: {},
    rivalRuleOverrides: {},
    forceOfferDay: null,
    savingsStrategy: 'fixed',
    savingsMarginBps: 0,
    label: 'custom',
    json: false,
  };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--help' || arg === '-h') {
      console.log(usage());
      process.exit(0);
    }
    if (arg === '--json') {
      config.json = true;
      continue;
    }
    const value = args[index + 1];
    if (value === undefined) throw new Error(`Missing value for ${String(arg)}`);
    index += 1;
    if (arg === '--target-pence') config.targetPence = parseInteger(value, arg);
    else if (arg === '--seeds') {
      const match = /^(\d+)-(\d+)$/.exec(value);
      if (match === null) throw new Error('--seeds must use START-END, for example 1-50');
      config.seedStart = parseInteger(match[1] as string, arg);
      const seedEnd = parseInteger(match[2] as string, arg);
      if (seedEnd < config.seedStart) throw new Error('--seeds end must be at least its start');
      config.seedCount = seedEnd - config.seedStart + 1;
    } else if (arg === '--lending') {
      if (value !== 'on' && value !== 'off') throw new Error('--lending must be on or off');
      config.lending = value === 'on';
    } else if (arg === '--regulator') {
      if (value !== 'on' && value !== 'off') throw new Error('--regulator must be on or off');
      config.regulator = value === 'on';
    } else if (arg === '--officer') {
      if (value !== 'start' && value !== 'delayed' && value !== 'never') {
        throw new Error('--officer must be start, delayed or never');
      }
      config.officer = value;
    } else if (arg === '--officer-rarity') {
      if (value !== 'common' && value !== 'skilled' && value !== 'rare' && value !== 'legendary') {
        throw new Error('--officer-rarity must be common, skilled, rare or legendary');
      }
      config.officerRarity = value;
    } else if (arg === '--officer-accuracy') {
      config.officerAccuracy = parseInteger(value, arg);
    } else if (arg === '--officer-speed') {
      config.officerSpeed = parseInteger(value, arg);
    } else if (arg === '--careful') {
      if (value !== 'on' && value !== 'off') throw new Error('--careful must be on or off');
      config.careful = value === 'on';
    } else if (arg === '--careful-cushion-bps') {
      config.carefulCushionBps = parseInteger(value, arg);
    } else if (arg === '--tellers-by-traffic') {
      if (value !== 'on' && value !== 'off')
        throw new Error('--tellers-by-traffic must be on or off');
      config.tellersByTraffic = value === 'on';
    } else if (arg === '--careful-cash') {
      if (value !== 'on' && value !== 'off') throw new Error('--careful-cash must be on or off');
      config.carefulCash = value === 'on';
    } else if (arg === '--cash-mode') {
      if (value !== 'manual' && value !== 'auto' && value !== 'auto-band' && value !== 'off') {
        throw new Error('--cash-mode must be manual, auto, auto-band or off');
      }
      config.cashMode = value;
    } else if (arg === '--horizon-days') {
      config.horizonDays = parseInteger(value, arg);
    } else if (arg === '--one-clock') {
      if (value !== 'on' && value !== 'off') throw new Error('--one-clock must be on or off');
      config.oneClock = value === 'on';
    } else if (arg === '--oc-fee-bps') {
      config.ocFeeBps = parseInteger(value, arg);
    } else if (arg === '--oc-teller-wage-scale') {
      config.ocTellerWageScale = Number(value);
    } else if (arg === '--oc-officer-wage-scale') {
      config.ocOfficerWageScale = Number(value);
    } else if (arg === '--oc-borrow-scale') {
      config.ocBorrowScale = Number(value);
    } else if (arg === '--oc-savings-scale') {
      config.ocSavingsScale = Number(value);
    } else if (arg === '--oc-runs-off') {
      if (value !== 'on' && value !== 'off') throw new Error('--oc-runs-off must be on or off');
      config.ocRunsOff = value === 'on';
    } else if (arg === '--oc-open-days') {
      config.ocOpenDays = parseInt(value ?? '', 10);
    } else if (arg === '--oc-single-staff') {
      if (value !== 'on' && value !== 'off') throw new Error('--oc-single-staff must be on or off');
      config.ocSingleStaff = value === 'on';
    } else if (arg === '--oc-missed-fee-pence') {
      config.ocMissedFeePence = parseInt(value ?? '', 10);
    } else if (arg === '--oc-fee-in-choice') {
      if (value !== 'on' && value !== 'off') throw new Error('--oc-fee-in-choice must be on or off');
      config.ocFeeInChoice = value === 'on';
    } else if (arg === '--current-fee-pence') {
      config.currentFeePence = parseInteger(value ?? '0', arg);
    } else if (arg === '--current') {
      if (value !== 'on' && value !== 'off') throw new Error('--current must be on or off');
      config.current = value === 'on';
    } else if (arg === '--adapt-shocks') {
      if (value !== 'on' && value !== 'off') throw new Error('--adapt-shocks must be on or off');
      config.adaptShocks = value === 'on';
    } else if (arg === '--adapt-rival') {
      if (value !== 'on' && value !== 'off') throw new Error('--adapt-rival must be on or off');
      config.adaptRival = value === 'on';
    } else if (arg === '--strictness') {
      if (value !== 'strict' && value !== 'normal' && value !== 'loose') {
        throw new Error('--strictness must be strict, normal or loose');
      }
      config.strictness = value;
    } else if (arg === '--minimum-reserve-pence') {
      config.minimumReservePence = parseInteger(value, arg);
    } else if (arg === '--loan-rate-bps') config.loanRateBps = parseInteger(value, arg);
    else if (arg === '--rival-loan-low-bps') config.rivalLoanLowBps = parseInteger(value, arg);
    else if (arg === '--loan-cap-pence') config.loanCapPence = parseInteger(value, arg);
    else if (arg === '--savings-rate-bps') config.savingsRateBps = parseInteger(value, arg);
    else if (arg === '--savings-cut-rate-bps') {
      config.savingsCutRateBps = parseInteger(value, arg);
    } else if (arg === '--savings-cut-deposits-pence') {
      config.savingsCutDepositsPence = parseInteger(value, arg);
    } else if (arg === '--min-vault-pence') {
      config.minVaultPence = parseInteger(value, arg);
    } else if (arg === '--max-vault-pence') {
      config.maxVaultPence = parseInteger(value, arg);
    } else if (arg === '--shock-trust') {
      config.shockTrust = parseInteger(value, arg);
    } else if (arg === '--shock-day') {
      config.shockDay = parseInteger(value, arg);
    } else if (arg === '--force-shock-group') {
      config.forceShockGroup = value;
    } else if (arg === '--force-shock-day') {
      config.forceShockDay = parseInteger(value, arg);
    } else if (arg === '--livelihood-rules') {
      for (const pair of value.split(',')) {
        const [key, raw] = pair.split('=');
        if (key === undefined || raw === undefined) throw new Error(`bad override: ${pair}`);
        config.livelihoodRuleOverrides[key] = Number(raw);
      }
    } else if (arg === '--rival-rules') {
      for (const pair of value.split(',')) {
        const [key, raw] = pair.split('=');
        if (key === undefined || raw === undefined)
          throw new Error('--rival-rules expects k=v pairs');
        const parsed = Number(raw);
        if (!Number.isFinite(parsed)) throw new Error('--rival-rules values must be numbers');
        config.rivalRuleOverrides[key] = parsed;
      }
    } else if (arg === '--force-offer-day') {
      config.forceOfferDay = parseInteger(value, arg);
    } else if (arg === '--savings-strategy') {
      if (value !== 'fixed' && value !== 'match' && value !== 'minus') {
        throw new Error('--savings-strategy must be fixed, match or minus');
      }
      config.savingsStrategy = value;
    } else if (arg === '--savings-margin-bps') {
      config.savingsMarginBps = parseInteger(value, arg);
    } else if (arg === '--bank-run-rules') {
      for (const pair of value.split(',')) {
        const [key, raw] = pair.split('=');
        if (key === undefined || raw === undefined)
          throw new Error('--bank-run-rules expects k=v pairs');
        const parsed = Number(raw);
        if (!Number.isFinite(parsed)) throw new Error('--bank-run-rules values must be numbers');
        config.bankRunRuleOverrides[key] = parsed;
      }
    } else if (arg === '--label') config.label = value;
    else throw new Error(`Unknown argument: ${String(arg)}`);
  }
  if (!Number.isSafeInteger(config.targetPence) || config.targetPence < 0) {
    throw new Error('Missing or invalid --target-pence');
  }
  if ((config.shockTrust === null) !== (config.shockDay === null)) {
    throw new Error('--shock-trust and --shock-day must be given together');
  }
  if ((config.forceShockGroup === null) !== (config.forceShockDay === null)) {
    throw new Error('--force-shock-group and --force-shock-day must be given together');
  }
  if ((config.savingsCutRateBps === null) !== (config.savingsCutDepositsPence === null)) {
    throw new Error(
      '--savings-cut-rate-bps and --savings-cut-deposits-pence must be used together',
    );
  }
  return config;
}

function buildStandardBank(world: World): void {
  buildPaceBank(world, false, { completeLoanDesk: true, tellerCount: 1 });
}

function buildCostPence(): { standardPence: number; currentExtraPence: number } {
  const standardProbe = createWorld({
    seed: 1,
    startingCash: PROBE_STARTING_CASH_PENCE,
    plotId: 'high-street',
  });
  buildStandardBank(standardProbe);
  const standardOwn = getYourMoneyBalance(standardProbe);
  const currentProbe = createWorld({
    seed: 1,
    startingCash: PROBE_STARTING_CASH_PENCE,
    plotId: 'high-street',
  });
  buildPaceBank(currentProbe, true, { completeLoanDesk: true, tellerCount: 1 });
  const currentOwn = getYourMoneyBalance(currentProbe);
  return {
    standardPence: PROBE_STARTING_CASH_PENCE - standardOwn,
    currentExtraPence: standardOwn - currentOwn,
  };
}

function snapshot(world: World): DaySnapshot {
  const savingsAccounts = world.savingsAccounts.filter((account) => account.product === 'savings');
  const currentAccounts = world.savingsAccounts.filter((account) => account.product === 'current');
  return {
    ownMoneyPence: getYourMoneyBalance(world),
    loansOutstandingPence: getTotalOutstandingLoans(world),
    depositsPence: getDepositsBalance(world),
    accounts: world.savingsAccounts.length,
    savingsAccounts: savingsAccounts.length,
    currentAccounts: currentAccounts.length,
    savingsDepositsPence: savingsAccounts.reduce((total, account) => total + account.balance, 0),
    currentDepositsPence: currentAccounts.reduce((total, account) => total + account.balance, 0),
    population: world.town.population,
    yourLoanCount: world.loans.length,
    castlegateLoanCount: world.town.rival.loans.length,
  };
}

function activeStaffCount(world: World, role: StaffRole): number {
  return getActiveBranch(world).staff.filter((staff) => staff.role === role && !staff.fired).length;
}

function ledgerBalance(world: World, accountId: string): number {
  return world.ledger.balances[accountId] ?? 0;
}

function carefulShouldLend(world: World, cushionBps: number): boolean {
  const own = getYourMoneyBalance(world);
  if (own <= 0) return false;
  const loans = getTotalOutstandingLoans(world);
  return loans === 0 || own * 10_000 >= loans * cushionBps;
}

function loanOfficerProfile(config: HarnessConfig) {
  return {
    rarity: config.officerRarity,
    ratings: { accuracy: config.officerAccuracy, speed: config.officerSpeed },
  };
}

function hireLoanOfficer(world: World, config: HarnessConfig, branchId?: string): void {
  send(world, {
    type: 'staff.hire',
    role: 'loan-officer',
    profile: loanOfficerProfile(config),
    ...(branchId === undefined ? {} : { branchId }),
  });
}

function configureWorld(world: World, config: HarnessConfig): void {
  if (config.strictness !== null) {
    send(world, { type: 'loans.set-strictness', strictness: config.strictness });
  }
  if (config.minimumReservePence !== null) {
    send(world, { type: 'loans.set-minimum-reserve', amount: config.minimumReservePence });
  }
  if (config.loanRateBps !== null) {
    send(world, { type: 'loans.set-rate', rateBps: config.loanRateBps });
  }
  if (config.rivalLoanLowBps !== null) {
    world.town.rivalLoanRatesBps.low = config.rivalLoanLowBps;
  }
  if (config.loanCapPence !== null) {
    for (const band of ['low', 'medium', 'high'] as const) {
      send(world, { type: 'loans.set-band-cap', band, capPence: config.loanCapPence });
    }
  }
  if (config.savingsRateBps !== null) {
    send(world, { type: 'savings.set-rate', rateBps: config.savingsRateBps });
  }
  // Current accounts start on in a new game; the harness sets them explicitly
  // either way so the same row means the same thing on every checkout.
  if (config.current !== world.services.current) {
    send(world, { type: 'service.set', service: 'current', enabled: config.current });
  }
  if (config.lending)
    send(world, { type: 'service.set', service: 'personal-loans', enabled: true });
  if (config.officer === 'start') hireLoanOfficer(world, config);
  // Cash setup by row. 'auto' sends nothing: the game's own start state is
  // the measurement. The manual and off rows must switch notices off
  // explicitly because a new game now starts with them on.
  if (config.cashMode === 'manual') {
    send(world, {
      type: 'cash.set-policy',
      enabled: true,
      minVaultPence: config.minVaultPence,
      maxVaultPence: config.maxVaultPence,
    });
    send(world, { type: 'cash.set-notice-threshold', enabled: false, thresholdPence: 200_000 });
  } else if (config.cashMode === 'auto-band') {
    send(world, { type: 'cash.set-notice-threshold', enabled: false, thresholdPence: 200_000 });
  } else if (config.cashMode === 'off') {
    send(world, {
      type: 'cash.set-policy',
      enabled: false,
      minVaultPence: config.minVaultPence,
      maxVaultPence: config.maxVaultPence,
    });
    send(world, { type: 'cash.set-notice-threshold', enabled: false, thresholdPence: 200_000 });
  }
}

function maintainMorning(world: World, config: HarnessConfig, officerActivated: boolean): boolean {
  const branchId = getActiveBranch(world).id;
  if (config.carefulCash) maintainCarefulCash(world);
  if (
    config.currentFeePence !== null &&
    world.currentAccountFeePence !== config.currentFeePence
  ) {
    send(world, { type: 'current.set-fee', feePence: config.currentFeePence });
  }
  if (config.tellersByTraffic) {
    const recent = world.town.serviceHistory.slice(-7);
    const perDay =
      recent.length === 0
        ? 0
        : recent.reduce((sum, day) => sum + day.served + day.gaveUp + day.turnedAway, 0) /
          recent.length;
    const counters = getActiveBranch(world).items.filter(
      (item) => item.type === 'teller-counter',
    ).length;
    const wanted = Math.min(counters, Math.max(1, Math.ceil(perDay / TELLER_VISITORS_PER_DAY)));
    for (let have = activeStaffCount(world, 'teller'); have < wanted; have += 1) {
      send(world, { type: 'staff.hire', role: 'teller', branchId });
    }
  }
  if (activeStaffCount(world, 'teller') === 0) {
    send(world, { type: 'staff.hire', role: 'teller', branchId });
  }
  let nextOfficerActivated = officerActivated;
  if (config.officer === 'delayed' && !officerActivated && getDepositsBalance(world) > 3_000_000) {
    nextOfficerActivated = true;
  }
  const wantsOfficer = config.officer === 'start' || nextOfficerActivated;
  if (wantsOfficer && activeStaffCount(world, 'loan-officer') === 0) {
    hireLoanOfficer(world, config, branchId);
  }
  if (
    config.officer === 'delayed' &&
    nextOfficerActivated &&
    config.lending &&
    !world.services['personal-loans']
  ) {
    send(world, { type: 'service.set', service: 'personal-loans', enabled: true });
  }
  if (config.careful && config.lending) {
    const shouldLend = carefulShouldLend(world, config.carefulCushionBps);
    if (world.services['personal-loans'] !== shouldLend) {
      send(world, { type: 'service.set', service: 'personal-loans', enabled: shouldLend });
    }
  }
  if (config.adaptShocks) {
    const trouble = world.livelihoodShocks.rumour !== null || world.livelihoodShocks.shock !== null;
    const want: Strictness = trouble ? 'strict' : (config.strictness ?? 'normal');
    if (world.loanStrictness !== want) {
      send(world, { type: 'loans.set-strictness', strictness: want });
    }
  }
  if (config.savingsStrategy !== 'fixed') {
    // The idle-deposit study's competitive strategies, replacing the
    // fixed/cut logic entirely: 'match' pays exactly the society's rate
    // each morning, 'minus' pays that rate less the configured margin and
    // never below zero. The rate is the base rate — the figure the town
    // panel headlines as Castlegate's price. Offers are a separate,
    // temporary new-saver promotion in that same panel: matching or
    // undercutting 'Castlegate's rate' reads as the standing price, not
    // as chasing a fortnight's premium paid to every one of the bank's
    // own existing savers.
    const want =
      config.savingsStrategy === 'match'
        ? world.town.rivalSavingsRateBps
        : Math.max(0, world.town.rivalSavingsRateBps - config.savingsMarginBps);
    if (world.savingsRateBps !== want) {
      send(world, { type: 'savings.set-rate', rateBps: want });
    }
  } else if (
    config.savingsCutRateBps !== null &&
    config.savingsCutDepositsPence !== null &&
    getDepositsBalance(world) >= config.savingsCutDepositsPence &&
    world.savingsRateBps !== config.savingsCutRateBps
  ) {
    send(world, { type: 'savings.set-rate', rateBps: config.savingsCutRateBps });
  }
  if (config.adaptRival) {
    // The competitive response, as a human plays it: the bank has a floor it
    // would like to pay — its configured rate, or the cut rate once deposits
    // pass the cut threshold — and it never pays less than Castlegate while
    // the society is above that floor. Matching is enough: parity appeal is
    // 1.0, so price stops pushing savers away, and it is the cheapest
    // defensive posture. When the society cuts back the bank relaxes to its
    // floor at once, since holding an unnecessary rate is pure cost; reviews
    // are weekly, so there is no oscillation to worry about.
    const cutting =
      config.savingsCutRateBps !== null &&
      config.savingsCutDepositsPence !== null &&
      getDepositsBalance(world) >= config.savingsCutDepositsPence;
    const floor = cutting ? config.savingsCutRateBps! : (config.savingsRateBps ?? 200);
    const want = Math.max(floor, world.town.rivalSavingsRateBps);
    if (world.savingsRateBps !== want) {
      send(world, { type: 'savings.set-rate', rateBps: want });
    }
  }
  return nextOfficerActivated;
}

function runSeed(seed: number, config: HarnessConfig, startingCashPence: number): RunResult {
  const world = createWorld({
    seed,
    startingCash: startingCashPence,
    plotId: 'high-street',
    regulatorEnabled: config.regulator,
  });
  if (config.current) {
    buildPaceBank(world, true, { completeLoanDesk: true, tellerCount: 1 });
  } else {
    buildStandardBank(world);
    const ownAfterBuild = getYourMoneyBalance(world);
    if (ownAfterBuild !== config.targetPence) {
      throw new Error(
        `post-build Your money calibration failed: expected ${config.targetPence}, got ${ownAfterBuild}`,
      );
    }
  }
  configureWorld(world, config);

  const snapshots: Partial<Record<number, DaySnapshot>> = {};
  const sampleDays = sampleDaysFor(config.horizonDays);
  const sampleTicks = new Map(sampleDays.map((day) => [day * 1440, day]));
  let closedDay: number | null = null;
  let administrationDay: number | null = null;
  let insolvencyWarningDay: number | null = null;
  let firstRunDay: number | null = null;
  const nightlyLeavers: Array<[number, number, number]> = [];
  const livelihoodEvents: Array<{ type: string; day: number; group: string }> = [];
  const writeOffs: Array<{ day: number; group: string; amountPence: number }> = [];
  const seenRecoveryLoanIds = new Set<string>();
  const rivalRateMoves: Array<{ day: number; direction: 'raise' | 'cut'; rateBps: number }> = [];
  const rivalFeeMoves: Array<{ day: number; direction: 'raise' | 'cut'; feePence: number }> = [];
  const partMoves = { count: 0, amountPence: 0 };
  const closures = { count: 0, amountPence: 0 };
  const leaverDrivers: Record<string, number> = {};
  const seenLogEntries = new Set<object>();
  let rivalOffersStarted = 0;
  let lastRivalRateBps = world.town.rivalSavingsRateBps;
  let lastRivalFeePence = world.town.rivalCurrentAccountFeePence;
  const lastRivalLoanRatesBps = { ...world.town.rivalLoanRatesBps };
  const rivalLoanRateMoves: Array<{
    day: number;
    band: 'low' | 'medium';
    direction: 'raise' | 'cut';
    rateBps: number;
  }> = [];
  const rivalApplications: Array<{
    day: number;
    result: string;
    assessment: string;
    reason: string | null;
    borrowerId: string;
    truth: string | null;
  }> = [];
  const seenRivalApplicationIds = new Set<string>();
  const dailyVisits: Array<{ day: number; byType: Record<string, number> }> = [];
  const dailyCash: RunResult['dailyCash'] = [];
  const dailyVaultCash: RunResult['dailyVaultCashPence'] = [];
  const instalmentsDueAhead: Array<{ day: number; due7Pence: number; due14Pence: number; due28Pence: number }> = [];
  const ledgerSnaps: RunResult['ledgerSnaps'] = {};
  const seenCustomerIds = new Set<string>();
  const visitsToday: Record<string, number> = {};
  const bigWithdrawalsByDay: Record<number, number> = {};
  let visitsDay = 0;
  const runStartMs = Date.now();
  let saveBytesDay9 = 0;
  let saveBytesDay60 = 0;
  const dailyAdvertisedLowBps: Array<{ day: number; yours: number; castlegate: number }> = [];
  const dailyRivalSavings: Array<{
    day: number;
    baseBps: number;
    offerBps: number | null;
    feePence: number;
    economy: string;
    joinersSavings: number;
    leaversSavings: number;
    joinersCurrent: number;
    leaversCurrent: number;
  }> = [];
  const dailyLoansOutstandingPence: Array<{ day: number; outstandingPence: number }> = [];
  const idleDaily: Array<{
    day: number;
    savingsCarryPence: number;
    currentCarryPence: number;
    panelCarryPence: number;
    reconciliationPence: number;
    savingsUnlentPence: number;
    currentUnlentPence: number;
    savingsBalancePence: number;
    currentBalancePence: number;
    unlentPence: number;
    reservesPence: number;
    savingsRateBps: number;
    reserveRateBps: number;
  }> = [];
  let offerWasActive = world.town.rival.offer !== null;
  const applications: Array<{
    day: number;
    group: string;
    result: string;
    assessment: string;
    reason: string | null;
    borrowerId: string | null;
    truth: string | null;
    rememberedHighDay: number | null;
  }> = [];
  const seenApplicationIds = new Set<string>();
  const latestHighAssessmentDayBefore = (
    borrower: { assessments: readonly { day: number; risk: string }[] } | undefined,
    day: number,
  ): number | null => {
    if (borrower === undefined) return null;
    let latest: number | null = null;
    for (const assessment of borrower.assessments) {
      if (assessment.risk !== 'high') continue;
      if (assessment.day > day) continue;
      if (latest === null || assessment.day > latest) latest = assessment.day;
    }
    return latest;
  };
  const groupOfBorrower = (borrowerId: string | null): string => {
    if (borrowerId === null) return 'other';
    return (
      world.town.residents.find((candidate) => candidate.id === borrowerId)?.person.livelihood ??
      'other'
    );
  };
  let minTrust = world.town.trust;
  let staffQuits = 0;
  let shipmentCount = 0;
  let officerActivated = config.officer === 'start';
  const lastMaintenanceDay = { value: worldTimeAtTick(world.tick).day };
  const horizonTick = config.horizonDays * 1440;

  let shockApplied = false;
  let forceShockApplied = false;
  let forceOfferApplied = false;
  let shockCashAfterPence: number | null = null;
  while (world.tick < horizonTick && closedDay === null && administrationDay === null) {
    const events = step(world);
    const time = worldTimeAtTick(world.tick);
    // Shock test (measurement-only): at the midnight entering the shock day,
    // set town trust through the debug command. It stands in for a major piece
    // of bad news; players never see it. Thin- and healthy-cash rows are
    // shaped by the bank's own operating rules (strictness, minimum reserve
    // and the standing cash rule), not by editing the world here.
    if (!shockApplied && config.shockDay !== null && time.day === config.shockDay) {
      shockApplied = true;
      if (config.shockTrust !== null) {
        send(world, { type: 'debug.set-trust', trust: config.shockTrust });
      }
      shockCashAfterPence = getCashBalance(world);
    }
    // Measurement-only forced livelihood shock: at the midnight entering the
    // force day, the shock starts through exactly the production shock-start
    // path, replacing whatever is afoot. Natural scheduling keeps running too
    // — the override rows isolate the shock's effect, they do not need a
    // quiet town.
    // Measurement-only forced offer: starts through the same machinery the
    // nightly scheduler uses, standing in for a game that happens to draw one.
    if (config.forceOfferDay !== null && time.day === config.forceOfferDay && !forceOfferApplied) {
      forceOfferApplied = true;
      forceRivalOffer(world.town.rival, time.day, world.town.rivalSavingsRateBps);
    }
    if (!forceShockApplied && config.forceShockDay !== null && time.day === config.forceShockDay) {
      forceShockApplied = true;
      forceLivelihoodShock(world, config.forceShockGroup as 'trades-and-works', seed % 2, time.day);
      // Recorded like a natural shock so window reconstruction is uniform;
      // the forced flag keeps it out of the frequency measurement.
      livelihoodEvents.push({
        type: 'livelihood.shock',
        day: time.day,
        group: config.forceShockGroup ?? 'other',
      });
    }
    if (events.some((event) => event.type === 'regulator.closed')) {
      closedDay = time.day;
    }
    if (events.some((event) => event.type === 'insolvency.administration')) {
      administrationDay = time.day;
    }
    if (
      insolvencyWarningDay === null &&
      events.some((event) => event.type === 'insolvency.warned')
    ) {
      insolvencyWarningDay = time.day;
    }
    staffQuits += events.filter((event) => event.type === 'staff.quit').length;
    // Shipments are counted at runtime because the ledger transaction history
    // is a capped rolling window: an end-of-run scan undercounts badly. A
    // shipment is a rule or manual order delivery (rush excluded - it is
    // manual-only and never happens in these rows) or a rule-driven
    // collection that actually moved cash.
    shipmentCount +=
      events.filter((event) => event.type === 'cash.delivered' && event.source === 'order').length +
      events.filter((event) => event.type === 'cash.policy-collect' && event.amountPence > 0)
        .length;
    for (const event of events) {
      if (
        event.type === 'livelihood.rumour' ||
        event.type === 'livelihood.shock' ||
        event.type === 'livelihood.rumour-faded'
      ) {
        livelihoodEvents.push({ type: event.type, day: time.day, group: event.group });
      }
    }
    if (time.minuteOfDay === 0) {
      // Midnight resolution: the run criterion is a tenth of all accounts —
      // and at least five in absolute terms — deciding to leave on one
      // night, the same test the sim applies for its run state.
      if (process.env['LEAN_BANK_DEBUG_MIDNIGHTS'] !== undefined) {
        console.error(
          `seed ${seed} day ${time.day}: accts ${world.savingsAccounts.length} ` +
            `leavers ${world.town.lastNightLeavers} joiners ${world.town.lastNightJoiners} ` +
            `trust ${world.town.trust} peak ${world.closingQueuePeakYesterday} ` +
            `run ${world.bankRun.active ? 'ON' : 'off'} ref ${world.customerFiguresYesterday.withdrawalsRefused} ` +
            `served ${world.customerFiguresYesterday.withdrawalsServed}`,
        );
      }
      nightlyLeavers.push([time.day, world.town.lastNightLeavers, world.savingsAccounts.length]);
      minTrust = Math.min(minTrust, world.town.trust);
      // Write-off attribution: a fresh recovery record means a loan was just
      // written off; the borrower id on it leads to the livelihood group.
      for (const recovery of world.pendingRecoveries) {
        if (!seenRecoveryLoanIds.has(recovery.loanId)) {
          seenRecoveryLoanIds.add(recovery.loanId);
          writeOffs.push({
            day: time.day,
            group: groupOfBorrower(recovery.borrowerId),
            amountPence: recovery.outstandingAtDefault,
          });
        }
      }
      for (const application of world.loanApplications) {
        if (!seenApplicationIds.has(application.id)) {
          seenApplicationIds.add(application.id);
          applications.push({
            day: application.day,
            group: groupOfBorrower(application.borrowerId),
            result: application.result,
            assessment: application.assessment,
            reason: application.reason,
            borrowerId: application.borrowerId,
            // Measurement-only reads: the hidden truth is never shown in the
            // game, but attributing outcomes by it is what this harness is
            // for. rememberedHighDay is window-independent raw memory: the
            // latest high rating at or before the application day. Whether it
            // was inside the memory window is the analysis's call, so one run
            // serves every window length.
            truth:
              application.borrowerId === null
                ? null
                : (world.town.residents.find((candidate) => candidate.id === application.borrowerId)
                    ?.creditworthiness ?? null),
            rememberedHighDay:
              application.borrowerId === null
                ? null
                : latestHighAssessmentDayBefore(
                    world.town.residents.find(
                      (candidate) => candidate.id === application.borrowerId,
                    ),
                    application.day,
                  ),
          });
        }
      }
      // Castlegate telemetry. Rate moves come from the state diff; offers,
      // part moves and closure drain come from the log's structured fields —
      // entry objects are stable, so identity tracking survives the cap.
      if (world.town.rivalSavingsRateBps !== lastRivalRateBps) {
        rivalRateMoves.push({
          day: time.day,
          direction: world.town.rivalSavingsRateBps > lastRivalRateBps ? 'raise' : 'cut',
          rateBps: world.town.rivalSavingsRateBps,
        });
        lastRivalRateBps = world.town.rivalSavingsRateBps;
      }
      if (world.town.rivalCurrentAccountFeePence !== lastRivalFeePence) {
        rivalFeeMoves.push({
          day: time.day,
          direction: world.town.rivalCurrentAccountFeePence > lastRivalFeePence ? 'raise' : 'cut',
          feePence: world.town.rivalCurrentAccountFeePence,
        });
        lastRivalFeePence = world.town.rivalCurrentAccountFeePence;
      }
      for (const band of ['low', 'medium'] as const) {
        if (world.town.rivalLoanRatesBps[band] !== lastRivalLoanRatesBps[band]) {
          rivalLoanRateMoves.push({
            day: time.day,
            band,
            direction:
              world.town.rivalLoanRatesBps[band] > lastRivalLoanRatesBps[band] ? 'raise' : 'cut',
            rateBps: world.town.rivalLoanRatesBps[band],
          });
          lastRivalLoanRatesBps[band] = world.town.rivalLoanRatesBps[band];
        }
      }
      for (const application of world.town.rival.loanApplications) {
        if (seenRivalApplicationIds.has(application.id)) continue;
        seenRivalApplicationIds.add(application.id);
        rivalApplications.push({
          day: application.day,
          result: application.result,
          assessment: application.assessment,
          reason: application.reason,
          borrowerId: application.borrowerId,
          truth:
            world.town.residents.find((candidate) => candidate.id === application.borrowerId)
              ?.creditworthiness ?? null,
        });
      }
      if (
        dailyAdvertisedLowBps.length === 0 ||
        dailyAdvertisedLowBps[dailyAdvertisedLowBps.length - 1]?.day !== time.day
      ) {
        dailyAdvertisedLowBps.push({
          day: time.day,
          yours: world.loanRatesBps.low,
          castlegate: world.town.rivalLoanRatesBps.low,
        });
      }
      dailyRivalSavings.push({
        day: time.day,
        baseBps: world.town.rivalSavingsRateBps,
        offerBps: world.town.rival.offer?.rateBps ?? null,
        feePence: world.town.rivalCurrentAccountFeePence,
        economy: world.localEconomy.condition,
        // Tonight's saver-flow decisions, the same tallies Castlegate's own
        // review judges: a joiner is a resident who picked the player, a
        // leaver one who left for the society — the competitive flow the
        // fix comparison is about.
        joinersSavings: world.town.lastNightJoinersByProduct.savings,
        leaversSavings: world.town.lastNightLeaversByProduct.savings,
        joinersCurrent: world.town.lastNightJoinersByProduct.current,
        leaversCurrent: world.town.lastNightLeaversByProduct.current,
      });
      {
        // The idle-pile split at the same midnight cadence: measurement-only,
        // reading the live state exactly as the Bank panel does.
        // The throwaway fix-B sim carries the reserve rate on the world;
        // the shipped sim has no such field, and the probe falls back to the
        // constant — identical behaviour on every fixed-rate run.
        const reserveRateProbe =
          (world as { reserveRateBps?: number }).reserveRateBps ?? RESERVE_ANNUAL_RATE_BPS;
        const split = splitIdleCarryPence(world, reserveRateProbe);
        idleDaily.push({
          day: time.day,
          savingsCarryPence: split.savingsCarryPence,
          currentCarryPence: split.currentCarryPence,
          panelCarryPence: split.panelCarryPence,
          reconciliationPence: split.reconciliationPence,
          savingsUnlentPence: split.savingsUnlentPence,
          currentUnlentPence: split.currentUnlentPence,
          savingsBalancePence: savingsBalancePence(world),
          currentBalancePence: currentBalancePence(world),
          unlentPence: unlentDepositsPence(world),
          reservesPence: split.savingsReservesPence + split.currentReservesPence,
          savingsRateBps: world.savingsRateBps,
          reserveRateBps: reserveRateProbe,
        });
      }
      const offerActive = world.town.rival.offer !== null;
      if (offerActive && !offerWasActive) rivalOffersStarted += 1;
      offerWasActive = offerActive;
      for (const entry of world.town.log) {
        if (seenLogEntries.has(entry)) continue;
        seenLogEntries.add(entry);
        if (entry.kind === 'moved' && entry.amountPence !== null) {
          partMoves.count += 1;
          partMoves.amountPence += entry.amountPence;
        } else if (entry.kind === 'left') {
          closures.count += 1;
          if (entry.driver !== null) {
            leaverDrivers[entry.driver] = (leaverDrivers[entry.driver] ?? 0) + 1;
          }
        }
      }
      if (
        firstRunDay === null &&
        world.savingsAccounts.length > 0 &&
        world.town.lastNightLeavers / world.savingsAccounts.length >= 0.1 &&
        world.town.lastNightLeavers >= BANK_RUN_RULES.leaverWaveMinimumAccounts
      ) {
        firstRunDay = time.day;
      }
    }
    if (time.minuteOfDay === 1439) {
      // End-of-day loan book, before the coming midnight's interest accrual:
      // summing this series gives the pence-days denominator for realized
      // yield, without the growth bias of a single late snapshot.
      dailyLoansOutstandingPence.push({
        day: time.day,
        outstandingPence: getTotalOutstandingLoans(world),
      });
      // Closure payouts accumulate per day and reset at the midnight rollover,
      // so they are read at the day's last minute: exactly the money that left
      // the bank with closed accounts, however the closing visits were paid.
      closures.amountPence +=
        world.town.depositMovementToday.savings.closedPence +
        world.town.depositMovementToday.current.closedPence;
      const figures = world.customerFiguresToday;
      dailyCash.push({
        day: time.day,
        paidInPence: figures.paidIn,
        withdrawnPence: figures.withdrawn,
        booked: figures.withdrawalsBooked,
        limited: figures.withdrawalsLimited,
        refused: figures.withdrawalsRefused,
        served: figures.withdrawalsServed,
        gaveUp: figures.gaveUp,
        unserved: figures.unservedAtClosing,
      });
      dailyVaultCash.push({
        day: time.day,
        vaultCashPence: getVaultCashBalance(world, getActiveBranch(world)),
      });
      // Second study, liquidity: the instalment money contractually due over
      // the coming 7, 14 and 28 days — the known outflows side of the
      // liquidity position, read forward from the loan book as a player
      // with a ledger could. Inflow, strictly speaking, since instalments
      // are money coming IN; the outflow side is deposit walking, which the
      // balances already capture. Kept as its own series so the pre-run
      // position can be read without a rerun.
      let due7 = 0;
      let due14 = 0;
      let due28 = 0;
      for (const loan of world.loans) {
        if (loan.termMonths === undefined || loan.nextInstalmentDay === undefined) continue;
        const gap = loan.nextInstalmentDay - time.day;
        const monthlyPrincipal = Math.floor(loan.amount / loan.termMonths);
        if (gap >= 0 && gap <= 28) due28 += monthlyPrincipal;
        if (gap >= 0 && gap <= 14) due14 += monthlyPrincipal;
        if (gap >= 0 && gap <= 7) due7 += monthlyPrincipal;
      }
      instalmentsDueAhead.push({ day: time.day, due7Pence: due7, due14Pence: due14, due28Pence: due28 });
    }
    if (time.minuteOfDay === 8 * 60 && time.day !== lastMaintenanceDay.value) {
      officerActivated = maintainMorning(world, config, officerActivated);
      lastMaintenanceDay.value = time.day;
    }
    // Visit counting: a customer appears in exactly one branch's list from
    // walking-in until they leave, so first sight of an id is its arrival.
    if (time.day !== visitsDay) {
      if (visitsDay !== 0) dailyVisits.push({ day: visitsDay, byType: { ...visitsToday } });
      for (const key of Object.keys(visitsToday)) delete visitsToday[key];
      visitsDay = time.day;
      seenCustomerIds.clear();
    }
    for (const branch of world.branches) {
      for (const customer of branch.customers) {
        if (seenCustomerIds.has(customer.id)) continue;
        seenCustomerIds.add(customer.id);
        visitsToday[customer.visitType] = (visitsToday[customer.visitType] ?? 0) + 1;
        if (
          (customer.transactionType === 'withdraw' || customer.transactionType === 'close') &&
          customer.visitType !== 'cash-draw' &&
          customer.visitType !== 'collection' &&
          customer.transactionAmount >= BIG_WITHDRAWAL_PENCE
        ) {
          bigWithdrawalsByDay[time.day] = (bigWithdrawalsByDay[time.day] ?? 0) + 1;
        }
      }
    }
    const sampleDay = sampleTicks.get(world.tick);
    if (sampleDay !== undefined) {
      snapshots[sampleDay] = snapshot(world);
      ledgerSnaps[sampleDay] = {
        reserveInterestPence: -ledgerBalance(world, ACCOUNT_IDS.interestIncome),
        currentFeesPence: -ledgerBalance(world, ACCOUNT_IDS.feeIncome),
        savingsInterestPence: ledgerBalance(world, ACCOUNT_IDS.interestExpense),
        wagesPence: ledgerBalance(world, ACCOUNT_IDS.wages),
        // Second study: the remaining cumulative lines, so year-window
        // economics can be read by differencing sample days without reruns.
        loanInterestPence: -ledgerBalance(world, ACCOUNT_IDS.loanInterestIncome),
        writeOffsPence: ledgerBalance(world, ACCOUNT_IDS.loanLosses),
        recoveriesPence: -ledgerBalance(world, ACCOUNT_IDS.recoveries),
        deliveryFeesPence: ledgerBalance(world, ACCOUNT_IDS.transitFees),
        tellerCount: activeStaffCount(world, 'teller'),
        officerCount: activeStaffCount(world, 'loan-officer'),
        policyMinPence: getActiveBranch(world).cashPolicy.minVaultPence,
        policyMaxPence: getActiveBranch(world).cashPolicy.maxVaultPence,
        policyAuto: getActiveBranch(world).cashPolicy.auto,
        noticeEnabled: getActiveBranch(world).noticeThreshold.enabled,
      };
    }
    if (time.day === 9 && time.minuteOfDay === 0 && saveBytesDay9 === 0) {
      saveBytesDay9 = serialise(world).length;
    }
    if (time.day === 60 && time.minuteOfDay === 0 && saveBytesDay60 === 0) {
      saveBytesDay60 = serialise(world).length;
    }
    if (closedDay !== null || administrationDay !== null) break;
  }

  const finalSnapshot = snapshot(world);
  const filledSnapshots: Record<number, DaySnapshot> = {};
  for (const day of sampleDays) {
    filledSnapshots[day] = snapshots[day] ?? finalSnapshot;
  }
  const elapsedDays = Math.max(world.tick / 1440, 1 / 1440);
  const nameCounts = new Map<string, number>();
  for (const resident of world.town.residents) {
    nameCounts.set(resident.person.name, (nameCounts.get(resident.person.name) ?? 0) + 1);
  }
  let duplicateNames = 0;
  for (const count of nameCounts.values()) {
    if (count > 1) duplicateNames += 1;
  }
  if (visitsDay !== 0) dailyVisits.push({ day: visitsDay, byType: { ...visitsToday } });
  const moneyFlows =
    (world as unknown as { moneyFlows?: Record<string, unknown> }).moneyFlows ?? null;
  const cashOrderCount = world.ledger.transactions.filter(
    (transaction) => transaction.description === 'Cash order delivery',
  ).length;
  return {
    cashOrderCount,
    shipmentCount,
    dailyVaultCashPence: dailyVaultCash,
    instalmentsDueAhead,
    bigWithdrawalsByDay,
    dailyVisits,
    dailyCash,
    ledgerSnaps,
    moneyFlows,
    stepMsPerDay: (Date.now() - runStartMs) / Math.max(world.tick / 1440, 1),
    saveBytesDay9,
    saveBytesDay60,
    seed,
    closedDay,
    administrationDay,
    insolvencyWarningDay,
    firstRunDay,
    shockCashAfterPence,
    nightlyLeavers,
    livelihoodEvents,
    writeOffs,
    applications,
    rivalRateMoves,
    rivalFeeMoves,
    rivalLoanRateMoves,
    rivalApplications,
    dailyAdvertisedLowBps,
    dailyRivalSavings,
    idleDaily,
    dailyLoansOutstandingPence,
    rivalOffersStarted,
    partMoves,
    closures,
    leaverDrivers,
    duplicateNames,
    minTrust,
    staffQuits,
    elapsedDays,
    snapshots: filledSnapshots,
    perDayPence: {
      loanInterest: -ledgerBalance(world, ACCOUNT_IDS.loanInterestIncome) / elapsedDays,
      reserveInterest: -ledgerBalance(world, ACCOUNT_IDS.interestIncome) / elapsedDays,
      currentFees: -ledgerBalance(world, ACCOUNT_IDS.feeIncome) / elapsedDays,
      savingsInterest: ledgerBalance(world, ACCOUNT_IDS.interestExpense) / elapsedDays,
      wages: ledgerBalance(world, ACCOUNT_IDS.wages) / elapsedDays,
      deliveryFees: ledgerBalance(world, ACCOUNT_IDS.transitFees) / elapsedDays,
      writeOffs: ledgerBalance(world, ACCOUNT_IDS.loanLosses) / elapsedDays,
      recoveries: -ledgerBalance(world, ACCOUNT_IDS.recoveries) / elapsedDays,
    },
    emergencyInterestPence: ledgerBalance(world, ACCOUNT_IDS.emergencyBorrowingInterest),
  };
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle] ?? null;
  return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

function mean(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0) / Math.max(values.length, 1);
}

function summarise(results: readonly RunResult[], sampleDays: readonly number[]) {
  const closingDays = results.flatMap((result) =>
    result.closedDay === null ? [] : [result.closedDay],
  );
  const perDayKeys = [
    'loanInterest',
    'reserveInterest',
    'currentFees',
    'savingsInterest',
    'wages',
    'deliveryFees',
    'writeOffs',
    'recoveries',
  ] as const;
  return {
    runs: results.length,
    closedBy60: results.filter((result) => result.closedDay !== null && result.closedDay <= 60)
      .length,
    closedBy120: results.filter((result) => result.closedDay !== null).length,
    medianClosingDay: median(closingDays),
    closedByAdministration: results.filter((result) => result.administrationDay !== null).length,
    insolvencyWarnings: results.filter((result) => result.insolvencyWarningDay !== null).length,
    medianAdministrationDay: median(
      results.flatMap((result) =>
        result.administrationDay === null ? [] : [result.administrationDay],
      ),
    ),
    runsWithRun: results.filter((result) => result.firstRunDay !== null).length,
    medianMinTrust: median(results.map((result) => result.minTrust)),
    lowestMinTrust: Math.min(...results.map((result) => result.minTrust)),
    runsWithStaffQuits: results.filter((result) => result.staffQuits > 0).length,
    totalStaffQuits: results.reduce((total, result) => total + result.staffQuits, 0),
    ownMoneyPence: Object.fromEntries(
      sampleDays.map((day) => [
        day,
        median(results.map((result) => result.snapshots[day]?.ownMoneyPence ?? 0)),
      ]),
    ),
    loansOutstandingDay60Pence: median(
      results.map((result) => result.snapshots[60]?.loansOutstandingPence ?? 0),
    ),
    depositsDay60Pence: median(results.map((result) => result.snapshots[60]?.depositsPence ?? 0)),
    meanPerDayPence: Object.fromEntries(
      perDayKeys.map((key) => [key, mean(results.map((result) => result.perDayPence[key]))]),
    ),
  };
}

function pounds(pence: number | null): string {
  return pence === null ? '—' : `£${(pence / 100).toFixed(0)}`;
}
const config = parseArgs(process.argv.slice(2));
// The prototype economy is a process-wide switch set once here, before any
// world exists. Off by default; the default game's determinism is untouched.
if (config.oneClock) {
  setOneClockEconomy(true);
  ONE_CLOCK_LEVERS.arrangementFeeBps = config.ocFeeBps;
  ONE_CLOCK_LEVERS.tellerWageScale = config.ocTellerWageScale;
  ONE_CLOCK_LEVERS.officerWageScale = config.ocOfficerWageScale;
  ONE_CLOCK_LEVERS.borrowShareScale = config.ocBorrowScale;
  ONE_CLOCK_LEVERS.savingsScale = config.ocSavingsScale;
  ONE_CLOCK_LEVERS.disableBankRuns = config.ocRunsOff;
  ONE_CLOCK_LEVERS.openDaysPerWeek = config.ocOpenDays;
  ONE_CLOCK_LEVERS.singleStaffHybrid = config.ocSingleStaff;
  ONE_CLOCK_LEVERS.missedInstalmentFeePence = config.ocMissedFeePence;
  ONE_CLOCK_LEVERS.arrangementFeeInChoice = config.ocFeeInChoice;
}
// Tuning overrides mutate the module-level rules for this process only; nothing
// in normal play ever does this. Keys that are not part of BANK_RUN_RULES are
// rejected so a typo cannot silently tune nothing.
for (const [key, value] of Object.entries(config.bankRunRuleOverrides)) {
  if (!(key in BANK_RUN_RULES)) throw new Error(`unknown bank-run rule: ${key}`);
  (BANK_RUN_RULES as unknown as Record<string, number>)[key] = value;
}
for (const [key, value] of Object.entries(config.livelihoodRuleOverrides)) {
  if (!(key in LIVELIHOOD_SHOCK_RULES)) throw new Error(`unknown livelihood rule: ${key}`);
  (LIVELIHOOD_SHOCK_RULES as unknown as Record<string, number>)[key] = value;
}
for (const [key, value] of Object.entries(config.rivalRuleOverrides)) {
  if (!(key in RIVAL_RULES)) throw new Error(`unknown rival rule: ${key}`);
  (RIVAL_RULES as unknown as Record<string, number>)[key] = value;
}
const costs = buildCostPence();
const startingCashPence = config.targetPence + costs.standardPence;
let buildError: string | null = null;
try {
  const validation = createWorld({
    seed: config.seedStart,
    startingCash: startingCashPence,
    plotId: 'high-street',
  });
  if (config.current) {
    buildPaceBank(validation, true, { completeLoanDesk: true, tellerCount: 1 });
  } else {
    buildStandardBank(validation);
  }
} catch (error) {
  buildError = error instanceof Error ? error.message : String(error);
}

if (buildError !== null) {
  const skipped = {
    label: config.label,
    config,
    skipped: true,
    reason: buildError,
    startingCashPence,
    buildCostPence: costs,
  };
  console.log(JSON.stringify(skipped, null, config.json ? 0 : 2));
} else {
  const results: RunResult[] = [];
  for (let seed = config.seedStart; seed < config.seedStart + config.seedCount; seed += 1) {
    results.push(runSeed(seed, config, startingCashPence));
  }
  const output = {
    label: config.label,
    config,
    skipped: false,
    startingCashPence,
    buildCostPence: costs,
    summary: summarise(results, sampleDaysFor(config.horizonDays)),
    runs: results,
  };
  if (config.json) {
    console.log(JSON.stringify(output));
  } else {
    const summary = output.summary;
    console.log(
      `${config.label}: target ${pounds(config.targetPence)}, starting cash ${pounds(startingCashPence)}`,
    );
    console.log(
      `closed by 60/120: ${summary.closedBy60}/${summary.closedBy120} of ${summary.runs}; median closing day ${summary.medianClosingDay ?? '—'}`,
    );
    console.log(
      `insolvency warnings: ${summary.insolvencyWarnings}/${summary.runs}; administration: ${summary.closedByAdministration}/${summary.runs}, median day ${summary.medianAdministrationDay ?? '—'}; staff quits: ${summary.totalStaffQuits} in ${summary.runsWithStaffQuits} runs; bank runs: ${summary.runsWithRun}/${summary.runs}, median lowest trust ${summary.medianMinTrust ?? '—'}`,
    );
    console.log(
      `median own money by sample day: ${sampleDaysFor(config.horizonDays)
        .map((day) => `d${day} ${pounds(summary.ownMoneyPence[String(day)] as number | null)}`)
        .join(' / ')}`,
    );
    console.log(
      `day-60 median loans/deposits: ${pounds(summary.loansOutstandingDay60Pence)} / ${pounds(summary.depositsDay60Pence)}`,
    );
    console.log(`mean pence per day: ${JSON.stringify(summary.meanPerDayPence)}`);
    console.log('JSON:');
    console.log(JSON.stringify(output, null, 2));
  }
}
