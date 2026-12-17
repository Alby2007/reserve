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

export const DEFAULT_STARTING_CASH_PENCE = 15_000_000;
export const LEDGER_TRANSACTION_HISTORY_LIMIT = 1_000;
/**
 * Save format history of note: 47 → 48 removes the latent borrower pool and
 * fixed population in favour of the town register (residents on the town
 * state, accounts and visits tied to residents by id, the arrival stream).
 * 48 → 49 makes Castlegate a lender: credit memory entries gain lender tags,
 * the resident loan-setback memory arrives, and the world stores the
 * society's rates, loan book, applications, season lending tallies and the
 * two dedicated streams. There is no conversion either time: older saves
 * fail the version check.
 */
export const SAVE_VERSION = 50;

export const DEFAULT_PLOT_WIDTH = 40;
export const DEFAULT_PLOT_HEIGHT = 30;
export const FLOOR_COST_PENCE = 10_000;
export const FOUNDATION_COST_PREMIUM_PENCE = 10_000;
export const WALL_COST_PENCE = 35_000;
export const DOOR_COST_PREMIUM_PENCE = 150_000;

export const VAULT_DOOR_COST_PREMIUM_PENCE = 1_000_000;
export const TELLER_COUNTER_COST_PENCE = 200_000;
/** Flat fee per armored-truck shipment, charged at execution in both directions. */
export const TRANSIT_FEE_PENCE = 3_000;

/** Flat fee for a same-day rush cash delivery, charged when ordered. Steep by
 * design: rush is for emergencies, not routine liquidity management. */
export const RUSH_DELIVERY_FEE_PENCE = 50_000;

/** Ticks (minutes) between a rush cash order and its arrival, at any time of
 * day including outside opening hours. */
export const RUSH_DELIVERY_MINUTES = 120;
export const CHAIR_COST_PENCE = 15_000;
export const DESK_COST_PENCE = 60_000;
export const FILING_CABINET_COST_PENCE = 40_000;
export const SAFE_COST_PENCE = 800_000;
export const VAULT_CAPACITY_PER_SAFE_PENCE = 10_000_000;

/** Per-counter desk cash capacity (£10,000) — deposits fill the desk, and at
 * capacity the teller ferries the excess above mid-band to the vault. The band
 * width (capacity minus float) must be several times the maximum single
 * transaction (£2,000) so trips are driven by net drift rather than
 * single-transaction volatility. */
export const DESK_CASH_CAPACITY_PENCE = 1_000_000;
/** Minimum operating float each teller desk keeps at all times (£1,000) — a
 * desk below float at the start of the shift is refilled toward mid-band. */
export const DESK_CASH_FLOAT_PENCE = 100_000;
/** Player-tunable per-counter band bounds: capacity steps in £500 between
 * £2,000 (one maximum transaction — the floor of sane) and £40,000; float
 * steps in £100 with only coherence enforced (zero or more, strictly below
 * capacity — a thin band is the player's own tradeoff, not invalid input). */
export const MIN_COUNTER_CASH_CAPACITY_PENCE = 200_000;
export const MAX_COUNTER_CASH_CAPACITY_PENCE = 4_000_000;
export const COUNTER_CASH_CAPACITY_STEP_PENCE = 50_000;
export const COUNTER_CASH_FLOAT_STEP_PENCE = 10_000;
/** Ticks (minutes) for a vault door to grind open — slow, and it blocks
 * passage until fully open. */
export const VAULT_DOOR_OPEN_TICKS = 6;
/** Ticks for a vault door to close once the vault stands empty — quick. */
export const VAULT_DOOR_CLOSE_TICKS = 2;
/** Ticks for a safe to open while the teller stands at it. */
export const SAFE_OPEN_TICKS = 4;
/** Ticks for a safe to close after the transfer — very quick. */
export const SAFE_CLOSE_TICKS = 1;

export const TELLER_DAILY_WAGE_PENCE = 8_000;
export const LOAN_OFFICER_DAILY_WAGE_PENCE = 12_000;

/** Uncalibrated staff-quality placeholders for the future candidate pool. The
 * overlap is deliberate: rarity shifts the expected budget, it does not create
 * non-overlapping quality classes. Weights are basis points summing to 10,000. */
export const STAFF_RARITY_MEAN_RATING_BANDS = {
  common: [25, 60],
  skilled: [45, 75],
  rare: [65, 90],
  legendary: [85, 100],
} as const;
export const STAFF_RARITY_WEIGHT_BPS = {
  common: 6_000,
  skilled: 2_800,
  rare: 1_000,
  legendary: 200,
} as const;

