import { generateInitialResidents } from './residents.js';
import { createLocalEconomyState, type LocalEconomyState } from './localEconomy.js';
import {
  createLivelihoodPrng,
  createLivelihoodShockState,
  type Livelihood,
  type LivelihoodShockState,
} from './livelihoods.js';
import {
  DEFAULT_LOAN_MINIMUM_RESERVE_PENCE,
  DEFAULT_LOAN_RATE_BPS,
  LOAN_MAX_AMOUNT_PENCE,
  DEFAULT_PLOT_HEIGHT,
  DEFAULT_SAVINGS_RATE_BPS,
  DEFAULT_PLOT_WIDTH,
  DEFAULT_STARTING_CASH_PENCE,
  DEFAULT_CURRENT_ACCOUNT_FEE_PENCE,
  STARTING_TRUST,
  TRANSIT_FEE_PENCE,
} from './constants.js';
import { createRivalState, TOWN_RIVALS, type RivalState } from './rival.js';
import type { TownLogEntry } from './townLog.js';
import { ACCOUNT_IDS, createInitialLedger, postTransaction, type LedgerState } from './ledger.js';
import type { TilePosition } from './grid.js';
import { emptyMoneyFigures, type MoneyFiguresState } from './moneyFigures.js';
import { toMoney, type Money } from './money.js';
import { getPlotDefinition, isPlotId, type PlotId } from './plots.js';
import { createPrngState, nextPrng, type PrngState } from './prng.js';
import type { StaffRarity, StaffRatings, StaffRole } from './staffProfile.js';
import { createStaffPoolState, type StaffPoolState } from './staffPool.js';

export type FloorKind = 'ground' | 'indoor';
export type StructureKind = 'none' | 'wall' | 'door' | 'vault-door';

/**
 * Which wall line a door sits in: 'horizontal' means the wall runs east-west
 * and the passage crosses it north-south. Optional on tiles — absent means
 * render-time neighbour derivation, exactly as before rotation existed.
 */
export type DoorOrientation = 'horizontal' | 'vertical';
export type RoomType = 'banking-hall' | 'vault' | 'office';
export type ItemType = 'teller-counter' | 'chair' | 'desk' | 'filing-cabinet' | 'safe';
export type ItemFacing = 'north' | 'east' | 'south' | 'west';
export type { StaffRole } from './staffProfile.js';
export type DepositProduct = 'savings' | 'current';
export type ServiceId = 'savings' | 'current' | 'personal-loans';
export type { Personality, Person } from './people.js';
import type { Person } from './people.js';
export type Weather = 'fine' | 'bad';
export type RegulatorStateName = 'healthy' | 'thin' | 'under-notice' | 'closed';

/** Plain-JSON regulator state. The deadline and clear count matter only while
 * under notice; hasTakenDeposit latches the first customer deposit so the
 * regulator keeps checking even if every deposit later leaves. */
export interface RegulatorState {
  state: RegulatorStateName;
  deadlineDay: number | null;
  clearMidnights: number;
  hasTakenDeposit: boolean;
  /** Day the latest notice was lifted; null before the first lift. */
  lastLiftedDay: number | null;
}

export type InsolvencyStateName = 'none' | 'warned' | 'administration';

/** Plain-JSON insolvency state. The deadline and clear count matter only while
 * warned. The two "today" flags collect the day's missed payments and are
 * consumed and cleared at midnight; the reasons record the latest insolvent night. */
export interface InsolvencyState {
  state: InsolvencyStateName;
  deadlineDay: number | null;
  clearMidnights: number;
  missedWageToday: boolean;
  missedWithdrawalToday: boolean;
  reasonDebts: boolean;
  reasonWage: boolean;
  reasonWithdrawal: boolean;
}

export type EmergencyCallReason = 'shortfall' | 'insolvent';

/** The central bank's demand for money back. `amountPence` is what is still to
 * pay and falls with each repayment; if it is not met by midnight of
 * `deadlineDay` the lender takes loans for the rest. */
export interface EmergencyCall {
  amountPence: Money;
  deadlineDay: number;
  reason: EmergencyCallReason;
}

/** Plain-JSON state of the emergency lender's term: the day the loan falls due
 * (null while nothing is owed) and any open call. */
export interface EmergencyLenderState {
  dueDay: number | null;
  call: EmergencyCall | null;
}

/** A bank run in progress. `calmDays` counts consecutive days below both
 * triggers (leavers under a tenth of accounts, queue under the threshold);
 * two calm days in a row end the run. */
export interface BankRunState {
  active: boolean;
  calmDays: number;
}

export type { LocalEconomyCondition, LocalEconomyState } from './localEconomy.js';

export interface WeatherState {
  today: Weather;
  tomorrow: Weather;
}

export type StaffStatus =
  'off-shift' | 'walking-in' | 'at-counter' | 'no-counter' | 'leaving' | 'unpaid';

export type VaultDoorPhase = 'closed' | 'opening' | 'open' | 'closing';

export interface VaultDoorState {
  phase: VaultDoorPhase;
  /** Tick the current phase began; opening/closing complete by elapsed time. */
  sinceTick: number;
}

export type SafePhase = 'closed' | 'opening' | 'open' | 'closing';

export interface SafeState {
  phase: SafePhase;
  sinceTick: number;
}

export interface Tile {
  floor: FloorKind;
  foundation: boolean;
  structure: StructureKind;
  bookValue: Money;
  zone: RoomType | null;
  doorOrientation?: DoorOrientation;
  /** Functional vault door state — present only on vault-door tiles once the
   * door has ever been triggered. Absent means closed, exactly as legacy saves. */
  vaultDoor?: VaultDoorState;
}

export interface Item {
  id: string;
  type: ItemType;
  x: number;
  y: number;
  facing: ItemFacing;
  bookValue: Money;
  /** Safe open/close timing state — present only on safes once opened. Absent
   * means closed, exactly as legacy saves. */
  safe?: SafeState;
}

/**
 * Tiles an item occupies. Every item is one tile except the desk, which is two
 * tiles wide across its facing: (x, y) is the anchor and the second tile is the
 * next one east (facing north or south) or south (facing east or west).
 */
export function itemTiles(item: Pick<Item, 'type' | 'x' | 'y' | 'facing'>): TilePosition[] {
  if (item.type !== 'desk' && item.type !== 'teller-counter') return [{ x: item.x, y: item.y }];
  const alongX = item.facing === 'north' || item.facing === 'south';
  return [
    { x: item.x, y: item.y },
    { x: item.x + (alongX ? 1 : 0), y: item.y + (alongX ? 0 : 1) },
  ];
}

