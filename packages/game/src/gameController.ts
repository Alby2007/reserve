import {
  formatCalendarDate,
  brokenWorkstations,
  ACCOUNT_IDS,
  applyCommand,
  TOWN_LIVELIHOOD_MIXES,
  busyDayWithdrawalsPence,
  suggestedNoticeThresholdPence,
  emergencyBorrowingLimitPence,
  getEmergencyBorrowingOwed,
  createWorld,
  dayKind,
  DEFAULT_PLOT_HEIGHT,
  DEFAULT_PLOT_WIDTH,
  DEFAULT_STARTING_CASH_PENCE,
  FIXED_TIMESTEP_MS,
  getAccountCapacity,
  getDepositsBalance,
  getReservesBalance,
  getRooms,
  getStaffedCounterCount,
  getUsableCounters,
  getQueuingCustomerCount,
  getSavingsAccountMaximum,
  getVaultCashBalance,
  getDrawerCashBalance,
  getCashOnHand,
  getNetWorthBalance,
  getEmergencyLenderStatus,
  getInsolvencyStatus,
  getRegulatorStatus,
  getYourMoneyBalance,
  getActiveLoans,
  getTotalOutstandingLoans,
  getRecentLoanApplications,
  getUsableLoanDesks,
  countInMarketResidents,
  countByBank,
  getBankTradingStatus,
  getBranchOpeningChecklist,
  getPlotDefinition,
  getProductDepositsBalance,
  getBranchVaultCashCapacity,
  getTotalPendingCashOrders,
  getTownAppeal,
  hasUsableVault,
  leaverPricePart,
  hashWorld,
  quoteCommand,
  SAVE_VERSION,
  serialise,
  deserialise,
  step,
  toMoney,
  typicalDailyWithdrawalsPence,
  worldTimeAtTick,
  type Command,
  type CommandLogEntry,
  type CommandRejectedEvent,
  type CashPolicy,
  type GameSpeed,
  type Money,
  type SimEvent,
  type EmergencyLenderStatus,
  type InsolvencyStatus,
  type LenderCalledEvent,
  type LenderLoansTakenEvent,
  type RegulatorStatus,
  type ActiveLoan,
  type World,
  type WorldConfig,
  type ItemFacing,
  type RoomEvaluation,
  type StaffMember,
  type StaffCandidate,
  type StaffRole,
  type CustomerDailyFigures,
  type LoanDailyFigures,
  type LoanApplication,
  type LendingDailyFigures,
  type Livelihood,
  type LivelihoodRumour,
  type LivelihoodShock,
  type LoanStrictness,
  type LocalEconomyCondition,
  type PlotId,
  type BranchOpeningChecklist,
  type DepositProduct,
  type ServiceId,
  type Resident,
  type Personality,
  type MoodBand,
  type DayKind,
  getActiveBranch,
  averageDepositRateBps,
  currentBalancePence,
  dailyCarryPence,
  depositAppealBreakdown,
  depositMovementTotals,
  loansOutstandingPence,
  savingsBalancePence,
  totalDepositsPence,
  unlentDepositsPence,
  unlentDepositStoragePence,
  moneyMovementsToday as moneyMovementsTodaySim,
  type MoneyDayMovements,
} from '@reserve/sim';

import type { DeepReadonly } from './deepReadonly';
import { staffQuitMessage } from './insolvencyDisplay';
import { filingCabinetsFull } from './filingDisplay';
import { lenderCallMetMessage, lenderRolledOverMessage } from './lenderDisplay';
import { applicationMemoryDeclineDay, countCastlegateLending } from './lendingPanel';
import {
  livelihoodFalseAlarmText,
  loanBookByGroup,
  livelihoodTownStatusText,
  type LoanBookGroupRow,
} from './livelihoodDisplay';
import { REGULATOR_THIN_WARNING_MESSAGE } from './regulatorDisplay';
import { seasonSummaryText } from './rivalDisplay';
import { regulatorSpareCashPence } from './regulatorSpareCash';
import { normaliseSaveName, type ReserveSaveFile, type SaveKind } from './saveFormat';
import { defaultSaveName } from './saveViewModel';
import { plotJoinerEffectText } from './plotText';
import { calculateTimestepAdvance, effectiveGameSpeed, frameElapsedMs } from './fixedTimestep';
import {
  initialRefusalWatch,
  noteWithdrawalRefusals,
  withdrawalRefusedAlertText,
  type RefusalWatch,
} from './refusalAlert';
import {
  drawerCashEntries,
  drawersShortAtNextRefill,
  type DrawerCashEntry,
} from './drawerCashDisplay';
import { cashPolicyAutoBandMessage, cashPolicyEventMessage } from './cashPolicyMessage';

/** The next day on which the weekly auto cash re-read runs (days 1, 8, 15,
 * ... — see applyAutoCashMaintenance in the sim). Always strictly ahead:
 * once today's 08:00 check has passed, the panel means the next one. */
function nextAutoCashCheckDay(currentDay: number): number {
  const remainder = currentDay % 7;
  const daysUntil = remainder === 1 ? 7 : (8 - remainder) % 7;
  return currentDay + (daysUntil === 0 ? 7 : daysUntil);
}

export type BuildTool =
  | 'foundation'
  | 'floor'
  | 'wall'
  | 'door'
  | 'vault-door'
  | 'demolish'
  | 'bulldoze'
  | 'sell'
  | 'room-banking-hall'
  | 'room-vault'
  | 'room-office'
  | 'room-clear'
  | 'item-teller-counter'
  | 'item-chair'
  | 'item-desk'
  | 'item-filing-cabinet'
  | 'item-safe';

export type HudPanelId = 'staff' | 'today' | 'bank' | 'services' | 'town' | 'lending';

/** The public view of an active loan. Hidden borrower-fate fields —
 * stressValue, troubleDayOfTerm, baseDefaultChance and the recovery inputs —
 * are never part of it. */
export type SnapshotLoan = Pick<
  ActiveLoan,
  | 'id'
  | 'amount'
  | 'outstanding'
  | 'rateBps'
  | 'termDays'
  | 'assessment'
  | 'pricingBand'
  | 'approvedDay'
  | 'daysElapsed'
  | 'principalRepaid'
  | 'borrowerId'
>;