/** Uncalibrated staff-candidate timing placeholders. One game day is 288 real
 * seconds at 1x and 72 seconds at 4x. Jitters are inclusive whole-day maxima. */
export const STAFF_CANDIDATE_SLOTS_PER_ROLE = 3;
export const STAFF_CANDIDATE_EXPIRY_DAYS = 8;
export const STAFF_REFILL_AFTER_HIRE_DAYS = 2;
export const STAFF_REFILL_AFTER_HIRE_JITTER_DAYS = 2;
export const STAFF_REFILL_AFTER_PASS_DAYS = 3;
export const STAFF_REFILL_AFTER_PASS_JITTER_DAYS = 3;
export const STAFF_REFILL_AFTER_EXPIRY_DAYS = 2;
export const STAFF_REFILL_AFTER_EXPIRY_JITTER_DAYS = 2;

export const SHIFT_START_MINUTE = 8 * 60 + 30;
export const SHIFT_END_MINUTE = 17 * 60;
export const EXIT_TIMEOUT_TICKS = 30;

export const CUSTOMER_ARRIVAL_WEIGHTED_MINUTES = 570;
export const CUSTOMER_ARRIVAL_START_MINUTE = 9 * 60;
export const CUSTOMER_ARRIVAL_END_MINUTE = 16 * 60 + 30;
export const CUSTOMER_PEAK_START_MINUTE = 12 * 60;
export const CUSTOMER_PEAK_END_MINUTE = 14 * 60;
export const CUSTOMER_MIN_SERVICE_TICKS = 4;
export const CUSTOMER_SERVICE_SPAN_TICKS = 7;
export const CUSTOMER_MIN_PATIENCE_TICKS = 15;
export const CUSTOMER_PATIENCE_SPAN_TICKS = 16;
export const CUSTOMER_UNSTAFFED_WAIT_TICKS = 10;
export const CUSTOMER_ENTRY_EXTRA_STEPS = 10;
export const LOAN_MIN_INTERVIEW_TICKS = 20;
export const LOAN_INTERVIEW_SPAN_TICKS = 21;
export const LOAN_MIN_PATIENCE_TICKS = 30;
export const LOAN_PATIENCE_SPAN_TICKS = 31;

export const DEFAULT_LOAN_RATE_BPS = 700;
export const MIN_LOAN_RATE_BPS = 100;
export const MAX_LOAN_RATE_BPS = 2000;
export const LOAN_RATE_STEP_BPS = 25;
/**
 * Borrower population derivation. Ashcombe has 2,000 people; the pool of 300
 * latent borrowers is roughly one in seven townsfolk — the share who would
 * ever consider a bank loan. Activation is calibrated for early-game parity
 * with the retired aggregate model's 4 visits/day at rate parity: at 700bps
 * half the triangular threshold pool (~150 borrowers) is in-market, so a
 * per-borrower daily visit probability of 4/150 ~ 0.027 reproduces the old
 * pacing while composition stays hidden and depleting. Cooling-off of 90 days
 * after repayment caps sustainable throughput near pool/(term+cooling) ~ 2
 * loans/day — finite demand by construction. Refresh of 0.3 entrants/day in
 * expectation keeps the long game alive well below that throughput, so the
 * pool never refills fast enough to re-create infinite demand.
 */
export const BORROWER_POOL_SIZE = 300;
export const BORROWER_RATE_THRESHOLD_MIN_BPS = 550;
export const BORROWER_RATE_THRESHOLD_SPAN_BPS = 300;
export const BORROWER_DAILY_VISIT_PROBABILITY = 0.027;
export const BORROWER_REPAYMENT_COOLING_OFF_DAYS = 90;
export const BORROWER_DEFAULTER_COOLING_OFF_DAYS = 730;
/** Short absence after the applicant themselves declines the quoted rate. */
export const BORROWER_RATE_REFUSAL_COOLING_OFF_DAYS = 14;
/**
 * How long the bank's own credit memory binds underwriting: under Normal and
 * Strict, a borrower this bank rated high risk within this many days is
 * treated as high risk whatever today's interview says. A rating exactly this
 * many days old still counts; one day older and the borrower is judged on
 * today's interview again. Loose never consults the memory.
 */