export type CashTripKind = 'overflow' | 'fetch' | 'morning-refill' | 'evening-empty';

export type CashTripPhase =
  'to-vault-door' | 'awaiting-door' | 'to-safe' | 'awaiting-safe' | 'transferring' | 'returning';

export interface CashTrip {
  kind: CashTripKind;
  phase: CashTripPhase;
  /** Amount in pence the trip transfers: carried to the vault on overflow and
   * evening-empty trips, carried back to the desk on fetch and refill trips. */
  amountPence: number;
  /** The counter whose drawer this trip serves — captured at start so firing
   * or reassignment mid-trip can never misdirect the cash. */
  counterId: string;
}

export interface StaffMember {
  id: string;
  role: StaffRole;
  name: string;
  rarity: StaffRarity;
  ratings: StaffRatings;
  /** Daily wage fixed at hire time; later wage-curve retunes never rewrite it. */
  dailyWagePence: Money;
  /** Cosmetic portrait seed copied from the hiring candidate; 0 for dev/harness hires. */
  look: number;
  x: number;
  y: number;
  status: StaffStatus;
  counterId: string | null;
  paidDay: number | null;
  /** Consecutive days a wage could not be paid; reset by any paid day. */
  unpaidDays: number;
  path: Array<{ x: number; y: number }>;
  pathTargetX: number | null;
  pathTargetY: number | null;
  pathLayoutRevision: number;
  leavingSinceTick: number | null;
  fired: boolean;
  /** Pavement end the staff member entered from on High Street; legacy saves default south. */
  arrivalEnd: 'north' | 'south';
  /** Rolled once when leaving begins: 90% the arrival end, 10% the opposite. */
  departureEnd: 'north' | 'south' | null;
  /** Active cash-carrying trip to or from the vault; absent when seated normally. */
  cashTrip?: CashTrip | undefined;
}

export interface SavingsAccount {
  id: string;
  product: DepositProduct;
  openedDay: number;
  /** The resident who owns this account. Person data below is their immutable
   *  copy — name, personality and livelihood are fixed for life — kept here so
   *  the counter and town pipelines read it without a join; validation checks
   *  the copy against the register. */
  residentId: string;
  person: Person;
  mood: number;
  balance: Money;
  interestRemainder: number;
  leaving: boolean;
  /** Cash paid out to this account today under the daily cash limit, in
   * pence. Reset at midnight; meaningless while the limit is off. */
  cashPaidTodayPence: number;
  /** Sim day of the account's most recent part move to the rival, or null if
   * never. The cooldown counts from the decision, not the visit. */
  lastPartMoveDay: number | null;
}

export interface TownServiceHistoryDay {
  served: number;
  gaveUp: number;
  turnedAway: number;
  unservedAtClosing: number;
  totalWaitMinutes: number;
}

export interface PendingTownVisit {
  kind:
    | 'joiner'
    | 'leaver'
    | 'collection'
    | 'part-move'
    | 'cash-draw'
    | 'cash-payin'
    | 'savings-withdrawal'
    | 'saving-payin'
    | 'drop-in'
    | 'balance-check';
  product: DepositProduct;
  accountId: string | null;
  /** The resident making the visit: the picked joiner for joiner visits, the
   *  account's owner for account-tied visits. */
  residentId: string;
  person: Person;
  minute: number;
  /** Part moves and the three money-flow visits (cash drawn for the week,
   *  cash wages paid in, a big savings withdrawal) carry the amount decided
   *  at midnight; absent otherwise. */
  amountPence?: number;
}

/**
 * Cumulative tallies of the town's money flows, in pence unless noted. They
 * are measurement and test evidence only — nothing in the simulation reads
 * them back into behaviour — and exist because the ledger keeps just a
 * capped history. Never reset.
 */
export interface MoneyFlows {
  wagesPence: Record<Livelihood, number>;
  spentOnBillsPence: number;
  spentOnShoppingPence: number;
  /** Card and bill payments that failed because reserves could not cover them. */
  spendingDeclinedPence: number;
  standingOrdersInternalPence: number;
  standingOrdersElsewherePence: number;
  standingOrdersExternalPence: number;
  cashDrawnPence: number;
  cashPaidInPence: number;
  savingsWithdrawnPence: number;
  loanProceedsToCurrentPence: number;
  repaymentsFromCurrentPence: number;
  /** Loan repayments the current account could not cover in full, and the
   *  pence that arrived from outside instead. */
  repaymentShortfalls: number;
  repaymentShortfallPence: number;
  /** Castlegate loan repayments that left your bank from your customers'
   *  current accounts, and those their account could not cover. */
  rivalRepaymentsOutPence: number;
  rivalRepaymentShortfalls: number;
  /** Repayments on your own loans taken from a borrower who holds a current
   *  account with you — the denominator for the shortfall count. */
  repaymentsDue: number;
  /** The same two figures for Castlegate loans your customers repay from
   *  their current accounts here. */
  rivalRepaymentsDue: number;
  rivalRepaymentShortfallPence: number;
  /** Cash saving brought in at the counter, the little cash savers drop in,
   *  and balance-check visits. */
  savingPaidInPence: number;
  dropInPaidInPence: number;
  balanceChecks: number;
}

export function createMoneyFlows(): MoneyFlows {
  return {
    wagesPence: {
      'trades-and-works': 0,
      'shops-and-market': 0,
      'public-jobs': 0,
      farming: 0,
    },
    spentOnBillsPence: 0,
    spentOnShoppingPence: 0,
    spendingDeclinedPence: 0,
    standingOrdersInternalPence: 0,
    standingOrdersElsewherePence: 0,
    standingOrdersExternalPence: 0,
    cashDrawnPence: 0,
    cashPaidInPence: 0,
    savingsWithdrawnPence: 0,
    loanProceedsToCurrentPence: 0,
    repaymentsFromCurrentPence: 0,
    repaymentShortfalls: 0,
    repaymentShortfallPence: 0,
    rivalRepaymentsOutPence: 0,
    rivalRepaymentShortfalls: 0,
    repaymentsDue: 0,
    rivalRepaymentsDue: 0,
    rivalRepaymentShortfallPence: 0,
    savingPaidInPence: 0,
    dropInPaidInPence: 0,
    balanceChecks: 0,
  };
}