export interface HudSnapshot {
  day: number;
  dayKind: DayKind;
  weatherToday: string;
  tomorrowDayKind: DayKind;
  weatherTomorrow: string;
  timeText: string;
  reservesPence: Money;
  vaultCashPence: Money;
  vaultCapacityPence: Money;
  drawerCashPence: Money;
  cashOnHandPence: Money;
  drawerCashByCounter: readonly DrawerCashEntry[];
  drawerRefillShortfall: boolean;
  regulatorEnabled: boolean;
  regulator: RegulatorStatus;
  regulatorNoticeOpen: boolean;
  regulatorNoticeRepeat: boolean;
  regulatorLiftedOpen: boolean;
  loanWriteOffOpen: boolean;
  loanWriteOff: { count: number; totalWrittenOffPence: Money } | null;
  regulatorSpareCashPence: Money;
  regulatorEndOpen: boolean;
  insolvency: InsolvencyStatus;
  insolvencyWarningOpen: boolean;
  insolvencyLiftedOpen: boolean;
  insolvencyEndOpen: boolean;
  lender: EmergencyLenderStatus;
  lenderCall: LenderCalledEvent | null;
  lenderTaken: LenderLoansTakenEvent | null;
  bankRunActive: boolean;
  bankRunOpen: boolean;
  filingFullOpen: boolean;
  livelihoodRumourOpen: boolean;
  livelihoodRumourCard: { group: Livelihood; lineIndex: number } | null;
  livelihoodShockOpen: boolean;
  livelihoodShockCard: { group: Livelihood; lineIndex: number } | null;
  loanBookByGroup: readonly LoanBookGroupRow[];
  livelihoodRumour: LivelihoodRumour | null;
  livelihoodShock: LivelihoodShock | null;
  livelihoodTownStatusText: string | null;
  /** Town livelihood mix in percentage points (sums to 100), straight from
   * the town data. */
  livelihoodMix: readonly { group: Livelihood; share: number }[];
  /** The bank has ended: closed by the regulator or in administration. */
  bankEnded: boolean;
  savingsRateBps: number;
  rivalSavingsRateBps: number;
  rivalCurrentAccountFeePence: number;
  /** Castlegate's running offer for new savers, if one is on: the rate it
   * pays and the day it ends. No card or notice — the town panel is the
   * only place this shows. */
  rivalOffer: { rateBps: number; endDay: number } | null;
  /** The town log, newest first, capped by the sim. Text carries the day. */
  townLog: readonly { day: number; text: string }[];
  /** The season summary line above the log, null before anything happens. */
  townSeasonSummaryText: string | null;
  savingsAccountsOpen: number;
  savingsAccountLimit: number | null;
  savingsAccountCapacity: number;
  savingsAccountMaximum: number;
  savingsDepositsPence: Money;
  currentDepositsPence: Money;
  totalDepositsPence: Money;
  feeIncomePence: Money;
  yourMoneyPence: Money;
  netWorthPence: Money;
  pendingCashOrderPence: Money;
  pendingCashCollectionPence: Money;
  cashPolicy: CashPolicy;
  totalPendingCashOrderPence: Money;
  openingChecklist: BranchOpeningChecklist;
  services: Record<ServiceId, boolean>;
  currentAccountFeePence: Money;
  town: {
    name: string;
    population: number;
    plotName: string;
    plotJoinerEffect: string;
    bankingWithYou: number;
    castlegateCustomers: number;
    products: Record<
      DepositProduct,
      {
        customers: number;
        appeal: number;
        price: number;
        lastNightJoiners: number;
        lastNightLeavers: number;
        leavingAccounts: number;
      }
    >;
    trust: number;
    opened: boolean;
    trading: boolean;
    missing: string[];
    service: number;
    trustFactor: number;
    unhappyShare: number;
    averageWaitMinutes: number;
    personalities: Record<Personality, number>;
    moodBands: Record<MoodBand, number>;
  };
  hasUsableVault: boolean;
  seed: number;
  speed: GameSpeed;
  tool: BuildTool | null;
  highlightEnclosed: boolean;
  itemFacing: ItemFacing;
  openPanel: HudPanelId | null;
  openBuildCategory: string | null;
  lastMessage: { text: string; tone: 'info' | 'alert' } | null;
  withdrawalDaysRecorded: number;
  typicalDailyWithdrawalsPence: number;
  busyDayWithdrawalsPence: number;
  emergencyBorrowingOwedPence: number;
  emergencyBorrowingLimitPence: number;
  rushInTransitPence: number | null;
  noticeThreshold: { enabled: boolean; auto: boolean; thresholdPence: number };
  /** Calendar date of the next weekly auto cash check, for the panel's
   * "Next check ..." line. */
  nextAutoCashCheckText: string;
  dailyCashLimit: { enabled: boolean; limitPence: number };
  depositCost: {
    totalDepositsPence: number;
    savingsBalancePence: number;
    currentBalancePence: number;
    averageDepositRateBps: number;
    loansOutstandingPence: number;
    unlentDepositsPence: number;
    unlentInReservesPence: number;
    unlentIdleCashPence: number;
    dailyCarryPence: number;
  };
  depositMovement: {
    savings: {
      opened: number;
      closed: number;
      paidInPence: number;
      withdrawnPence: number;
      closedPence: number;
    };
    current: {
      opened: number;
      closed: number;
      paidInPence: number;
      withdrawnPence: number;
      closedPence: number;
    };
    leaverPriceFactor: number;
    serviceFactor: number;
    trustFactor: number;
    unhappyShare: number;
  };
  suggestedNoticeThresholdPence: number;
  bookingsDueTomorrow: { count: number; totalPence: number };
  cashRuleGuardActive: boolean;
  rushArrivalClockText: string | null;
  staff: Array<
    Pick<StaffMember, 'id' | 'name' | 'status' | 'fired' | 'role' | 'rarity' | 'ratings' | 'look'>
  >;
  staffPool: Record<
    StaffRole,
    Array<{
      slotIndex: number;
      candidate: (StaffCandidate & { daysUntilLeave: number }) | null;
      refillDay: number | null;
      daysUntilRefill: number | null;
    }>
  >;
  staffedCounters: number;
  usableCounters: number;
  countersNotWorking: number;
  servedToday: number;
  gaveUpToday: number;
  queuingCustomers: number;
  customerFiguresToday: CustomerDailyFigures;
  customerFiguresYesterday: CustomerDailyFigures;
  moneyMovementsToday: Record<string, Money>;
  moneyMovementsYesterday: Record<string, Money>;
  moneyRecentDays: readonly MoneyDayMovements[];
  ledgerAccountTypes: Record<string, string>;
  staffWageBillPence: Money;
  loanFiguresToday: LoanDailyFigures;
  loanFiguresYesterday: LoanDailyFigures;
  loanRatesBps: World['loanRatesBps'];
  loanBandCapsPence: World['loanBandCapsPence'];
  loanBandStats: World['loanBandStats'];
  inMarketBorrowers: number;
  /** Residents carrying the would-ever-borrow flag — the demand universe
   *  the in-market count is measured against, for the Lending panel. */
  wouldEverBorrowResidents: number;
  castlegateLending: { count: number; outstandingPence: Money };
  rivalLendingToYou: { count: number; outstandingPence: Money };
  rivalLoanRatesBps: { low: number; medium: number };
  localEconomy: LocalEconomyCondition;
  loanStrictness: LoanStrictness;
  loanMinimumReservePence: Money;
  activeLoans: readonly SnapshotLoan[];
  totalOutstandingLoansPence: Money;
  loanInterestReceivedPence: Money;
  loanWriteOffsPence: Money;
  inRecoveryCount: number;
  inRecoveryOutstandingAtDefaultPence: Money;
  recoveredToDatePence: Money;
  loanApplications: readonly (LoanApplication & {
    memoryText: string | null;
    memoryDeclineDay: number | null;
  })[];
  lendingFiguresToday: LendingDailyFigures;
  lendingFiguresYesterday: LendingDailyFigures;
  hasLoanOfficer: boolean;
  hasUsableLoanDesk: boolean;
}

/**
 * Inline credit memory for the application log: outcomes the bank remembers
 * for this borrower, plus the most recent prior assessment when one exists.
 * Only memory and assessments are ever shown — never the hidden truth.
 */
export function creditMemoryText(
  world: { town: { residents: readonly Resident[] } },
  application: { borrowerId: string | null; day: number },
): string | null {
  if (application.borrowerId === null) return null;
  const borrower = world.town.residents.find(
    (candidate) => candidate.id === application.borrowerId,
  );
  if (borrower === undefined) return null;
  const parts: string[] = [];
  // The panel shows what your bank knows: your file only. Castlegate's
  // assessments and outcomes sit in the same register memory but are the
  // society's records — the display never leaks them.
  const repaid = borrower.creditOutcomes.filter(
    (outcome) => outcome.outcome === 'repaid' && outcome.lender === 'you',
  ).length;
  const defaulted = borrower.creditOutcomes.filter(
    (outcome) => outcome.outcome === 'defaulted' && outcome.lender === 'you',
  ).length;
  if (repaid > 0) parts.push(`${repaid} repaid`);
  if (defaulted > 0) parts.push(`${defaulted} defaulted`);
  const priorAssessments = borrower.assessments.filter(
    (entry) => entry.day < application.day && entry.lender === 'you',
  );
  const latest = priorAssessments[priorAssessments.length - 1];
  if (latest !== undefined)
    parts.push(`assessed ${latest.risk} risk on ${formatCalendarDate(latest.day)}`);
  return parts.length === 0 ? null : parts.join(', ');
}

function formatClock(time: { hour: number; minute: number }): string {
  return `${time.hour.toString().padStart(2, '0')}:${time.minute.toString().padStart(2, '0')}`;
}

function jsonClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function cloneCommand(command: Command): Command {
  return jsonClone(command);
}

function commandLabel(command: Command, world: World): string {
  switch (command.type) {
    case 'build.foundation':
      return 'Foundation';
    case 'build.floor':
      return 'Floor';
    case 'build.wall':
      return 'Wall';
    case 'build.door':
      return 'Door';
    case 'build.vault-door':
      return 'Vault door';
    case 'item.place':
      return 'Item placement';
    case 'asset.sell':
      return 'Sale';
    case 'room.assign':
      return 'Room assignment';
    case 'room.clear':
      return 'Room clearing';
    case 'build.demolish':
      return 'Demolition';
    case 'build.bulldoze':
      return 'Bulldoze';
    case 'debug.spend':
      return 'Debug spend';
    case 'debug.set-trust':
      return 'Debug set trust';
    case 'cash.order':
      return 'Cash order';
    case 'cash.collect':
      return 'Cash collection';
    case 'cash.set-policy':
      return 'Standing cash rule';
    case 'cash.use-auto':
      return command.setting === 'cash-policy' ? 'Auto cash rule' : 'Auto notice threshold';
    case 'cash.rush-order':
      return 'Rush cash delivery';
    case 'cash.set-notice-threshold':
      return 'Notice for large withdrawals';
    case 'cash.set-daily-limit':
      return 'Daily cash limit';
    case 'reserves.borrow':
      return 'Emergency borrow';
    case 'reserves.repay':
      return 'Emergency repay';
    case 'branch.open':
      return 'Open for business';
    case 'loans.set-rate':
      return 'Loan rate';
    case 'loans.set-band-rate':
      return 'Loan band rate';
    case 'loans.set-band-cap':
      return 'Loan band cap';
    case 'loans.set-strictness':
      return 'Loan strictness';
    case 'loans.set-minimum-reserve':
      return 'Loan minimum reserve';
    case 'savings.set-rate':
      return 'Set savings rate';
    case 'savings.set-account-limit':
      return 'Set savings account limit';
    case 'service.set':
      return 'Set service';
    case 'current.set-fee':
      return 'Set current account fee';
    case 'staff.hire':
      return command.role === 'loan-officer' ? 'Hire loan officer' : 'Hire teller';
    case 'staff.pass':
      return 'Pass candidate';
    case 'staff.fire': {
      const role = world.branches
        .flatMap((branch) => branch.staff)
        .find((staff) => staff.id === command.staffId)?.role;
      return role === 'loan-officer' ? 'Fire loan officer' : 'Fire teller';
    }
    case 'counter.set-cash-band':
      return 'Counter cash band';
  }
}

/** How long an ordinary status message stays up in the header, in real
 * milliseconds: long enough to read, short enough that stale news stops
 * taking the warning slot. Alerts stay until replaced and are unaffected. */
export const STATUS_MESSAGE_DURATION_MS = 10_000;

export class GameController {
  private world: World;
  private config: WorldConfig;
  private readonly commandLog: CommandLogEntry[] = [];
  private readonly listeners = new Set<() => void>();
  private readonly eventListeners = new Set<(events: SimEvent[]) => void>();
  private animationFrameHandle: number | null = null;
  private lastTimestampMs: number | null = null;
  private accumulatorMs = 0;
  private speed: GameSpeed = 1;
  private resumeSpeed: 1 | 2 | 4 = 1;
  private tool: BuildTool | null = null;
  private highlightEnclosed = false;
  private itemFacing: ItemFacing = 'north';
  private openPanel: HudPanelId | null = null;
  private openBuildCategory: string | null = null;
  private lastMessage: { text: string; tone: 'info' | 'alert' } | null = null;
  /** The performance.now() clock reading when the current message was set;
   * the frame loop expires ordinary messages against it. Null means no
   * message or one written before clocks mattered (a loaded save). */
  private lastMessageSetAtMs: number | null = null;

  /** Every status-message write goes through here so the expiry clock is
   * always stamped — a message without a timestamp could never clear. */
  private writeStatusMessage(text: string, tone: 'info' | 'alert'): void {
    this.lastMessage = { text, tone };
    this.lastMessageSetAtMs = performance.now();
  }

  /**
   * Frame-derived message expiry: ordinary messages clear after
   * STATUS_MESSAGE_DURATION_MS of real time whether the game is paused or
   * running at any speed — the point is that stale news stops occupying the
   * warning slot. Alerts stay until replaced, so they are never expired.
   */
  private noteMessageExpiry(nowMs: number): void {
    if (
      this.lastMessage === null ||
      this.lastMessage.tone !== 'info' ||
      this.lastMessageSetAtMs === null
    ) {
      return;
    }
    if (nowMs - this.lastMessageSetAtMs < STATUS_MESSAGE_DURATION_MS) return;
    this.lastMessage = null;
    this.lastMessageSetAtMs = null;
    this.notify();
  }
  private refusalWatch: RefusalWatch = initialRefusalWatch;
  private roomEvaluations: readonly RoomEvaluation[] | null = null;
  private snapshot: HudSnapshot;

  public constructor(seed: number, plotId?: PlotId, regulatorEnabled = true) {
    this.config =
      plotId === undefined
        ? {
            seed,
            startingCash: DEFAULT_STARTING_CASH_PENCE,
            width: DEFAULT_PLOT_WIDTH,
            height: DEFAULT_PLOT_HEIGHT,
            regulatorEnabled,
          }
        : {
            seed,
            startingCash: DEFAULT_STARTING_CASH_PENCE,
            plotId,
            regulatorEnabled,
          };
    this.world = createWorld(this.config);
    this.snapshot = this.createSnapshot();
  }

  /**
   * Restore a complete game. The world itself is still validated only by the
   * sim's deserialise; this method restores the game-layer command log and
   * deliberately resets every UI-only field. Loading starts paused, with the
   * saved resume speed waiting behind Space.
   */
  public static fromSave(file: ReserveSaveFile): GameController {
    if (file.meta.saveVersion !== SAVE_VERSION) {
      throw new Error(
        `Save uses version ${file.meta.saveVersion}; this build reads ${SAVE_VERSION}.`,
      );
    }
    const controller = new GameController(file.config.seed, file.config.plotId);
    controller.config = jsonClone(file.config);
    controller.world = deserialise(JSON.stringify(file.state));
    controller.config.regulatorEnabled = controller.world.regulatorEnabled;
    controller.commandLog.length = 0;
    controller.commandLog.push(...jsonClone(file.commandLog));
    controller.speed = 0;
    controller.resumeSpeed = file.meta.resumeSpeed;
    controller.accumulatorMs = 0;
    controller.tool = null;
    controller.highlightEnclosed = false;
    controller.itemFacing = 'north';
    controller.openPanel = null;
    controller.openBuildCategory = null;
    controller.lastMessage = null;
    controller.refusalWatch = initialRefusalWatch;
    controller.roomEvaluations = null;
    controller.cashRuleGuardActive = false;
    controller.regulatorNoticeOpen = false;
    controller.regulatorNoticeRepeat = false;
    controller.regulatorLiftedOpen = false;
    controller.loanWriteOffOpen = false;
    controller.loanWriteOff = null;
    controller.regulatorEndOpen = controller.world.regulator.state === 'closed';
    controller.insolvencyWarningOpen = false;
    controller.insolvencyLiftedOpen = false;
    controller.insolvencyEndOpen = controller.world.insolvency.state === 'administration';
    controller.lenderCall = null;
    controller.lenderTaken = null;
    controller.bankRunOpen = false;
    controller.bankRunSeen = false;
    controller.filingFullOpen = false;
    controller.filingCabinetsWereFull = false;
    controller.livelihoodRumourOpen = false;
    controller.livelihoodRumourCard = null;
    controller.livelihoodShockOpen = false;
    controller.livelihoodShockCard = null;
    controller.snapshot = controller.createSnapshot();
    return controller;
  }

  public readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  public readonly subscribeEvents = (listener: (events: SimEvent[]) => void): (() => void) => {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  };

  public readonly getSnapshot = (): HudSnapshot => this.snapshot;