export const BORROWER_HIGH_RISK_MEMORY_DAYS = 90;
/** Risk tolerance shifts applied deterministically to the drawn raw threshold. */
export const BORROWER_RATE_TOLERANCE_MEDIUM_BPS = 150;
export const BORROWER_RATE_TOLERANCE_HIGH_BPS = 600;
/** Fixed-point endpoints of the adverse-selection multiplier: raw rate
 * tolerance scales a borrower's default chance from 0.67x to 1.33x, centred
 * at exactly 1.0x. */
export const ADVERSE_SELECTION_BASE_BPS = 6_700;
export const ADVERSE_SELECTION_SPAN_BPS = 6_600;
export const BORROWER_DAILY_REFRESH_CHANCE = 0.3;
/** Hard cap on the daily refresh probability whatever trust and the economy
 * do: growth is earned, but demand is never near-certain. */
export const BORROWER_REFRESH_CHANCE_CAP = 0.95;
/** Absolute ceiling on the latent borrower pool. Bounds demand so even a
 * trusted bank in a strong economy cannot grow the town without limit. */
export const BORROWER_POOL_MAX = 600;
export const DEFAULT_LOAN_MINIMUM_RESERVE_PENCE = 1_000_000;
export const LOAN_MIN_AMOUNT_PENCE = 100_000;
export const LOAN_AMOUNT_STEP_PENCE = 10_000;
export const LOAN_AMOUNT_STEPS = 141;
/** Hard ceiling on any single loan, ask or offered (£25,000). Band caps default
 * to this and the population-borrower ask formula clamps to it. */
export const LOAN_MAX_AMOUNT_PENCE = 2_500_000;
/** Population-borrower ask sizing: the per-borrower maximum is
 * (base + span x hidden means) scaled by the local economy, clamped to
 * [LOAN_MIN_AMOUNT_PENCE, LOAN_MAX_AMOUNT_PENCE]. Means is centred at
 * 0.68/0.45/0.22 for low/medium/high creditworthiness, so wealthier — and
 * therefore typically lower-risk — borrowers ask for more. Base and span are
 * calibrated so fresh-pool mean asks at a steady economy land near
 * £10,000/£8,000/£5,500 per band. */
export const LOAN_ASK_BASE_MAX_PENCE = 520_000;
export const LOAN_ASK_MEANS_SPAN_PENCE = 2_135_000;
export const LOAN_TERM_CHOICES_DAYS = [28, 56, 84] as const;
export const LOAN_LOW_RISK_WEIGHT = 45;
export const LOAN_MEDIUM_RISK_WEIGHT = 30;
export const LOAN_DEFAULT_CHANCE_LOW = 0.02;
export const LOAN_DEFAULT_CHANCE_MEDIUM = 0.06;
export const LOAN_DEFAULT_CHANCE_HIGH = 0.18;
export const LOAN_APPLICATION_HISTORY_LIMIT = 200;

/**
 * Starting recovery-model constants. Recovery noise below the zero threshold
 * means no recoverable assets are found. Otherwise the noise is rescaled to
 * [0,1) and square-rooted, so small recoveries are common but large ones are
 * possible. Means exponent 0.2 preserves a visible but noisy relationship with
 * borrower means; the 20% collection cost is deducted from the gross recovery.
 */
export const LOAN_RECOVERY_DELAY_MIN_DAYS = 7;
export const LOAN_RECOVERY_DELAY_SPAN_DAYS = 36;
export const LOAN_RECOVERY_MAX_GROSS_SHARE = 0.85;
export const LOAN_RECOVERY_ZERO_NOISE_THRESHOLD = 0.15;
export const LOAN_RECOVERY_MEANS_EXPONENT = 0.2;
export const LOAN_RECOVERY_NOISE_EXPONENT = 0.5;
export const LOAN_RECOVERY_COLLECTION_COST_SHARE = 0.2;