export interface DepositMovementTally {
  opened: number;
  closed: number;
  paidInPence: number;
  withdrawnPence: number;
  closedPence: number;
}

export interface DepositMovementDay extends DepositMovementTally {
  day: number;
  product: DepositProduct;
}

export interface TownState {
  id: 'ashcombe';
  name: string;
  /** The number of residents — derived state, rewritten whenever the
   * register changes; anything that once read the fixed constant reads this. */
  population: number;
  /** The town register: every person in Ashcombe, each banking with exactly
   * one of the two banks. Savers and borrowers are the same people. */
  residents: Resident[];
  /** Register positions of residents whose would-ever-borrow flag is set, in
   * ascending order — derived state rebuilt wherever a flag changes (initial
   * generation, the nightly growth, arrivals) and validated against the
   * register in saves. Residents are append-only, so positions are stable;
   * the per-tick demand loop iterates the few hundred flagged positions
   * instead of scanning the whole town. Ascending positions are exactly the
   * register order filtered to the flagged, so the demand draw sequence is
   * identical either way. */
  borrowerFlaggedPositions: number[];
  rivalName: string;
  rivalSavingsRateBps: number;
  rivalCurrentAccountFeePence: number;
  /** Castlegate's live loan rates by band — low and medium only, since the
   *  society never prices high risk. Starts at the town-data normal and
   *  moves a quarter point at a time under the seasonal reviews. */
  rivalLoanRatesBps: { low: number; medium: number };
  /** Castlegate's machinery: its own random stream, any running offer and the
   * season tallies its reviews judge. */
  rival: RivalState;
  /** The town log: why people joined, left or moved money, newest first,
   * capped at RIVAL_RULES.logKeepLines. Display-only — nothing in the
   * simulation reads it back into behaviour. */
  log: TownLogEntry[];
  trust: number;
  /** Sim day of the most recent midnight processing that saw refused
   * withdrawals, or null if none ever. The faster recovery tiers apply only
   * while a refusal is still recent — within the last 28 days. */
  lastRefusalDay: number | null;
  serviceHistory: TownServiceHistoryDay[];
  /** Display-only rolling history (kept to 7 days) of deposit movement per
   * product: accounts opened/closed and cash paid in/withdrawn by existing
   * customers, rolled at the midnight figures rollover. Nothing in the
   * simulation reads this back into behaviour. */
  depositMovementHistory: DepositMovementDay[];
  /** Today's not-yet-rolled deposit movement accumulators, per product. */
  depositMovementToday: { savings: DepositMovementTally; current: DepositMovementTally };
  pendingVisits: PendingTownVisit[];
  lastNightJoiners: number;
  lastNightLeavers: number;
  lastNightJoinersByProduct: Record<DepositProduct, number>;
  lastNightLeaversByProduct: Record<DepositProduct, number>;
}

export type CustomerStatus = 'walking-in' | 'queuing' | 'being-served' | 'leaving';

export interface Customer {
  id: string;
  x: number;
  y: number;
  status: CustomerStatus;
  counterId: string | null;
  arrivedTick: number;
  queueOrdinal: number | null;
  waitedTicks: number;
  patienceRemainingTicks: number;
  serviceStartedTick: number | null;
  serviceDurationTicks: number | null;
  served: boolean;
  joinerLossCounted: boolean;
  visitType:
    | 'joiner'
    | 'leaver'
    | 'cash-draw'
    | 'cash-payin'
    | 'savings-withdrawal'
    | 'saving-payin'
    | 'drop-in'
    | 'balance-check'
    | 'loan'
    | 'collection'
    | 'part-move';
  product: DepositProduct | null;
  accountId: string | null;
  /** The population member visiting; set for loan applicants, null otherwise. */
  borrowerId: string | null;
  /** The resident visiting, when the visit is tied to a person in the
   *  register: joiners, leavers, holders, collectors, part-movers and loan
   *  applicants alike. Null only on legacy walk-in seams. */
  residentId: string | null;
  person: Person;
  transactionType: 'open' | 'deposit' | 'withdraw' | 'close' | 'none';
  transactionAmount: Money;
  path: Array<{ x: number; y: number }>;
  pathTargetX: number | null;
  pathTargetY: number | null;
  pathLayoutRevision: number;
  routeFailedLayoutRevision: number;
  routeFailedTargetX: number | null;
  routeFailedTargetY: number | null;
  leavingSinceTick: number | null;
  unstaffedSinceTick: number | null;
  queueRouteFailedSinceTick: number | null;
  /** Pavement end the person entered from on High Street; legacy saves default south. */
  arrivalEnd: 'north' | 'south';
  /** Rolled once when leaving begins: 90% the arrival end, 10% the opposite. */
  departureEnd: 'north' | 'south' | null;
}

export interface LoanDailyFigures {
  arrived: number;
  interviewed: number;
  gaveUp: number;
  turnedAway: number;
  unservedAtClosing: number;
}

export type LoanStrictness = 'strict' | 'normal' | 'loose';
export type { CreditAssessment, CreditOutcome, LoanRatesBps, LoanRisk } from './borrowers.js';
import type { LoanRatesBps, LoanRisk } from './borrowers.js';

export interface ActiveLoan {
  id: string;
  amount: Money;
  outstanding: Money;
  rateBps: number;
  termDays: number;
  /** The assessment made at approval — displayed evidence. Default behaviour
   *  was drawn from the hidden truth at creation and never relearned. */
  assessment: LoanRisk;
  /** The band whose price was quoted. Normally the assessment; a prior
   * defaulter is high regardless of the noisy assessment, matching strictness. */
  pricingBand: LoanRisk;
  approvedDay: number;
  interestRemainder: number;
  /** Hidden stress draw, uniform [0,1). On the trouble day the loan defaults
   * when this falls below the band's base chance scaled by the economy in
   * force that day; otherwise it is never re-tested. Never displayed. */
  stressValue: number;
  /** Hidden day of the term on which the stress test falls, 1..termDays. */
  troubleDayOfTerm: number;
  /** The band base default chance of the hidden truth at approval, scaled for
   * population borrowers by the adverse-selection factor implied by their raw
   * rate tolerance. The economy scaling is applied at the trouble day, so only
   * the base is kept. Never displayed. */
  baseDefaultChance: number;
  /** Hidden recovery inputs drawn at origination for every loan: any loan can
   * default once the economy weighs in, so each one needs its chain ready.
   * Means is copied from the borrower record, or drawn one-off for a walk-in
   * with no borrower record. Never displayed. */
  recoveryMeans: number;
  recoveryNoise: number;
  recoveryDelayDays: number;
  daysElapsed: number;
  principalRepaid: Money;
  /** The population member who took this loan; null on migrated legacy loans. */
  borrowerId: string | null;
  /** Prototype one-clock fields, present only on loans made while the
   * one-clock economy flag is on: the term in months, instalments so far,
   * the next payday instalment day, and interest accrued but not yet
   * collected. Absent on the default game's nightly loans. */
  termMonths?: number;
  instalmentsPaid?: number;
  nextInstalmentDay?: number;
  unpaidInterestPence?: Money;
  /** Second-study prototype only: the hazard quantile the loan must accrue
   * to default, and the hazard accumulated so far. Absent in the default
   * game and on first-study saves. */
  hazardQuantile?: number;
  cumHazard?: number;
  /** Missed-instalment count for the fee ledger, second-study prototype. */
  instalmentsMissed?: number;
}