  public getWorld(): DeepReadonly<World> {
    return this.world;
  }

  /** Derived room data cached outside the mutable simulation world. */
  public getRoomEvaluations(): readonly RoomEvaluation[] {
    this.roomEvaluations ??= getRooms(getActiveBranch(this.world));
    return this.roomEvaluations;
  }

  public start(): void {
    if (this.animationFrameHandle !== null) {
      return;
    }

    this.lastTimestampMs = null;
    this.animationFrameHandle = requestAnimationFrame(this.onFrame);
  }

  public stop(): void {
    if (this.animationFrameHandle !== null) {
      cancelAnimationFrame(this.animationFrameHandle);
      this.animationFrameHandle = null;
    }

    this.lastTimestampMs = null;
  }

  public setSpeed(speed: GameSpeed): void {
    if (this.speed === speed) {
      return;
    }

    this.speed = speed;
    if (speed !== 0) {
      this.resumeSpeed = speed;
    }
    this.notify();
  }

  public togglePause(): void {
    this.setSpeed(this.speed === 0 ? this.resumeSpeed : 0);
  }

  public setTool(tool: BuildTool | null): void {
    if (this.tool === tool) {
      return;
    }

    this.tool = tool;
    this.notify();
  }

  public toggleEnclosureHighlight(): void {
    this.highlightEnclosed = !this.highlightEnclosed;
    this.notify();
  }

  public setOpenPanel(panel: HudPanelId | null): void {
    if (this.openPanel === panel) {
      return;
    }

    this.openPanel = panel;
    this.notify();
  }

  public setOpenBuildCategory(category: string | null): void {
    if (this.openBuildCategory === category) {
      return;
    }

    this.openBuildCategory = category;
    this.notify();
  }

  public rotateItemFacing(): void {
    const order: ItemFacing[] = ['north', 'east', 'south', 'west'];
    this.itemFacing = order[(order.indexOf(this.itemFacing) + 1) % order.length] ?? 'north';
    this.notify();
  }

  public hireCandidate(role: StaffRole, candidateId: string): SimEvent[] {
    return this.sendCommand({ type: 'staff.hire', role, candidateId });
  }

  public passCandidate(candidateId: string): SimEvent[] {
    return this.sendCommand({ type: 'staff.pass', candidateId });
  }

  public fireStaff(staffId: string): SimEvent[] {
    return this.sendCommand({ type: 'staff.fire', staffId });
  }

  public openForBusiness(): SimEvent[] {
    return this.sendCommand({ type: 'branch.open' });
  }

  public orderCash(amountPence: number): SimEvent[] {
    return this.sendCommand({ type: 'cash.order', amount: amountPence });
  }

  public cancelCashOrder(): SimEvent[] {
    return this.orderCash(0);
  }

  public collectCash(amountPence: number): SimEvent[] {
    return this.sendCommand({ type: 'cash.collect', amount: amountPence });
  }

  public setCashPolicy(enabled: boolean, minVaultPence: number, maxVaultPence: number): SimEvent[] {
    return this.sendCommand({
      type: 'cash.set-policy',
      enabled,
      minVaultPence,
      maxVaultPence,
    });
  }

  public setNoticeThreshold(enabled: boolean, thresholdPence: number): SimEvent[] {
    return this.sendCommand({
      type: 'cash.set-notice-threshold',
      enabled,
      thresholdPence,
    });
  }

  public useAutoCash(setting: 'cash-policy' | 'notice-threshold'): SimEvent[] {
    return this.sendCommand({ type: 'cash.use-auto', setting });
  }

  public setDailyCashLimit(enabled: boolean, limitPence: number): SimEvent[] {
    return this.sendCommand({
      type: 'cash.set-daily-limit',
      enabled,
      limitPence,
    });
  }

  public cancelCashCollection(): SimEvent[] {
    return this.collectCash(0);
  }

  public borrowEmergency(amountPence: number): SimEvent[] {
    return this.sendCommand({ type: 'reserves.borrow', amountPence });
  }

  public repayEmergency(amountPence: number): SimEvent[] {
    return this.sendCommand({ type: 'reserves.repay', amountPence });
  }

  public rushOrderCash(amountPence: number): SimEvent[] {
    return this.sendCommand({ type: 'cash.rush-order', amountPence });
  }

  public setSavingsRate(rateBps: number): SimEvent[] {
    return this.sendCommand({ type: 'savings.set-rate', rateBps });
  }

  public setSavingsAccountLimit(limit: number | null): SimEvent[] {
    return this.sendCommand({ type: 'savings.set-account-limit', limit });
  }

  public setService(service: ServiceId, enabled: boolean): SimEvent[] {
    return this.sendCommand({ type: 'service.set', service, enabled });
  }

  public setCurrentAccountFee(feePence: number): SimEvent[] {
    return this.sendCommand({ type: 'current.set-fee', feePence });
  }

  public setLoanRate(rateBps: number): SimEvent[] {
    return this.sendCommand({ type: 'loans.set-rate', rateBps });
  }

  public setLoanBandRate(band: 'low' | 'medium' | 'high', rateBps: number): SimEvent[] {
    return this.sendCommand({ type: 'loans.set-band-rate', band, rateBps });
  }

  public setLoanBandCap(band: 'low' | 'medium' | 'high', capPence: number): SimEvent[] {
    return this.sendCommand({ type: 'loans.set-band-cap', band, capPence });
  }

  public setLoanStrictness(strictness: LoanStrictness): SimEvent[] {
    return this.sendCommand({ type: 'loans.set-strictness', strictness });
  }

  public setLoanMinimumReserve(amountPence: number): SimEvent[] {
    return this.sendCommand({ type: 'loans.set-minimum-reserve', amount: amountPence });
  }

  public getTickProgress(): number {
    return Math.min(1, this.accumulatorMs / FIXED_TIMESTEP_MS);
  }

  public quote(command: Command) {
    return quoteCommand(this.world, command);
  }

  public sendCommand(command: Command): SimEvent[] {
    this.commandLog.push({ tick: this.world.tick, command: cloneCommand(command) });
    const label = commandLabel(command, this.world);
    const events = applyCommand(this.world, command);
    this.invalidateDerivedWorldState(events);
    const rejection = events.find(
      (event): event is CommandRejectedEvent => event.type === 'command.rejected',
    );

    this.writeStatusMessage(
      rejection === undefined
        ? command.type === 'branch.open'
          ? 'Open. Customers can join from tomorrow.'
          : `${label} accepted`
        : `Rejected: ${rejection.reason}`,
      'info',
    );
    this.noteStaffPoolEvent(events);
    this.noteCashPolicyEvent(events);
    this.noteLenderEvent(events);
    this.emitEvents(events);
    this.notify();
    return events;
  }

  /** The view-model default name for a save taken right now. */
  public defaultSaveName(kind: SaveKind): string {
    const time = worldTimeAtTick(this.world.tick);
    return defaultSaveName(this.world.town.name, time.day, time.minuteOfDay, kind);
  }

  /** Construct the disk save format at this exact world tick. */
  public createSaveFile(name: string, kind: SaveKind): ReserveSaveFile {
    if (this.world.regulator.state === 'closed') {
      throw new Error('The regulator has closed this bank.');
    }
    if (this.world.insolvency.state === 'administration') {
      throw new Error('This bank is in administration.');
    }
    const time = worldTimeAtTick(this.world.tick);
    const branch = getActiveBranch(this.world);
    const plot = getPlotDefinition(branch.plotId);
    const fallbackName = defaultSaveName(this.world.town.name, time.day, time.minuteOfDay, kind);
    return {
      reserveSave: 1,
      meta: {
        name: normaliseSaveName(name, fallbackName),
        kind,
        savedAt: new Date().toISOString(),
        saveVersion: SAVE_VERSION,
        townName: this.world.town.name,
        plotName: plot.name,
        day: time.day,
        minuteOfDay: time.minuteOfDay,
        netWorthPence: getNetWorthBalance(this.world),
        resumeSpeed: this.resumeSpeed,
      },
      config: jsonClone(this.config),
      commandLog: jsonClone(this.commandLog),
      state: JSON.parse(serialise(this.world)) as unknown,
    };
  }