export const DAYS_PER_YEAR = 28;
export const INTEREST_DENOMINATOR = 10_000 * DAYS_PER_YEAR;
// Not a hard ceiling on competitive saver rates: Castlegate can price below
// this in downturns, and deliberate underpricing can create a small positive
// parking spread. Measurement shows that spread small beside net lending yield
// after write-offs, so loans remain the profitable use of money when borrowers
// exist. Current-account float earning this rate is intentional.
export const RESERVE_ANNUAL_RATE_BPS = 200;
// Emergency borrowing from the central bank: the facility is secured against
// the loan book, each active loan counting for a share of its outstanding
// amount by the band it was priced at, and priced at a penalty spread above
// the reserve rate, so it is a lifeline and never cheap funding.
export const EMERGENCY_SECURITY_SHARE_LOW_BPS = 6_000;
export const EMERGENCY_SECURITY_SHARE_MEDIUM_BPS = 5_000;
export const EMERGENCY_SECURITY_SHARE_HIGH_BPS = 3_000;
// The lender lends for a term, reviews on the due day, and gives a called
// bank a short window to repay before it takes loans.
export const EMERGENCY_LOAN_TERM_DAYS = 14;
export const EMERGENCY_CALL_DAYS = 3;
export const EMERGENCY_BORROWING_PENALTY_BPS = 600;
export const EMERGENCY_BORROWING_STEP_PENCE = 10_000;
export const DEFAULT_SAVINGS_RATE_BPS = 200;
export const ASHCOMBE_POPULATION = 2_000;
export const RIVAL_NAME = 'Castlegate Building Society';
export const RIVAL_SAVINGS_RATE_BPS_FIXED = 200;
export const RIVAL_CURRENT_ACCOUNT_FEE_PENCE = 100;
export const DEFAULT_CURRENT_ACCOUNT_FEE_PENCE = 100;
export const MAX_CURRENT_ACCOUNT_FEE_PENCE = 300;
export const CURRENT_ACCOUNT_FEE_STEP_PENCE = 25;
export const STARTING_TRUST = 40;
export const MAX_SAVINGS_RATE_BPS = 1000;
export const SAVINGS_RATE_STEP_BPS = 25;
export const ACCOUNTS_PER_FILING_CABINET = 100;
export const MIN_FIRST_DEPOSIT_PENCE = 10_000;
export const FIRST_DEPOSIT_SPAN_PENCE = 190_001;
export const MIN_CURRENT_FIRST_DEPOSIT_PENCE = 50_00;
export const CURRENT_FIRST_DEPOSIT_SPAN_PENCE = 750_01;

export const REGULATOR_HEALTHY_CUSHION_BPS = 800;
export const REGULATOR_NOTICE_CUSHION_BPS = 500;
export const REGULATOR_NOTICE_DAYS = 14;
export const REGULATOR_REPEAT_NOTICE_WINDOW_DAYS = 14;
export const REGULATOR_REPEAT_NOTICE_DAYS = 7;
export const REGULATOR_CLEAR_MIDNIGHTS = 3;
// Bank runs. Bad news costs trust straight away, a visible withdrawal queue
// costs more the longer it gets, and the daily cap on accounts deciding to
// leave rises as trust collapses. These are plain data rather than constants
// so the tuning harness and the fixed-seed attribution proofs can vary them in
// process; nothing in normal play ever mutates them.
export const BANK_RUN_RULES = {
  trustCostNoticeServed: 8,
  trustCostLenderCalled: 10,
  trustCostLoansTaken: 15,
  trustCostInsolvencyWarned: 20,
  queueThreshold: 6,
  queueTrustCostPerPerson: 2,
  queueTrustCostCapPerNight: 15,
  leaverCapShareNormal: 0.15,
  leaverCapShareAtZeroTrust: 0.3,
  leaverCapTrustFloor: 20,
  // A run wave must also be this many accounts in absolute terms: one closure
  // in a small new bank is not a run.
  leaverWaveMinimumAccounts: 5,
};

/**
 * Castlegate Building Society — the living rival. Plain data rather than
 * constants so the tuning harness can vary them in process, the same approach
 * as BANK_RUN_RULES; nothing in normal play ever mutates them. Castlegate is
 * sleepy: it reviews its terms once a game season and acts only some of the
 * time even when a trigger is met.
 */