export type { Resident, ResidentBank } from './residents.js';
import type { Resident } from './residents.js';

export interface LoanApplication {
  id: string;
  day: number;
  /** The offered amount after the band cap: what the loan is actually made
   *  for. Never exceeds requestedAmount. */
  amount: Money;
  /** What the borrower asked for before any band cap. Equals amount whenever
   *  no cap bit. Never the hidden means — only its visible consequence. */
  requestedAmount: Money;
  termDays: number;
  /** The noisy interview assessment — displayed evidence, never the hidden truth. */
  assessment: LoanRisk;
  rateBps: number;
  result: 'approved' | 'declined' | 'declined-terms';
  reason: 'risk' | 'reserves' | 'rate' | 'emergency-borrowing' | null;
  borrowerId: string | null;
}

export interface LendingDailyFigures {
  approved: number;
  declinedRisk: number;
  declinedReserves: number;
  declinedTerms: number;
  declinedEmergencyBorrowing: number;
  amountLent: Money;
  principalRepaid: Money;
  interestReceived: Money;
  defaults: number;
  amountWrittenOff: Money;
  recovered: Money;
}

/** A scheduled net recovery. The amount is deliberately not predetermined:
 * it is computed on the due day so the town condition then in force matters. */
export interface PendingLoanRecovery {
  loanId: string;
  borrowerId: string | null;
  dueDay: number;
  outstandingAtDefault: Money;
  means: number;
  noise: number;
  /** Pricing band of the defaulted loan, retained so delayed recovery income
   * remains attributable after the active loan has left the world. */
  pricingBand: LoanRisk;
}

export interface CustomerDailyFigures {
  arrived: number;
  served: number;
  gaveUp: number;
  unservedAtClosing: number;
  turnedAway: number;
  totalWaitMinutes: number;
  averageWaitMinutes: number;
  accountsOpened: number;
  accountsClosed: number;
  accountsLost: number;
  paidIn: Money;
  withdrawn: Money;
  withdrawalsRefused: number;
  /** Withdrawal transactions completed at a counter this day. Counted with
   * withdrawalsRefused it gives the day's withdrawal attempts, the base the
   * nightly trust penalty scales against. */
  withdrawalsServed: number;
  /** Withdrawal visits booked for next-day collection under the notice
   * threshold instead of being paid at the counter. */
  withdrawalsBooked: number;
  withdrawalsLimited: number;
  interestPaid: Money;
  interestEarned: Money;
  feesCollected: Money;
}

export interface GridState {
  width: number;
  height: number;
  tiles: Tile[];
}

/** Standing cash rule: keep vault cash inside a band via daily 08:00 shipments.
 * While `auto` is set the weekly 08:00 check re-reads the band from the
 * branch's busy-day withdrawals (see autoCashBandPence in banking.ts); any
 * cash.set-policy command clears it, so a typed band is a manual band. `auto`
 * implies `enabled` by construction: switching the rule off clears both. */
export interface CashPolicy {
  enabled: boolean;
  auto: boolean;
  minVaultPence: Money;
  maxVaultPence: Money;
}

export interface Branch {
  id: string;
  plotId: PlotId;
  opened: boolean;
  grid: GridState;
  items: Item[];
  staff: StaffMember[];
  customers: Customer[];
  layoutRevision: number;
  pendingCashOrderPence: Money;
  /** Same-day rush delivery in transit, if any: the amount that left reserves
   * at order time and the tick it arrives. One rush delivery per branch at a
   * time; independent of the pending order and the standing cash rule. */
  rushDelivery: { amountPence: Money; arrivesAtTick: number } | null;
  /** Notice-for-large-withdrawals setting. When enabled, withdrawals at or
   * above the threshold are booked for next-day collection instead of paid at
   * the counter. While `auto` is set the weekly cash-cycle check re-reads the
   * threshold from the 90th-percentile balance; any cash.set-notice-threshold
   * command clears it, independent of the cash rule's own auto flag. */
  noticeThreshold: { enabled: boolean; auto: boolean; thresholdPence: Money };
  /** Outstanding booked withdrawals awaiting collection, oldest first. */
  withdrawalBookings: WithdrawalBooking[];
  /** Scheduled cash collection amount; absent/undefined means none pending. */
  pendingCashCollectionPence?: Money;
  /** Per-counter desk cash capacity/float overrides, keyed by counter item id.
   * Entries missing here use the default constants — the record is explicit
   * world data so a future GUI slider is a UI-only change. */
  counterCashSettings?: Record<string, { capacityPence: number; floatPence: number }> | undefined;
  cashPolicy: CashPolicy;
  /** Cash actually paid out at this branch's counters so far today, in integer
   * pence — the served amount after any daily-limit or balance cap, not what
   * customers asked for. Rolled into withdrawnHistoryPence at the midnight
   * figures rollover. Not display-only: the standing cash rule reads the
   * history through busyDayWithdrawalsPence, so this figure decides how much
   * vault cash the rule keeps or orders. */
  withdrawnTodayPence: Money;
  /** Completed-day counter withdrawals, most recent last, capped at 7 entries.
   * Read by the bank panel's typical and busy-day lines and by the standing
   * cash rule, whose floor is the busy-day figure. */
  withdrawnHistoryPence: Money[];
}