  /** Save/autosave outcomes use the same HUD line as command outcomes. */
  public showMessage(text: string, tone: 'info' | 'alert'): void {
    this.writeStatusMessage(text, tone);
    this.notify();
  }

  public exportReplay(): string {
    return JSON.stringify(
      {
        saveVersion: SAVE_VERSION,
        config: this.config,
        commandLog: this.commandLog,
        finalTick: this.world.tick,
        finalHash: hashWorld(this.world),
      },
      null,
      2,
    );
  }

  private emitEvents(events: SimEvent[]): void {
    for (const listener of this.eventListeners) {
      listener(events);
    }
  }

  private readonly onFrame = (timestampMs: number): void => {
    if (this.animationFrameHandle === null) {
      return;
    }

    const elapsedMs = frameElapsedMs(this.lastTimestampMs, timestampMs);
    this.lastTimestampMs = timestampMs;

    const time = worldTimeAtTick(this.world.tick);
    const anyoneOnPlot =
      getActiveBranch(this.world).staff.some((staff) => staff.x >= 0 && staff.y >= 0) ||
      getActiveBranch(this.world).customers.some((customer) => customer.x >= 0 && customer.y >= 0);
    const effectiveSpeed = effectiveGameSpeed(time.day, time.minuteOfDay, this.speed, anyoneOnPlot);
    const advance = calculateTimestepAdvance(elapsedMs, effectiveSpeed, this.accumulatorMs);
    this.accumulatorMs = advance.accumulatorMs;

    if (advance.ticks > 0) {
      const events: SimEvent[] = [];
      let refusalAlertFired = false;
      for (let index = 0; index < advance.ticks; index += 1) {
        events.push(...step(this.world));
        // Per tick, not per frame: a fast batch can cross midnight, which
        // resets the figure, so a frame-level check could miss a refusal.
        if (this.noteWithdrawalRefusalAlert()) refusalAlertFired = true;
      }

      this.invalidateDerivedWorldState(events);
      this.noteStaffPoolEvent(events);
      this.noteCashPolicyEvent(events);
      this.noteRegulatorEvent(events);
      this.noteInsolvencyEvent(events);
      this.noteLenderEvent(events);
      this.noteLivelihoodEvent(events);
      this.noteBankRunTransition();
      if (refusalAlertFired) {
        // Written last so the alert is not overwritten by a routine message
        // from the same batch.
        this.writeStatusMessage(
          withdrawalRefusedAlertText(
            getActiveBranch(this.world).rushDelivery !== null,
            getActiveBranch(this.world).noticeThreshold.enabled,
          ),
          'alert',
        );
      }
      this.emitEvents(events);
      this.notify();
    }

    this.noteFilingTransition();
    this.noteMessageExpiry(timestampMs);
    this.animationFrameHandle = requestAnimationFrame(this.onFrame);
  };

  /**
   * The filing-full card is derived from the world each frame rather than
   * from events: account growth is gradual, so there is no single tick that
   * "fills" the cabinets, and nothing here may touch the save or the hash.
   * The edge is having-space-then-full; while the bank stays full the card
   * stays dismissed, and it can open again only after space came back.
   * Unlike every other card it never touches the speed — full cabinets are
   * a slow problem the player can fix in build mode at any pace.
   */
  private noteFilingTransition(): void {
    const full = filingCabinetsFull({
      accountsOpen: this.world.savingsAccounts.length,
      cabinetCapacity: getAccountCapacity(this.world),
      playerLimit: this.world.savingsAccountLimit,
    });
    if (full === this.filingCabinetsWereFull) return;
    this.filingCabinetsWereFull = full;
    this.filingFullOpen = full;
    this.notify();
  }

  private noteRegulatorEvent(events: readonly SimEvent[]): void {
    const writeOff = events.find((event) => event.type === 'loan.written-off');
    const regulatorCardOpens =
      writeOff !== undefined &&
      events.some(
        (event) =>
          event.tick === writeOff.tick &&
          (event.type === 'regulator.notice-served' ||
            event.type === 'regulator.notice-lifted' ||
            event.type === 'regulator.closed'),
      );
    if (writeOff?.type === 'loan.written-off') {
      this.loanWriteOff = {
        count: writeOff.count,
        totalWrittenOffPence: writeOff.totalWrittenOffPence,
      };
      this.speed = 0;
      if (!regulatorCardOpens) this.loanWriteOffOpen = true;
    }
    if (events.some((event) => event.type === 'regulator.warned')) {
      this.writeStatusMessage(REGULATOR_THIN_WARNING_MESSAGE, 'info');
    }
    const noticeServed = events.find((event) => event.type === 'regulator.notice-served');
    if (noticeServed?.type === 'regulator.notice-served') {
      this.speed = 0;
      this.regulatorNoticeOpen = true;
      this.regulatorNoticeRepeat = noticeServed.repeat;
    }
    if (events.some((event) => event.type === 'regulator.notice-lifted')) {
      this.speed = 0;
      this.regulatorLiftedOpen = true;
    }
    if (events.some((event) => event.type === 'regulator.closed')) {
      this.speed = 0;
      this.regulatorNoticeOpen = false;
      this.regulatorLiftedOpen = false;
      this.regulatorEndOpen = true;
    }
  }

  private noteInsolvencyEvent(events: readonly SimEvent[]): void {
    const quit = events.find((event) => event.type === 'staff.quit');
    if (quit?.type === 'staff.quit') {
      this.writeStatusMessage(staffQuitMessage(quit), 'alert');
    }
    if (events.some((event) => event.type === 'insolvency.warned')) {
      this.speed = 0;
      this.insolvencyWarningOpen = true;
    }
    if (events.some((event) => event.type === 'insolvency.lifted')) {
      this.speed = 0;
      this.insolvencyWarningOpen = false;
      this.insolvencyLiftedOpen = true;
    }
    if (events.some((event) => event.type === 'insolvency.administration')) {
      this.speed = 0;
      this.insolvencyWarningOpen = false;
      this.insolvencyLiftedOpen = false;
      this.insolvencyEndOpen = true;
    }
  }

  private noteLenderEvent(events: readonly SimEvent[]): void {
    for (const event of events) {
      if (event.type === 'lender.rolled-over') {
        this.writeStatusMessage(lenderRolledOverMessage(), 'info');
      } else if (event.type === 'lender.call-met') {
        this.lenderCall = null;
        this.writeStatusMessage(lenderCallMetMessage(), 'info');
      } else if (event.type === 'lender.called') {
        this.speed = 0;
        this.lenderCall = event;
      } else if (event.type === 'lender.loans-taken') {
        this.speed = 0;
        this.lenderCall = null;
        this.lenderTaken = event;
      }
    }
  }

  /**
   * Rumours and shocks arrive as ordinary incident events: each interrupts
   * once with its card. A faded rumour is only ever a status-line notice —
   * nothing happened, so nothing should stop the clock.
   */
  private noteLivelihoodEvent(events: readonly SimEvent[]): void {
    for (const event of events) {
      if (event.type === 'livelihood.rumour') {
        this.speed = 0;
        this.livelihoodRumourCard = { group: event.group, lineIndex: event.lineIndex };
        this.livelihoodRumourOpen = true;
      } else if (event.type === 'livelihood.shock') {
        this.speed = 0;
        // A rumour that resolves into the shock replaces its own card.
        this.livelihoodRumourOpen = false;
        this.livelihoodShockCard = { group: event.group, lineIndex: event.lineIndex };
        this.livelihoodShockOpen = true;
      } else if (event.type === 'livelihood.rumour-faded') {
        this.livelihoodRumourOpen = false;
        this.writeStatusMessage(livelihoodFalseAlarmText(event.group), 'info');
      }
    }
  }

  public dismissLivelihoodRumour(): void {
    this.livelihoodRumourOpen = false;
    this.notify();
  }