export const RIVAL_RULES = {
  /** Days between reviews — one game season. */
  reviewPeriodDays: 7,
  /** Chance a triggered review actually moves; the rest of the time it holds.
   * Under the revised rules a trigger is scarce — the society only competes
   * when it is losing on price, and against a parity player that barely
   * happens — so every trigger acts. Even then the frequency only reaches the
   * bottom of the brief's two-to-five band (mean ~1.7-2.1 per 120 days, with
   * a third or more of games entirely static). Lower chances measured worse:
   * a half sits under one move a quarter. The sleepiness now lives in the
   * trigger conditions and the one-step-a-season bound, not the roll. */
  reviewActChance: 1,
  /** A review counts as losing when net joiners that season reach whichever
   * is larger of this many people or the share of the player's accounts. */
  losingMinPeople: 3,
  losingAccountShare: 0.02,
  /** How many one-step moves the weak-economy shave may make beyond the
   * society's normal savings rate or current-account fee. Without the gate a
   * months-long soft or slump spell walks both prices to their hard bounds,
   * long after the extra caution has any meaning. The gate is a rule boundary,
   * not a state clamp: prices already beyond it are left alone until the
   * economy improves, then recover toward normal. */
  weakEconomyMaxSteps: 2,
  savingsStepBps: 25,
  savingsMinBps: 100,
  savingsMaxBps: 350,
  /** Loan rate review step — a quarter point, the same granularity as the
   *  savings moves. Bounds live in town data, keyed by town id. */
  loanStepBps: 25,
  feeStepPence: 25,
  feeMinPence: 50,
  feeMaxPence: 200,
  /** Nightly chance an offer starts while none is running. Offers cost the
   * player nothing to see: no card, no notice, just the town panel and log. */
  offerNightlyChance: 1 / 46,
  offerDurationDays: 14,
  offerPremiumBps: 100,
  /** Rate-chasers: the rival rate (including any offer) must beat the
   * player's savings rate by at least this much before bargain-hunters
   * start moving part of their money. */
  partMoveGapBps: 50,
  partMoveNightlyChance: 0.02,
  partMoveMinShare: 0.25,
  partMoveMaxShare: 0.5,
  partMoveCooldownDays: 14,
  logKeepLines: 50,
};

/**
 * Livelihood rumours and shocks — starting values for the section 5 tuning.
 * The inception chances produce on average one serious shock per 120 days
 * once rumour resolution is accounted for: a rumour resolves into a shock
 * two times in three, and unannounced shocks are rare enough that three
 * quarters of shocks are rumour-preceded. All inceptions pause while a
 * rumour or shock is active, so measured rates run slightly below the raw
 * chances; the measurement in lean-bank-findings reports what these values
 * actually produce.
 */
export const LIVELIHOOD_SHOCK_RULES = {
  /** Nightly chance a rumour starts, while nothing is active. Tuned up from
   * the brief's starting estimate: each shock closes the scheduler for its
   * own 28-day window plus the rumour lead, so the naive 1-in-120 rate
   * realised only about 0.78 shocks a year. */
  rumourNightlyChance: 0.012,
  /** Nightly chance a shock arrives unannounced, while nothing is active.
   * Kept at exactly two-ninths of the rumour rate so three quarters of
   * shocks are rumour-preceded. */
  unannouncedShockNightlyChance: 0.0027,
  /** Days a rumour circulates before resolving, inclusive span [3, 7]. */
  rumourLeadMinDays: 3,
  rumourLeadSpanDays: 5,
  /** Share of rumours that come to nothing. */
  rumourFalseShare: 1 / 3,
  /** Days after the shock that its group's borrowers are really riskier,
   * and the window the saver withdrawal pressure runs inside. */
  shockDurationDays: 28,
  /** Each active loan in the hit group gets one extra default check on a
   * random day within this many days of the shock. */
  extraCheckWindowDays: 14,
  /** The extra check is tested at the worsened band's chance with the economy
   * factor, scaled by this. Tuned down from the brief's starting reading of
   * the raw chance: at full strength the extra checks drove well-run banks to
   * regulator closure, while even switching them off barely moved the money
   * cost — the damage is mostly structural. See lean-bank-findings. */
  extraCheckDefaultFactor: 0.25,
  /** High-risk borrowers in the hit group stay high but their default chance
   * is raised by this factor. */
  highBandDefaultMultiplier: 1.5,
  /** During a rumour, the chance an applicant from the group is assessed one
   * band worse than their draw — officer caution before anything is certain. */
  rumourAssessmentWorsenChance: 0.3,
  /** Savers in the hit group are this much more likely to withdraw rather
   * than deposit, for 14 days. */
  saverWithdrawalChanceMultiplier: 2,
  /** Withdrawal amounts in the hit group are scaled by this much, for 14 days. */
  saverWithdrawalSizeMultiplier: 1.5,
  /** Days the saver withdrawal pressure runs. */
  saverWithdrawalWindowDays: 14,
};

export const INSOLVENCY_WARNING_DAYS = 5;
export const INSOLVENCY_CLEAR_MIDNIGHTS = 2;
export const STAFF_QUIT_UNPAID_DAYS = 3;

/**
 * Wages and spending. Pay comes from livelihood and means; the rest of the
 * town pays it into current accounts by transfer, and spending leaves the same
 * way. Every figure here is a game-design choice, justified in the findings
 * document, not a measurement of anything real.
 */