export interface WithdrawalBooking {
  id: string;
  branchId: string;
  accountId: string;
  amountPence: Money;
  bookedDay: number;
  collectDay: number;
  /** True when the original visit was a closure: the collection then pays the
   * account's full balance at collection time, whatever interest has accrued. */
  close: boolean;
}

export function vaultCashAccountId(branch: Branch): string {
  return `cash-${branch.id}`;
}

/** Ledger account holding the physical cash sitting in one teller counter. */
export function deskCashAccountId(counterId: string): string {
  return `cash-desk-${counterId}`;
}

/**
 * The active-branch seam: the single owner of the assumption that the player's
 * attention and every unqualified branch reference mean one branch. Today the
 * answer is positional — the first branch — because single-branch play is the
 * only play that exists. When multi-branch becomes real this function is where
 * "active" gains meaning (a chosen branch, a viewed branch); every caller goes
 * through here so that day touches one definition, not sixty index expressions.
 *
 * Direct index-zero branch indexing outside this file means the literal first
 * branch (sole-branch command disambiguation, test templating) — never the
 * active-branch assumption. The architecture suite enforces the difference.
 */
export function getActiveBranch<T extends { readonly branches: readonly unknown[] }>(
  world: T,
): T['branches'][number] {
  // World.branches is a non-empty tuple by construction; the generic receiver
  // exists so immutable snapshots in the renderer (DeepReadonly<World>) ask
  // the same question through the same seam and keep their own exact types.
  return world.branches[0];
}

/** Ledger account holding cash a staff member is physically carrying mid-trip. */
export function carriedCashAccountId(staffId: string): string {
  return `cash-carried-${staffId}`;
}

/**
 * Ledger account holding collected cash while the van drives: debited at the
 * 8am pickup, swept to central-bank reserves at midnight. In transit the money
 * is neither vault cash nor reserves - genuinely nowhere usable.
 */
export function collectionTransitAccountId(branch: Branch): string {
  return `collection-transit-${branch.id}`;
}

/**
 * Ledger account holding rush-delivery cash while the van drives: debited at
 * order time, credited into the vault exactly RUSH_DELIVERY_MINUTES later (or
 * back to reserves when the vault cannot hold it). In transit the money is
 * neither vault cash nor reserves but still the bank's.
 */
export function rushTransitAccountId(branch: Branch): string {
  return `rush-transit-${branch.id}`;
}

/** Ensure a cash ledger account exists before posting; accounts are created lazily. */
export function ensureAssetAccount(world: World, accountId: string): void {
  if (world.ledger.accounts[accountId] === undefined) {
    world.ledger.accounts[accountId] = { type: 'asset' };
    world.ledger.balances[accountId] = toMoney(0);
  }
}

/** Physical cash sitting in one teller counter's drawer. */
export function getDeskCashBalance(world: World, counterId: string): Money {
  return world.ledger.balances[deskCashAccountId(counterId)] ?? toMoney(0);
}

/** Physical cash a staff member is carrying mid-trip. */
export function getCarriedCashBalance(world: World, staffId: string): Money {
  return world.ledger.balances[carriedCashAccountId(staffId)] ?? toMoney(0);
}

/** Cumulative player-visible lending outcomes for one pricing band.
 * Amounts are integer pence. `declinedTerms` counts applicants who passed
 * strictness and reserves but personally declined the quoted rate. */
export interface LoanBandStatistics {
  loansMade: number;
  repaid: number;
  defaulted: number;
  declinedTerms: number;
  amountLent: Money;
  interestReceived: Money;
  amountWrittenOff: Money;
  recovered: Money;
}

export type LoanBandStatisticsByBand = Record<LoanRisk, LoanBandStatistics>;

export interface WorldConfig {
  seed: number;
  startingCash?: number;
  width?: number;
  height?: number;
  plotId?: PlotId;
  /** Fixed at creation; defaults to true. */
  regulatorEnabled?: boolean;
}

export interface World {
  seed: number;
  /** Whether the regulator can act. Set at creation and never changed by any command. */
  regulatorEnabled: boolean;
  tick: number;
  prng: PrngState;
  /** Independent seeded stream for hidden borrower means and recovery inputs.
   * Keeping it separate preserves the legacy customer/town draw stream when lending is unused. */
  creditPrng: PrngState;
  /** The dedicated stream for the resident lender choice: which bank an
   *  applying resident picks, and whether a setback sends them to the other.
   *  Dedicated so the choice never perturbs the town's or the bank's
   *  randomness. */
  lenderChoicePrng: PrngState;
  /** Independent seeded stream for person livelihoods: exactly one draw per
   * person created, so adding livelihoods reshuffled no existing randomness. */
  livelihoodPrng: PrngState;
  branches: [Branch, ...Branch[]];
  town: TownState;
  nextItemNumber: number;
  nextStaffNumber: number;
  nextCustomerNumber: number;
  nextCustomerQueueNumber: number;
  moneyFigures: MoneyFiguresState;
  customerFiguresToday: CustomerDailyFigures;
  customerFiguresYesterday: CustomerDailyFigures;
  loanFiguresToday: LoanDailyFigures;
  loanFiguresYesterday: LoanDailyFigures;
  savingsRateBps: number;
  loanRatesBps: LoanRatesBps;
  /** Player-set per-band ceiling on offered loan amounts. The offer is the
   * smaller of the borrower's ask and the decision band's cap; there is no
   * ordering rule between bands. */
  loanBandCapsPence: Record<LoanRisk, Money>;
  loanStrictness: LoanStrictness;
  loanMinimumReservePence: Money;
  loans: ActiveLoan[];
  pendingRecoveries: PendingLoanRecovery[];
  nextResidentNumber: number;
  /** Independent seeded stream for town arrivals: every newcomer draw —
   * whether anyone arrives, who they are, their traits and their bank choice
   * — comes from here, so arrivals never reshuffle any other randomness. */
  arrivalPrng: PrngState;
  loanApplications: LoanApplication[];
  nextLoanNumber: number;
  lendingFiguresToday: LendingDailyFigures;
  lendingFiguresYesterday: LendingDailyFigures;
  loanBandStats: LoanBandStatisticsByBand;
  services: Record<ServiceId, boolean>;
  weather: WeatherState;
  localEconomy: LocalEconomyState;
  /** Rumours and livelihood shocks: the current rumour or shock, the extra
   * default checks scheduled for loans already made, and the mechanics' own
   * seeded stream. */
  livelihoodShocks: LivelihoodShockState;
  /** Cumulative town money-flow tallies — measurement and test evidence only. */
  moneyFlows: MoneyFlows;
  savingsAccountLimit: number | null;
  currentAccountFeePence: Money;
  /** Bank-wide daily cash limit — a public crisis measure. While enabled no
   * account can receive more than limitPence in cash per day across
   * withdrawals, closures and booked collections. */
  dailyCashLimit: { enabled: boolean; limitPence: Money };
  savingsAccounts: SavingsAccount[];
  nextSavingsAccountNumber: number;
  nextWithdrawalBookingNumber: number;
  /** Transient in-tick event buffer: banking service deep inside a tick cannot
   * return events through the customer pipeline, so it stages them here and
   * step() drains the buffer into its event list before returning. Always
   * empty between steps. Typed loosely because typing it as SimEvent[] would
   * close a module cycle through events -> grid -> world; the push and drain
   * sites in banking.ts/step.ts carry the real types. */
  pendingSimEvents: unknown[];
  reserveInterestRemainder: number;
  emergencyBorrowingInterestRemainder: number;
  regulator: RegulatorState;
  insolvency: InsolvencyState;
  emergencyLender: EmergencyLenderState;
  bankRun: BankRunState;
  /** Peak simultaneous waiting withdrawal/closure customers so far today, per branch id. */
  closingQueuePeaksToday: Record<string, number>;
  /** Yesterday's highest per-branch peak, rolled at midnight. */
  closingQueuePeakYesterday: number;
  /** Independent deterministic hiring market. Hidden internals stay out of HUD snapshots. */
  staffPool: StaffPoolState;
  ledger: LedgerState;
}