  public dismissLivelihoodShock(): void {
    this.livelihoodShockOpen = false;
    this.notify();
  }

  /**
   * The run state has no event of its own — it is a midnight derivation, not
   * an incident — so the controller watches for the inactive-to-active flip
   * after each batch and interrupts once per episode.
   */
  private bankRunSeen = false;

  private noteBankRunTransition(): void {
    const active = this.world.bankRun.active;
    if (active && !this.bankRunSeen) {
      this.bankRunSeen = true;
      this.speed = 0;
      this.bankRunOpen = true;
    } else if (!active) {
      this.bankRunSeen = false;
      this.bankRunOpen = false;
    }
  }

  public reopenBankRun(): void {
    if (!this.world.bankRun.active) return;
    this.bankRunOpen = true;
    this.notify();
  }

  public dismissBankRun(): void {
    this.bankRunOpen = false;
    this.notify();
  }

  public dismissFilingFull(): void {
    this.filingFullOpen = false;
    this.notify();
  }

  public reopenLenderCall(): void {
    const call = this.world.emergencyLender.call;
    if (call === null) return;
    this.lenderCall = {
      type: 'lender.called',
      tick: this.world.tick,
      day: worldTimeAtTick(this.world.tick).day,
      amountPence: call.amountPence,
      deadlineDay: call.deadlineDay,
      reason: call.reason,
    };
    this.notify();
  }

  public dismissLenderCall(): void {
    this.lenderCall = null;
    this.notify();
  }

  public dismissLenderTaken(): void {
    this.lenderTaken = null;
    this.notify();
  }

  public reopenInsolvencyWarning(): void {
    if (this.world.insolvency.state !== 'warned') return;
    this.insolvencyWarningOpen = true;
    this.notify();
  }

  public dismissInsolvencyWarning(): void {
    this.insolvencyWarningOpen = false;
    this.notify();
  }

  public dismissInsolvencyLifted(): void {
    this.insolvencyLiftedOpen = false;
    this.notify();
  }

  public dismissRegulatorNotice(): void {
    this.regulatorNoticeOpen = false;
    if (!this.loanWriteOffOpen) this.loanWriteOff = null;
    this.notify();
  }

  public dismissRegulatorLifted(): void {
    this.regulatorLiftedOpen = false;
    if (!this.loanWriteOffOpen) this.loanWriteOff = null;
    this.notify();
  }

  public dismissLoanWriteOff(): void {
    this.loanWriteOffOpen = false;
    this.loanWriteOff = null;
    this.notify();
  }

  private noteStaffPoolEvent(events: readonly SimEvent[]): void {
    let event:
      | Extract<
          SimEvent,
          {
            type: 'staff.candidate-arrived' | 'staff.candidate-passed' | 'staff.candidate-left';
          }
        >
      | undefined;
    for (let index = events.length - 1; index >= 0; index -= 1) {
      const candidate = events[index];
      if (
        candidate?.type === 'staff.candidate-arrived' ||
        candidate?.type === 'staff.candidate-passed' ||
        candidate?.type === 'staff.candidate-left'
      ) {
        event = candidate;
        break;
      }
    }
    if (event === undefined) return;
    this.writeStatusMessage(
      event.type === 'staff.candidate-arrived'
        ? `${event.name} is available for interview`
        : event.type === 'staff.candidate-passed'
          ? `${event.name} passed over`
          : `${event.name} left for a rival`,
      'info',
    );
  }

  private cashRuleGuardActive = false;
  private regulatorNoticeOpen = false;
  private regulatorNoticeRepeat = false;
  private regulatorLiftedOpen = false;
  private loanWriteOffOpen = false;
  private loanWriteOff: { count: number; totalWrittenOffPence: Money } | null = null;
  private regulatorEndOpen = false;
  private insolvencyWarningOpen = false;
  private insolvencyLiftedOpen = false;
  private insolvencyEndOpen = false;
  private lenderCall: LenderCalledEvent | null = null;
  private lenderTaken: LenderLoansTakenEvent | null = null;
  private livelihoodRumourOpen = false;
  private livelihoodRumourCard: { group: Livelihood; lineIndex: number } | null = null;
  private livelihoodShockOpen = false;
  private livelihoodShockCard: { group: Livelihood; lineIndex: number } | null = null;
  private bankRunOpen = false;
  private filingFullOpen = false;
  private filingCabinetsWereFull = false;

  private noteCashPolicyEvent(events: readonly SimEvent[]): void {
    let event: Extract<SimEvent, { type: 'cash.policy-collect' | 'cash.policy-order' }> | undefined;
    for (let index = events.length - 1; index >= 0; index -= 1) {
      const candidate = events[index];
      if (candidate?.type === 'cash.policy-collect' || candidate?.type === 'cash.policy-order') {
        event = candidate;
        break;
      }
    }
    let autoBandMessage: string | null = null;
    for (const candidate of events) {
      if (candidate.type === 'cash.policy-auto-band') {
        autoBandMessage = cashPolicyAutoBandMessage(candidate);
      }
    }
    if (event === undefined) {
      if (autoBandMessage !== null) this.writeStatusMessage(autoBandMessage, 'info');
      return;
    }
    this.cashRuleGuardActive =
      event.type === 'cash.policy-collect' ? event.guardKeptPence > 0 : event.guardAddedPence > 0;
    // The weekly re-read runs before the rule in the same 08:00 cycle, so a
    // band move and the order or collect it triggers arrive in one batch.
    // Writing them as separate messages would mean the routine shipment line
    // instantly overwrites the band move — the actual news — so they go out
    // as one line.
    const shipmentMessage = cashPolicyEventMessage(event);
    this.writeStatusMessage(
      autoBandMessage === null ? shipmentMessage : `${autoBandMessage} ${shipmentMessage}`,
      'info',
    );
  }

  /**
   * The sim has no per-refusal event, so the once-per-day alert is driven off
   * the customer figures: the running count rising means at least one new
   * refusal happened. Pure decision logic lives in refusalAlert.ts.
   */
  private noteWithdrawalRefusalAlert(): boolean {
    const day = worldTimeAtTick(this.world.tick).day;
    const refusals = this.world.customerFiguresToday.withdrawalsRefused;
    const result = noteWithdrawalRefusals(this.refusalWatch, day, refusals);
    this.refusalWatch = result.watch;
    return result.fire;
  }

  private invalidateDerivedWorldState(events: readonly SimEvent[]): void {
    if (
      events.some(
        (event) => event.type === 'world.tiles-changed' || event.type === 'world.items-changed',
      )
    ) {
      this.roomEvaluations = null;
    }
  }