export const RESIDENT_MONEY_RULES = {
  /** Pay for one period at average means, in pence: weekly for trades and
   * shops, monthly for public jobs and farming. */
  basePayPence: {
    'trades-and-works': 43_000,
    'shops-and-market': 36_000,
    'public-jobs': 190_000,
    farming: 170_000,
  },
  /** Pay is the livelihood base times 0.75 to 1.25, set by hidden means. */
  meansPayLow: 0.75,
  meansPaySpan: 0.5,
  /** Weekly payers are paid on this weekday (0 Monday, 4 Friday). */
  weeklyPayWeekday: 4,
  /** Trades: a small week-to-week wobble, each way. */
  tradesWobble: 0.04,
  /** Shops: a town-wide weekly factor from 0.7 to 1.3 (good and bad market
   * weeks) times a personal wobble. */
  shopsWeekLow: 0.7,
  shopsWeekSpan: 0.6,
  shopsOwnWobble: 0.1,
  /** Farming: a seasonal curve by calendar month — lean in winter and spring,
   * good in late summer and autumn — times a town-wide and a personal luck. */
  farmingSeason: [0.55, 0.5, 0.6, 0.7, 0.85, 1.0, 1.2, 1.5, 1.7, 1.6, 1.2, 0.8],
  farmingTownLuck: 0.15,
  farmingOwnLuck: 0.2,
  /** A livelihood shock in force cuts its group's pay by this share. */
  shockPayCut: 0.3,
  /** Share of income spent, by personality; the rest is spare. */
  spendShare: { ordinary: 0.88, loyal: 0.86, bargain: 0.8, impatient: 0.96, worrier: 0.76 },
  /** Share of spending taken as cash from the counter, by livelihood. */
  cashSpendShare: {
    'trades-and-works': 0.35,
    'shops-and-market': 0.3,
    'public-jobs': 0.08,
    farming: 0.4,
  },
  /** Share of pay that arrives as cash and is paid in at the counter. */
  cashPayShare: {
    'trades-and-works': 0.15,
    'shops-and-market': 0.2,
    'public-jobs': 0,
    farming: 0.25,
  },
  /** Share of card spending that is bills rather than shopping. */
  billsShareOfCardSpend: 0.45,
  /** Share of spare money that moves to savings, by personality. */
  savingShare: { ordinary: 0.55, loyal: 0.6, bargain: 0.6, impatient: 0.25, worrier: 0.8 },
  /** The buffer a resident keeps in the current account on payday, as a share
   * of one pay period's spending. */
  standingOrderBufferShare: 0.8,
  /** How much each personality cares about price: the weight on the savings
   * rate gap in the standing-order factor. */
  priceSensitivity: { bargain: 1, ordinary: 0.6, impatient: 0.5, worrier: 0.4, loyal: 0.3 },
  /** Standing-order factor = 1 + sensitivity * this * points above
   * Castlegate's savings rate, kept within the bounds. */
  ratePerPointFactor: 0.5,
  rateFactorMin: 0.2,
  rateFactorMax: 2,
  /** Monthly payers draw cash on these days of the month. */
  monthlyDrawDays: [2, 17],
  /** Smallest visit worth making, in pence. */
  minVisitPence: 1_500,
  /** A saver's daily chance of a big purchase withdrawal, the share of the
   * balance it takes, and the smallest balance that does it. */
  bigWithdrawalDailyChance: 1 / 300,
  bigWithdrawalMinShare: 0.3,
  bigWithdrawalShareSpan: 0.4,
  bigWithdrawalMinBalancePence: 30_000,
  /** In the hit group of a livelihood shock, big withdrawals are this much
   * more likely and larger (the old saver-pressure behaviour). */
  shockWithdrawalChanceMultiplier: 6,
  shockWithdrawalSizeMultiplier: 1.5,
  /** A saver's daily chance of dropping in for something small, and which
   * half of those drops pay in a little cash (the other half only check
   * their balance and ask a question). The cash is a uniform whole-pound
   * amount in the range. */
  dropInDailyChance: 1 / 40,
  dropInPayInShare: 0.5,
  dropInPayInMinPence: 500,
  dropInPayInSpanPence: 4_500,
  /** A cash saver whose saving would take more paydays than this to be worth
   * a trip does not bring it by hand; it moves by standing order instead. */
  cashSavingMaxPaydays: 8,
};