function requireDimension(value: number, name: string): number {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive safe integer`);
  }

  return value;
}

function createTile(): Tile {
  return {
    floor: 'ground',
    foundation: false,
    structure: 'none',
    bookValue: toMoney(0),
    zone: null,
  };
}

function createGrid(width: number, height: number): GridState {
  return {
    width,
    height,
    tiles: Array.from({ length: width * height }, createTile),
  };
}

function createBranchState(id: string, width: number, height: number, plotId: PlotId): Branch {
  return {
    id,
    plotId,
    opened: false,
    grid: createGrid(width, height),
    items: [],
    staff: [],
    customers: [],
    layoutRevision: 0,
    pendingCashOrderPence: toMoney(0),
    rushDelivery: null,
    noticeThreshold: { enabled: true, auto: true, thresholdPence: toMoney(200_000) },
    withdrawalBookings: [],
    // New branches start in auto cash: the standing rule keeps a band read
    // weekly from busy-day withdrawals, floored at £3,000-£6,000, and notices
    // engage at the 90th-percentile balance. Neither acts before the branch
    // opens, so opening day still needs a manual cash order.
    cashPolicy: {
      enabled: true,
      auto: true,
      minVaultPence: toMoney(300_000),
      maxVaultPence: toMoney(600_000),
    },
    withdrawnTodayPence: toMoney(0),
    withdrawnHistoryPence: [],
  };
}

/**
 * Test-only branch construction. There is deliberately no player command for
 * opening branches in this milestone part.
 */
export function addTestBranch(world: World, branchId = 'branch-2'): Branch {
  if (branchId.length === 0) {
    throw new Error('Branch id must not be empty');
  }
  if (world.branches.some((branch) => branch.id === branchId)) {
    throw new Error(`Duplicate branch id: ${branchId}`);
  }

  const first = world.branches[0];
  const branch = createBranchState(branchId, first.grid.width, first.grid.height, 'edge-of-town');
  world.branches.push(branch);
  const accountId = vaultCashAccountId(branch);
  world.ledger.accounts[accountId] = { type: 'asset' };
  world.ledger.balances[accountId] = toMoney(0);
  return branch;
}

/** Seed mixer for the dedicated arrival stream — the same isolation
 *  approach as LOCAL_ECONOMY_SEED_XOR and the livelihood streams. */
const ARRIVAL_SEED_XOR = 0x51f7a3c9;

export function createWorld(config: WorldConfig): World {
  if (!Number.isSafeInteger(config.seed)) {
    throw new Error('World seed must be a safe integer');
  }

  if (config.plotId !== undefined && !isPlotId(config.plotId)) {
    throw new Error(`Unknown plot id: ${String(config.plotId)}`);
  }
  if (config.plotId !== undefined && (config.width !== undefined || config.height !== undefined)) {
    throw new Error('Plot width and height cannot be passed when plotId is given');
  }

  const regulatorEnabled = config.regulatorEnabled ?? true;
  if (typeof regulatorEnabled !== 'boolean') {
    throw new Error('regulatorEnabled must be a boolean');
  }

  const plot = config.plotId === undefined ? undefined : getPlotDefinition(config.plotId);
  const width = requireDimension(plot?.width ?? config.width ?? DEFAULT_PLOT_WIDTH, 'Plot width');
  const height = requireDimension(
    plot?.height ?? config.height ?? DEFAULT_PLOT_HEIGHT,
    'Plot height',
  );
  if (!Number.isSafeInteger(width * height)) {
    throw new Error('Plot area must be a safe integer');
  }

  const startingCash = toMoney(config.startingCash ?? DEFAULT_STARTING_CASH_PENCE);
  if (startingCash < 0) {
    throw new Error('Starting cash must not be negative');
  }
  if (plot !== undefined && startingCash < plot.pricePence) {
    throw new Error('Starting cash is below the plot price');
  }

  const ledger = createInitialLedger();
  const openingCapital = postTransaction(ledger, 0, 'Opening capital', [
    { accountId: ACCOUNT_IDS.reserves, amount: startingCash },
    { accountId: ACCOUNT_IDS.shareCapital, amount: toMoney(0 - startingCash) },
  ]);

  if (!openingCapital.ok) {
    throw new Error(`Could not post opening capital: ${openingCapital.reason}`);
  }

  if (plot !== undefined) {
    const plotPurchase = postTransaction(ledger, 0, 'Plot purchase', [
      { accountId: ACCOUNT_IDS.land, amount: toMoney(plot.pricePence) },
      { accountId: ACCOUNT_IDS.reserves, amount: toMoney(0 - plot.pricePence) },
    ]);
    if (!plotPurchase.ok) {
      throw new Error(`Could not post plot purchase: ${plotPurchase.reason}`);
    }
  }

  const firstBranch = createBranchState('branch-1', width, height, config.plotId ?? 'edge-of-town');
  const firstCashAccount = vaultCashAccountId(firstBranch);
  ledger.accounts[firstCashAccount] = { type: 'asset' };
  ledger.balances[firstCashAccount] = toMoney(0);

  const prng = createPrngState(config.seed);
  const creditPrng = createPrngState(config.seed ^ 0x85ebca6b);
  const lenderChoicePrng = createPrngState(config.seed ^ 0x3c6ef372);
  const livelihoodPrng = createLivelihoodPrng(config.seed);
  const drawWeather = (): Weather => (nextPrng(prng) < 0.85 ? 'fine' : 'bad');
  const weather: WeatherState = { today: drawWeather(), tomorrow: drawWeather() };
  const register = generateInitialResidents(prng, creditPrng, livelihoodPrng, 'ashcombe');
  // The register and its draws must be complete before any other creation
  // randomness — the draw order here is the seeded canonical order.

  return {
    seed: config.seed,
    regulatorEnabled,
    tick: 0,
    prng,
    creditPrng,
    lenderChoicePrng,
    livelihoodPrng,
    branches: [firstBranch],
    town: {
      id: 'ashcombe',
      name: 'Ashcombe',
      population: register.residents.length,
      residents: register.residents,
      borrowerFlaggedPositions: register.residents.flatMap((resident, index) =>
        resident.wouldEverBorrow ? [index] : [],
      ),
      rivalName: TOWN_RIVALS.ashcombe.name,
      rivalSavingsRateBps: TOWN_RIVALS.ashcombe.savingsRateBps,
      rivalCurrentAccountFeePence: TOWN_RIVALS.ashcombe.currentAccountFeePence,
      rivalLoanRatesBps: {
        low: TOWN_RIVALS.ashcombe.loanLowRateBps,
        medium: TOWN_RIVALS.ashcombe.loanMediumRateBps,
      },
      rival: createRivalState(config.seed),
      log: [],
      trust: STARTING_TRUST,
      lastRefusalDay: null,
      serviceHistory: [],
      depositMovementHistory: [],
      depositMovementToday: {
        savings: { opened: 0, closed: 0, paidInPence: 0, withdrawnPence: 0, closedPence: 0 },
        current: { opened: 0, closed: 0, paidInPence: 0, withdrawnPence: 0, closedPence: 0 },
      },
      pendingVisits: [],
      lastNightJoiners: 0,
      lastNightLeavers: 0,
      lastNightJoinersByProduct: { savings: 0, current: 0 },
      lastNightLeaversByProduct: { savings: 0, current: 0 },
    },
    nextItemNumber: 1,
    nextStaffNumber: 1,
    nextCustomerNumber: 1,
    nextCustomerQueueNumber: 1,
    moneyFigures: emptyMoneyFigures(ledger),
    customerFiguresToday: emptyCustomerDailyFigures(),
    customerFiguresYesterday: emptyCustomerDailyFigures(),
    loanFiguresToday: emptyLoanDailyFigures(),
    loanFiguresYesterday: emptyLoanDailyFigures(),
    savingsRateBps: DEFAULT_SAVINGS_RATE_BPS,
    loanRatesBps: {
      low: DEFAULT_LOAN_RATE_BPS,
      medium: DEFAULT_LOAN_RATE_BPS,
      high: DEFAULT_LOAN_RATE_BPS,
    },
    loanBandCapsPence: {
      low: toMoney(LOAN_MAX_AMOUNT_PENCE),
      medium: toMoney(LOAN_MAX_AMOUNT_PENCE),
      high: toMoney(LOAN_MAX_AMOUNT_PENCE),
    },
    loanStrictness: 'normal',
    loanMinimumReservePence: toMoney(DEFAULT_LOAN_MINIMUM_RESERVE_PENCE),
    loans: [],
    pendingRecoveries: [],
    nextResidentNumber: register.nextResidentNumber,
    arrivalPrng: createPrngState(config.seed ^ ARRIVAL_SEED_XOR),
    loanApplications: [],
    nextLoanNumber: 1,
    lendingFiguresToday: emptyLendingDailyFigures(),
    lendingFiguresYesterday: emptyLendingDailyFigures(),
    loanBandStats: emptyLoanBandStatisticsByBand(),
    services: { savings: true, current: true, 'personal-loans': false },
    weather,
    localEconomy: createLocalEconomyState(config.seed),
    livelihoodShocks: createLivelihoodShockState(config.seed),
    moneyFlows: createMoneyFlows(),
    savingsAccountLimit: null,
    currentAccountFeePence: toMoney(DEFAULT_CURRENT_ACCOUNT_FEE_PENCE),
    dailyCashLimit: { enabled: false, limitPence: toMoney(500_000) },
    savingsAccounts: [],
    nextSavingsAccountNumber: 1,
    nextWithdrawalBookingNumber: 1,
    pendingSimEvents: [],
    reserveInterestRemainder: 0,
    emergencyBorrowingInterestRemainder: 0,
    regulator: {
      state: 'healthy',
      deadlineDay: null,
      clearMidnights: 0,
      hasTakenDeposit: false,
      lastLiftedDay: null,
    },
    insolvency: {
      state: 'none',
      deadlineDay: null,
      clearMidnights: 0,
      missedWageToday: false,
      missedWithdrawalToday: false,
      reasonDebts: false,
      reasonWage: false,
      reasonWithdrawal: false,
    },
    emergencyLender: { dueDay: null, call: null },
    bankRun: { active: false, calmDays: 0 },
    closingQueuePeaksToday: {},
    closingQueuePeakYesterday: 0,
    staffPool: createStaffPoolState(config.seed),
    ledger,
  };
}

export function emptyLendingDailyFigures(): LendingDailyFigures {
  return {
    approved: 0,
    declinedRisk: 0,
    declinedReserves: 0,
    declinedTerms: 0,
    declinedEmergencyBorrowing: 0,
    amountLent: toMoney(0),
    principalRepaid: toMoney(0),
    interestReceived: toMoney(0),
    defaults: 0,
    amountWrittenOff: toMoney(0),
    recovered: toMoney(0),
  };
}

export function emptyLoanBandStatisticsByBand(): LoanBandStatisticsByBand {
  const empty = (): LoanBandStatistics => ({
    loansMade: 0,
    repaid: 0,
    defaulted: 0,
    declinedTerms: 0,
    amountLent: toMoney(0),
    interestReceived: toMoney(0),
    amountWrittenOff: toMoney(0),
    recovered: toMoney(0),
  });
  return { low: empty(), medium: empty(), high: empty() };
}

export function emptyLoanDailyFigures(): LoanDailyFigures {
  return {
    arrived: 0,
    interviewed: 0,
    gaveUp: 0,
    turnedAway: 0,
    unservedAtClosing: 0,
  };
}

export function emptyCustomerDailyFigures(): CustomerDailyFigures {
  return {
    arrived: 0,
    served: 0,
    gaveUp: 0,
    unservedAtClosing: 0,
    turnedAway: 0,
    totalWaitMinutes: 0,
    averageWaitMinutes: 0,
    accountsOpened: 0,
    accountsClosed: 0,
    accountsLost: 0,
    paidIn: toMoney(0),
    withdrawn: toMoney(0),
    withdrawalsRefused: 0,
    withdrawalsServed: 0,
    withdrawalsBooked: 0,
    withdrawalsLimited: 0,
    interestPaid: toMoney(0),
    interestEarned: toMoney(0),
    feesCollected: toMoney(0),
  };
}

export function getVaultCashBalance(world: World, branch: Branch): Money {
  return world.ledger.balances[vaultCashAccountId(branch)] ?? toMoney(0);
}

export function getDrawerCashBalance(world: World, branch: Branch): Money {
  return toMoney(
    branch.items.reduce(
      (total, item) =>
        item.type === 'teller-counter' ? total + getDeskCashBalance(world, item.id) : total,
      0,
    ),
  );
}

export function getCashOnHand(world: World, branch: Branch): Money {
  return toMoney(getVaultCashBalance(world, branch) + getDrawerCashBalance(world, branch));
}

export function getTotalVaultCashBalance(world: World): Money {
  return toMoney(
    world.branches.reduce((total, branch) => total + getVaultCashBalance(world, branch), 0),
  );
}

export function getBranchCashBalance(world: World, branch: Branch): Money {
  return toMoney(getReservesBalance(world) + getVaultCashBalance(world, branch));
}

export function getTotalPendingCashOrders(world: World): Money {
  return toMoney(world.branches.reduce((total, branch) => total + branch.pendingCashOrderPence, 0));
}

/**
 * Transit fees committed by pending shipments in both directions: each pending
 * order or collection will charge one flat fee at execution, so loan reserve
 * checks treat those fees as already spent alongside order principal.
 */
export function getTotalPendingShipmentFees(world: World): Money {
  return toMoney(
    world.branches.reduce(
      (total, branch) =>
        total +
        (branch.pendingCashOrderPence > 0 ? TRANSIT_FEE_PENCE : 0) +
        ((branch.pendingCashCollectionPence ?? 0) > 0 ? TRANSIT_FEE_PENCE : 0),
      0,
    ),
  );
}

/**
 * Cash riding in collection vans right now, summed over branches. Owned by the
 * bank but physically in neither vault nor reserves until the midnight credit.
 */
export function getTotalCollectionInTransit(world: World): Money {
  return toMoney(
    world.branches.reduce(
      (total, branch) => total + (world.ledger.balances[collectionTransitAccountId(branch)] ?? 0),
      0,
    ),
  );
}

export function getCashBalance(world: World): Money {
  return toMoney(getTotalVaultCashBalance(world) + getReservesBalance(world));
}

export function getReservesBalance(world: World): Money {
  return world.ledger.balances[ACCOUNT_IDS.reserves] ?? toMoney(0);
}

/** Amount owed to the central bank under the emergency facility, in pence.
 * The liability ledger account is the single source of truth: credits there
 * are negative, so the owed amount is the negated balance. */
export function getEmergencyBorrowingOwed(world: World): Money {
  return toMoney(0 - (world.ledger.balances[ACCOUNT_IDS.centralBankBorrowing] ?? toMoney(0)));
}

export function getProductDepositsBalance(world: World, product: DepositProduct): Money {
  const accountId = product === 'savings' ? ACCOUNT_IDS.deposits : ACCOUNT_IDS.currentDeposits;
  return toMoney(0 - (world.ledger.balances[accountId] ?? toMoney(0)));
}

export function getDepositsBalance(world: World): Money {
  return toMoney(
    getProductDepositsBalance(world, 'savings') + getProductDepositsBalance(world, 'current'),
  );
}

function sumLedgerBalancesWithPrefix(world: World, prefix: string): number {
  let total = 0;
  for (const [accountId, balance] of Object.entries(world.ledger.balances)) {
    if (accountId.startsWith(prefix)) total += balance;
  }
  return total;
}

/**
 * What the bank is worth in liquid-ish terms: all bank-owned cash wherever it
 * physically sits (central bank reserves, vault cash, collection vans, teller
 * drawers and cash carried by staff) plus outstanding loans minus deposits.
 * Moving cash between those places — ferrying a drawer to the vault, a van
 * pickup, the midnight credit — never changes it; approving a loan moves money
 * between cash and loans without changing it; interest raises it; transit
 * fees, wages and write-offs lower it.
 */
export function getYourMoneyBalance(world: World): Money {
  const outstanding = world.loans.reduce((total, loan) => total + loan.outstanding, 0);
  return toMoney(
    getReservesBalance(world) +
      getTotalVaultCashBalance(world) +
      getTotalCollectionInTransit(world) +
      sumLedgerBalancesWithPrefix(world, 'rush-transit-') +
      sumLedgerBalancesWithPrefix(world, deskCashAccountId('')) +
      sumLedgerBalancesWithPrefix(world, carriedCashAccountId('')) +
      outstanding -
      getDepositsBalance(world) -
      getEmergencyBorrowingOwed(world),
  );
}

/**
 * Net worth: your money plus the book value the ledger records for what the
 * bank owns — premises, land and equipment. Construction and item spending
 * moves cash into these asset accounts, so it changes your money but not net
 * worth; there is no depreciation.
 */
export function getNetWorthBalance(world: World): Money {
  const balance = (accountId: string): Money => world.ledger.balances[accountId] ?? toMoney(0);
  return toMoney(
    getYourMoneyBalance(world) +
      balance(ACCOUNT_IDS.premises) +
      balance(ACCOUNT_IDS.land) +
      balance(ACCOUNT_IDS.equipment),
  );
}