  private createSnapshot(): HudSnapshot {
    const time = worldTimeAtTick(this.world.tick);
    const branch = getActiveBranch(this.world);
    const vaultCashPence = getVaultCashBalance(this.world, branch);
    const drawerCashByCounter = drawerCashEntries(this.world, branch);
    const depositStorage = unlentDepositStoragePence(this.world);

    return {
      day: time.day,
      dayKind: dayKind(time.day),
      weatherToday: this.world.weather.today,
      tomorrowDayKind: dayKind(time.day + 1),
      weatherTomorrow: this.world.weather.tomorrow,
      timeText: formatClock(time),
      reservesPence: getReservesBalance(this.world),
      vaultCashPence,
      vaultCapacityPence: getBranchVaultCashCapacity(branch),
      drawerCashPence: getDrawerCashBalance(this.world, branch),
      cashOnHandPence: getCashOnHand(this.world, branch),
      drawerCashByCounter,
      drawerRefillShortfall: drawersShortAtNextRefill(drawerCashByCounter, vaultCashPence),
      regulatorEnabled: this.world.regulatorEnabled,
      regulator: getRegulatorStatus(this.world),
      regulatorNoticeOpen: this.regulatorNoticeOpen,
      regulatorNoticeRepeat: this.regulatorNoticeRepeat,
      regulatorLiftedOpen: this.regulatorLiftedOpen,
      loanWriteOffOpen: this.loanWriteOffOpen,
      loanWriteOff: this.loanWriteOff,
      regulatorSpareCashPence: regulatorSpareCashPence(this.world, branch),
      regulatorEndOpen: this.regulatorEndOpen,
      insolvency: getInsolvencyStatus(this.world),
      insolvencyWarningOpen: this.insolvencyWarningOpen,
      insolvencyLiftedOpen: this.insolvencyLiftedOpen,
      insolvencyEndOpen: this.insolvencyEndOpen,
      lender: getEmergencyLenderStatus(this.world),
      lenderCall: this.lenderCall,
      lenderTaken: this.lenderTaken,
      bankRunActive: this.world.bankRun.active,
      bankRunOpen: this.bankRunOpen,
      filingFullOpen: this.filingFullOpen,
      livelihoodRumourOpen: this.livelihoodRumourOpen,
      livelihoodRumourCard: this.livelihoodRumourCard,
      livelihoodShockOpen: this.livelihoodShockOpen,
      livelihoodShockCard: this.livelihoodShockCard,
      loanBookByGroup: loanBookByGroup(
        getActiveLoans(this.world),
        this.world.town.residents,
        this.world.livelihoodShocks.rumour,
        this.world.livelihoodShocks.shock,
      ),
      livelihoodRumour: this.world.livelihoodShocks.rumour,
      livelihoodShock: this.world.livelihoodShocks.shock,
      livelihoodTownStatusText: livelihoodTownStatusText(
        this.world.livelihoodShocks.rumour,
        this.world.livelihoodShocks.shock,
        worldTimeAtTick(this.world.tick).day,
      ),
      livelihoodMix: (
        Object.entries(TOWN_LIVELIHOOD_MIXES[this.world.town.id]) as [Livelihood, number][]
      ).map(([group, share]) => ({ group, share })),
      bankEnded:
        this.world.regulator.state === 'closed' || this.world.insolvency.state === 'administration',
      savingsRateBps: this.world.savingsRateBps,
      rivalSavingsRateBps: this.world.town.rivalSavingsRateBps,
      rivalCurrentAccountFeePence: this.world.town.rivalCurrentAccountFeePence,
      rivalOffer:
        this.world.town.rival.offer === null
          ? null
          : {
              rateBps: this.world.town.rival.offer.rateBps,
              endDay: this.world.town.rival.offer.endDay,
            },
      townLog: this.world.town.log.map((entry) => ({ day: entry.day, text: entry.text })),
      townSeasonSummaryText: seasonSummaryText(
        this.world.town.log,
        worldTimeAtTick(this.world.tick).day,
      ),
      savingsAccountsOpen: this.world.savingsAccounts.length,
      savingsAccountLimit: this.world.savingsAccountLimit,
      savingsAccountCapacity: getAccountCapacity(this.world),
      savingsAccountMaximum: getSavingsAccountMaximum(this.world),
      savingsDepositsPence: getProductDepositsBalance(this.world, 'savings'),
      currentDepositsPence: getProductDepositsBalance(this.world, 'current'),
      totalDepositsPence: getDepositsBalance(this.world),
      feeIncomePence: toMoney(
        0 - (this.world.ledger.balances[ACCOUNT_IDS.feeIncome] ?? toMoney(0)),
      ),
      yourMoneyPence: getYourMoneyBalance(this.world),
      netWorthPence: getNetWorthBalance(this.world),
      pendingCashOrderPence: getActiveBranch(this.world).pendingCashOrderPence,
      pendingCashCollectionPence: toMoney(
        getActiveBranch(this.world).pendingCashCollectionPence ?? 0,
      ),
      cashPolicy: { ...getActiveBranch(this.world).cashPolicy },
      nextAutoCashCheckText: formatCalendarDate(
        nextAutoCashCheckDay(worldTimeAtTick(this.world.tick).day),
      ),
      totalPendingCashOrderPence: getTotalPendingCashOrders(this.world),
      openingChecklist: getBranchOpeningChecklist(this.world, getActiveBranch(this.world)),
      services: { ...this.world.services },
      currentAccountFeePence: this.world.currentAccountFeePence,
      town: (() => {
        const savingsAppeal = getTownAppeal(this.world, 'savings');
        const currentAppeal = getTownAppeal(this.world, 'current');
        const trading = getBankTradingStatus(this.world);
        const plot = getPlotDefinition(getActiveBranch(this.world).plotId);
        return {
          name: this.world.town.name,
          population: this.world.town.population,
          plotName: plot.name,
          plotJoinerEffect: plotJoinerEffectText(plot.joinerFactor),
          bankingWithYou: countByBank(this.world.town.residents).you,
          castlegateCustomers: countByBank(this.world.town.residents).castlegate,
          products: {
            savings: {
              customers: this.world.savingsAccounts.filter(
                (account) => account.product === 'savings',
              ).length,
              appeal: savingsAppeal.appeal,
              price: savingsAppeal.price,
              lastNightJoiners: this.world.town.lastNightJoinersByProduct.savings,
              lastNightLeavers: this.world.town.lastNightLeaversByProduct.savings,
              leavingAccounts: this.world.savingsAccounts.filter(
                (account) => account.product === 'savings' && account.leaving,
              ).length,
            },
            current: {
              customers: this.world.savingsAccounts.filter(
                (account) => account.product === 'current',
              ).length,
              appeal: currentAppeal.appeal,
              price: currentAppeal.price,
              lastNightJoiners: this.world.town.lastNightJoinersByProduct.current,
              lastNightLeavers: this.world.town.lastNightLeaversByProduct.current,
              leavingAccounts: this.world.savingsAccounts.filter(
                (account) => account.product === 'current' && account.leaving,
              ).length,
            },
          },
          trust: this.world.town.trust,
          opened: trading.opened,
          trading: trading.trading,
          missing: trading.missing,
          service: savingsAppeal.service,
          trustFactor: savingsAppeal.trustFactor,
          unhappyShare: savingsAppeal.unhappyShare,
          averageWaitMinutes: savingsAppeal.averageWaitMinutes,
          personalities: {
            ordinary: this.world.savingsAccounts.filter(
              (account) => account.person.personality === 'ordinary',
            ).length,
            loyal: this.world.savingsAccounts.filter(
              (account) => account.person.personality === 'loyal',
            ).length,
            bargain: this.world.savingsAccounts.filter(
              (account) => account.person.personality === 'bargain',
            ).length,
            impatient: this.world.savingsAccounts.filter(
              (account) => account.person.personality === 'impatient',
            ).length,
            worrier: this.world.savingsAccounts.filter(
              (account) => account.person.personality === 'worrier',
            ).length,
          },
          moodBands: {
            content: this.world.savingsAccounts.filter((account) => account.mood >= 50).length,
            unhappy: this.world.savingsAccounts.filter(
              (account) => account.mood >= 25 && account.mood < 50,
            ).length,
            'fed up': this.world.savingsAccounts.filter((account) => account.mood < 25).length,
          },
        };
      })(),
      hasUsableVault: hasUsableVault(getActiveBranch(this.world)),
      seed: this.world.seed,
      speed: this.speed,
      tool: this.tool,
      highlightEnclosed: this.highlightEnclosed,
      itemFacing: this.itemFacing,
      openPanel: this.openPanel,
      openBuildCategory: this.openBuildCategory,
      lastMessage: this.lastMessage,
      withdrawalDaysRecorded: getActiveBranch(this.world).withdrawnHistoryPence.length,
      typicalDailyWithdrawalsPence: typicalDailyWithdrawalsPence(getActiveBranch(this.world)),
      busyDayWithdrawalsPence: busyDayWithdrawalsPence(getActiveBranch(this.world)),
      emergencyBorrowingOwedPence: getEmergencyBorrowingOwed(this.world),
      emergencyBorrowingLimitPence: emergencyBorrowingLimitPence(this.world),
      rushInTransitPence: getActiveBranch(this.world).rushDelivery?.amountPence ?? null,
      noticeThreshold: { ...getActiveBranch(this.world).noticeThreshold },
      dailyCashLimit: { ...this.world.dailyCashLimit },
      depositCost: {
        totalDepositsPence: totalDepositsPence(this.world),
        savingsBalancePence: savingsBalancePence(this.world),
        currentBalancePence: currentBalancePence(this.world),
        averageDepositRateBps: averageDepositRateBps(this.world),
        loansOutstandingPence: loansOutstandingPence(this.world),
        unlentDepositsPence: unlentDepositsPence(this.world),
        unlentInReservesPence: depositStorage.reservesPence,
        unlentIdleCashPence: depositStorage.idleCashPence,
        dailyCarryPence: dailyCarryPence(this.world),
      },
      depositMovement: {
        savings: depositMovementTotals(this.world, 'savings'),
        current: depositMovementTotals(this.world, 'current'),
        leaverPriceFactor: leaverPricePart(this.world, 'savings', 'ordinary'),
        serviceFactor: depositAppealBreakdown(this.world, 'savings').serviceFactor,
        trustFactor: depositAppealBreakdown(this.world, 'savings').trustFactor,
        unhappyShare: depositAppealBreakdown(this.world, 'savings').unhappyShare,
      },
      suggestedNoticeThresholdPence: suggestedNoticeThresholdPence(this.world),
      bookingsDueTomorrow: (() => {
        const tomorrow = worldTimeAtTick(this.world.tick).day + 1;
        const due = getActiveBranch(this.world).withdrawalBookings.filter(
          (booking) => booking.collectDay === tomorrow,
        );
        return {
          count: due.length,
          totalPence: due.reduce((sum, booking) => sum + booking.amountPence, 0),
        };
      })(),
      cashRuleGuardActive: this.cashRuleGuardActive,
      rushArrivalClockText:
        getActiveBranch(this.world).rushDelivery !== null
          ? formatClock(worldTimeAtTick(getActiveBranch(this.world).rushDelivery!.arrivesAtTick))
          : null,
      loanFiguresToday: { ...this.world.loanFiguresToday },
      loanRatesBps: { ...this.world.loanRatesBps },
      loanBandCapsPence: { ...this.world.loanBandCapsPence },
      loanBandStats: {
        low: { ...this.world.loanBandStats.low },
        medium: { ...this.world.loanBandStats.medium },
        high: { ...this.world.loanBandStats.high },
      },
      inMarketBorrowers: countInMarketResidents(this.world),
      wouldEverBorrowResidents: this.world.town.residents.filter(
        (resident) => resident.wouldEverBorrow,
      ).length,
      castlegateLending: countCastlegateLending(
        getActiveLoans(this.world),
        (borrowerId) =>
          this.world.town.residents.find((resident) => resident.id === borrowerId)?.bank ===
          'castlegate',
      ),
      rivalLendingToYou: countCastlegateLending(
        this.world.town.rival.loans,
        (borrowerId) =>
          this.world.town.residents.find((resident) => resident.id === borrowerId)?.bank === 'you',
      ),
      rivalLoanRatesBps: { ...this.world.town.rivalLoanRatesBps },
      localEconomy: this.world.localEconomy.condition,
      loanStrictness: this.world.loanStrictness,
      loanMinimumReservePence: this.world.loanMinimumReservePence,
      activeLoans: getActiveLoans(this.world).map((loan) => ({
        id: loan.id,
        amount: loan.amount,
        outstanding: loan.outstanding,
        rateBps: loan.rateBps,
        termDays: loan.termDays,
        assessment: loan.assessment,
        pricingBand: loan.pricingBand,
        approvedDay: loan.approvedDay,
        daysElapsed: loan.daysElapsed,
        principalRepaid: loan.principalRepaid,
        borrowerId: loan.borrowerId,
      })),
      totalOutstandingLoansPence: getTotalOutstandingLoans(this.world),
      loanInterestReceivedPence: toMoney(
        0 - (this.world.ledger.balances[ACCOUNT_IDS.loanInterestIncome] ?? toMoney(0)),
      ),
      loanWriteOffsPence: this.world.ledger.balances[ACCOUNT_IDS.loanLosses] ?? toMoney(0),
      inRecoveryCount: this.world.pendingRecoveries.length,
      inRecoveryOutstandingAtDefaultPence: toMoney(
        this.world.pendingRecoveries.reduce(
          (total, recovery) => total + recovery.outstandingAtDefault,
          0,
        ),
      ),
      recoveredToDatePence: toMoney(
        0 - (this.world.ledger.balances[ACCOUNT_IDS.recoveries] ?? toMoney(0)),
      ),
      loanApplications: getRecentLoanApplications(this.world).map((application) => ({
        ...application,
        memoryText: creditMemoryText(this.world, application),
        memoryDeclineDay: applicationMemoryDeclineDay(
          application,
          application.borrowerId === null
            ? undefined
            : this.world.town.residents.find(
                (candidate) => candidate.id === application.borrowerId,
              ),
        ),
      })),
      lendingFiguresToday: { ...this.world.lendingFiguresToday },
      lendingFiguresYesterday: { ...this.world.lendingFiguresYesterday },
      hasLoanOfficer: getActiveBranch(this.world).staff.some(
        (staff) => staff.role === 'loan-officer' && !staff.fired,
      ),
      hasUsableLoanDesk: getUsableLoanDesks(getActiveBranch(this.world)).length > 0,
      loanFiguresYesterday: { ...this.world.loanFiguresYesterday },
      staff: getActiveBranch(this.world).staff.map((staff) => ({
        id: staff.id,
        name: staff.name,
        role: staff.role,
        status: staff.status,
        fired: staff.fired,
        rarity: staff.rarity,
        ratings: { ...staff.ratings },
        look: staff.look,
      })),
      staffPool: {
        teller: this.world.staffPool.slots.teller.map((slot, slotIndex) => ({
          slotIndex,
          candidate:
            slot.candidate === null
              ? null
              : {
                  ...slot.candidate,
                  ratings: { ...slot.candidate.ratings },
                  daysUntilLeave: Math.max(0, slot.candidate.expiresDay - time.day),
                },
          refillDay: slot.refillDay,
          daysUntilRefill: slot.refillDay === null ? null : Math.max(0, slot.refillDay - time.day),
        })),
        'loan-officer': this.world.staffPool.slots['loan-officer'].map((slot, slotIndex) => ({
          slotIndex,
          candidate:
            slot.candidate === null
              ? null
              : {
                  ...slot.candidate,
                  ratings: { ...slot.candidate.ratings },
                  daysUntilLeave: Math.max(0, slot.candidate.expiresDay - time.day),
                },
          refillDay: slot.refillDay,
          daysUntilRefill: slot.refillDay === null ? null : Math.max(0, slot.refillDay - time.day),
        })),
      },
      staffedCounters: getStaffedCounterCount(getActiveBranch(this.world)),
      usableCounters: getUsableCounters(getActiveBranch(this.world)).length,
      countersNotWorking: brokenWorkstations(getActiveBranch(this.world)).counters.length,
      servedToday: this.world.customerFiguresToday.served,
      gaveUpToday: this.world.customerFiguresToday.gaveUp,
      queuingCustomers: getQueuingCustomerCount(getActiveBranch(this.world)),
      customerFiguresToday: { ...this.world.customerFiguresToday },
      customerFiguresYesterday: { ...this.world.customerFiguresYesterday },
      moneyMovementsToday: moneyMovementsTodaySim(this.world),
      moneyMovementsYesterday: { ...this.world.moneyFigures.yesterdayMovements },
      moneyRecentDays: this.world.moneyFigures.recentDays.map((entry) => ({
        day: entry.day,
        movements: { ...entry.movements },
      })),
      ledgerAccountTypes: Object.fromEntries(
        Object.entries(this.world.ledger.accounts).map(([accountId, account]) => [
          accountId,
          account.type,
        ]),
      ),
      staffWageBillPence: getActiveBranch(this.world)
        .staff.filter((staff) => !staff.fired)
        .reduce((total, staff) => total + staff.dailyWagePence, 0) as Money,
    };
  }

  private notify(): void {
    this.snapshot = this.createSnapshot();
    for (const listener of this.listeners) {
      listener();
    }
  }
}
