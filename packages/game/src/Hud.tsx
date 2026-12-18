import {
  formatCalendarDate,
  CURRENT_ACCOUNT_FEE_STEP_PENCE,
  formatMoney,
  TRANSIT_FEE_PENCE,
  GAME_SPEEDS,
  LOAN_RATE_STEP_BPS,
  MAX_CURRENT_ACCOUNT_FEE_PENCE,
  MAX_LOAN_RATE_BPS,
  MAX_SAVINGS_RATE_BPS,
  MIN_LOAN_RATE_BPS,
  SAVINGS_RATE_STEP_BPS,
  toMoney,
  type LoanRisk,
} from '@reserve/sim';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactElement,
} from 'react';

import {
  bankingWarnings,
  clearAccountLimit,
  formatRateBps,
  nonNegativeIntegerInput,
  wholePoundsToPence,
} from './bankingPanel';
import {
  cashRuleAutoStatusOrNull,
  noticeAutoStatusOrNull,
  offerUseAuto,
  cashPolicyApplyEnabled,
  cashPolicyFormDiffers,
  cashPolicyFormStatus,
  effectiveStoredBand,
  cashShortfallWarning,
  idleVaultCashDailyCostPence,
  withdrawalsSummaryLine,
  parseCashPolicyInputs,
  shouldSyncCashPolicyForm,
  STANDING_CASH_RULE_TOOLTIP,
  EMERGENCY_BORROWING_TOOLTIP,
  emergencyAmountError,
  emergencyBorrowingDailyCostPence,
  emergencyFreezeStatusLine,
  emergencyStigmaWarning,
  RUSH_DELIVERY_FEE_SENTENCE,
  RUSH_DELIVERY_HINT,
  rushInTransitLine,
  rushOrderInputError,
  NOTICE_TOOLTIP,
  cashTomorrowForecast,
  formatWholePounds,
  noticeThresholdInputError,
  parseNoticeThresholdInput,
  DAILY_LIMIT_TOOLTIP,
  SUGGESTED_DAILY_LIMIT_PENCE,
  dailyLimitConfirmationLine,
  dailyLimitInputError,
  dailyLimitStatusLine,
  parseDailyLimitInput,
  depositCostView,
  depositMovementInput,
  depositMovementView,
} from './bankPanelModel';
import { clampedHoverCardLeft } from './staffMenuModel';
import { DRAWERS_SHORT_WARNING, drawerCashTooltip } from './drawerCashDisplay';
import {
  loanWriteOffCardModel,
  loanWriteOffLine,
  regulatorEndLine,
  CUSHION_NO_REGULATOR_LABEL,
  REGULATOR_FAILING_NOW_HEADER,
  regulatorHudView,
  regulatorLiftedCardModel,
  regulatorNoticeCardModel,
  regulatorStateLabel,
} from './regulatorDisplay';
import { bankRunCardModel, BANK_RUN_STATUS_TEXT } from './bankRunDisplay';
import {
  LIVELIHOOD_DISPLAY_NAMES,
  LIVELIHOOD_WHO,
  livelihoodRumourCardModel,
  livelihoodShockCardModel,
} from './livelihoodDisplay';
import {
  insolvencyEndCardModel,
  insolvencyLiftedCardModel,
  insolvencyStatusBarText,
  insolvencyWarningCardModel,
} from './insolvencyDisplay';
import {
  lenderCalledCardModel,
  lenderLoansTakenCardModel,
  lenderPanelLines,
  lenderStatusBarText,
} from './lenderDisplay';
import {
  incomeBreakdownTooltip,
  moneyBreakdownTooltip,
  moneyPeriodFigures,
  moneyRecentDaysLine,
  MONEY_TODAY_UNFINISHED_NOTE,
  profitRowDisplay,
} from './moneyDisplay';
import type { GameController } from './gameController';
import {
  castlegateLendingText,
  rivalLendingToYouText,
  inMarketBorrowersText,
  loanCapWipeOutWarning,
  applicationResultLabel,
  countLoansByRisk,
  freeToLendPence,
  lendingWarnings,
  strictnessAcceptsLine,
} from './lendingPanel';
import { filingFullCardModel, filingHeaderWarning } from './filingDisplay';
import { headerSlotView, type HeaderSlotItemKind } from './headerSlotDisplay';
import { measuredPanelBottom, measuredPanelTop, panelAfterToggle } from './panelLayout';
import { escapeLayerAction } from './escapeLayer';
import { isEditableKeyTarget } from './keyboardTargets';
import {
  activeToolSummary,
  toggleToolSelection,
  BUILD_MENU,
  categoryForTool,
  detailEntry,
  detailModelForEntry,
  nextOpenCategory,
} from './buildMenu';
import type { BuildTool } from './gameController';
import {
  ART_CHANGED_EVENT,
  getLoadedArtCatalog,
  isArtLoaded,
  readArtEnabled,
  writeArtEnabled,
} from './artState';
import { StaffMenu } from './StaffMenu';
import { AutosaveScheduler } from './autosaveScheduler';
import { attemptManualSave, createAutosaveWriter } from './saveWrites';
import { postSave } from './saveClient';

interface HudProps {
  controller: GameController;
  inputEnabled: boolean;
  onMainMenu: () => void;
  onChooseSave: () => void;
  onVisitMap: () => void;
}

type PanelId = 'staff' | 'today' | 'bank' | 'services' | 'town' | 'lending';

function factorText(value: number): string {
  return value.toFixed(2);
}

function percentText(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function capitaliseFirst(text: string): string {
  return text.length === 0 ? text : `${text[0]?.toUpperCase()}${text.slice(1)}`;
}

function dayKindLabel(kind: 'payday' | 'market' | 'normal'): string {
  return kind === 'payday' ? 'Payday' : kind === 'market' ? 'Market day' : 'Normal';
}

function speedLabel(speed: number): string {
  return speed === 0 ? 'Pause' : `${speed}x`;
}

function downloadReplay(controller: GameController): void {
  const blob = new Blob([controller.exportReplay()], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `reserve-replay-tick-${controller.getWorld().tick}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

/** Simple dependency-free schematic pictograms for menu categories and entries. */
function MenuIcon({ id }: { id: string }) {
  const shapes: Record<string, ReactElement> = {
    foundation: (
      <>
        <rect x="3" y="7" width="18" height="14" fill="none" strokeWidth="2" />
        <path d="M1 8 L12 1 L23 8" fill="none" strokeWidth="2" />
      </>
    ),
    wall: (
      <>
        <line x1="2" y1="8" x2="22" y2="8" strokeWidth="2" />
        <line x1="2" y1="14" x2="22" y2="14" strokeWidth="2" />
        <line x1="2" y1="20" x2="22" y2="20" strokeWidth="2" />
        <line x1="8" y1="8" x2="8" y2="14" strokeWidth="2" />
        <line x1="16" y1="14" x2="16" y2="20" strokeWidth="2" />
      </>
    ),
    door: (
      <>
        <rect x="6" y="3" width="12" height="18" fill="none" strokeWidth="2" />
        <circle cx="15" cy="12" r="1.6" />
      </>
    ),
    'vault-door': (
      <>
        <rect x="4" y="3" width="16" height="18" fill="none" strokeWidth="3" />
        <circle cx="12" cy="12" r="4" fill="none" strokeWidth="2" />
      </>
    ),
    paving: (
      <>
        <rect x="3" y="3" width="8" height="8" fill="none" strokeWidth="2" />
        <rect x="13" y="3" width="8" height="8" fill="none" strokeWidth="2" />
        <rect x="3" y="13" width="8" height="8" fill="none" strokeWidth="2" />
        <rect x="13" y="13" width="8" height="8" fill="none" strokeWidth="2" />
      </>
    ),
    room: (
      <rect x="4" y="4" width="16" height="16" fill="none" strokeWidth="2" strokeDasharray="4 2" />
    ),
    clear: (
      <>
        <rect
          x="4"
          y="4"
          width="16"
          height="16"
          fill="none"
          strokeWidth="2"
          strokeDasharray="4 2"
        />
        <line x1="8" y1="8" x2="16" y2="16" strokeWidth="2" />
        <line x1="16" y1="8" x2="8" y2="16" strokeWidth="2" />
      </>
    ),
    counter: (
      <>
        <rect x="3" y="9" width="18" height="5" fill="none" strokeWidth="2" />
        <line x1="6" y1="14" x2="6" y2="20" strokeWidth="2" />
        <line x1="18" y1="14" x2="18" y2="20" strokeWidth="2" />
      </>
    ),
    chair: (
      <>
        <line x1="8" y1="4" x2="8" y2="12" strokeWidth="2" />
        <line x1="8" y1="12" x2="16" y2="12" strokeWidth="2" />
        <line x1="16" y1="12" x2="16" y2="20" strokeWidth="2" />
        <line x1="8" y1="12" x2="8" y2="20" strokeWidth="2" />
      </>
    ),
    desk: (
      <>
        <rect x="3" y="8" width="18" height="4" fill="none" strokeWidth="2" />
        <line x1="5" y1="12" x2="5" y2="20" strokeWidth="2" />
        <line x1="19" y1="12" x2="19" y2="20" strokeWidth="2" />
      </>
    ),
    cabinet: (
      <>
        <rect x="6" y="3" width="12" height="18" fill="none" strokeWidth="2" />
        <line x1="6" y1="9" x2="18" y2="9" strokeWidth="2" />
        <line x1="6" y1="15" x2="18" y2="15" strokeWidth="2" />
      </>
    ),
    safe: (
      <>
        <rect x="4" y="4" width="16" height="16" fill="none" strokeWidth="2" />
        <circle cx="12" cy="12" r="4" fill="none" strokeWidth="2" />
        <line x1="12" y1="8" x2="12" y2="16" strokeWidth="2" />
      </>
    ),
    bulldoze: (
      <>
        <path d="M3 18 L21 18" strokeWidth="2" />
        <path d="M5 18 L8 8 L16 8 L19 18" fill="none" strokeWidth="2" />
        <line x1="12" y1="8" x2="12" y2="4" strokeWidth="2" />
      </>
    ),
    demolish: (
      <>
        <line x1="5" y1="19" x2="19" y2="5" strokeWidth="2" />
        <path d="M14 3 L21 10" strokeWidth="3" />
      </>
    ),
    sell: (
      <>
        <circle cx="12" cy="12" r="9" fill="none" strokeWidth="2" />
        <path
          d="M9 9.5 C9 8 10.5 7 12 7 C13.5 7 15 8 15 9.5 C15 12 9 11 9 14 C9 15.5 10.5 17 12 17 C13.5 17 15 15.5 15 14.5"
          fill="none"
          strokeWidth="1.6"
        />
      </>
    ),
    object: (
      <>
        <rect x="4" y="8" width="10" height="10" fill="none" strokeWidth="2" />
        <circle cx="17" cy="8" r="4" fill="none" strokeWidth="2" />
      </>
    ),
    remove: (
      <>
        <path d="M4 7 L20 7" strokeWidth="2" />
        <path d="M8 7 L8 20 L16 20 L16 7" fill="none" strokeWidth="2" />
        <line x1="10" y1="4" x2="14" y2="4" strokeWidth="2" />
      </>
    ),
  };
  return (
    <svg
      aria-hidden="true"
      className="menu-icon"
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
    >
      {shapes[id] ?? <rect x="5" y="5" width="14" height="14" fill="none" strokeWidth="2" />}
    </svg>
  );
}

/** The order in which figures hide when the header's first row runs out of
 * width — least important first. */
const FIGURE_HIDE_PRIORITY = ['queuing', 'gaveup', 'served', 'tomorrow'] as const;

const LOAN_BAND_RATES_TOOLTIP =
  'Riskier borrowers pay more and default more. Every band can make money at the right rate, but defaults rise when the local economy weakens, and riskier bands are hit hardest. A more accurate loan officer makes every band safer.';

function InfoTooltip({ id, text }: { id: string; text: string }): ReactElement {
  const cardRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (card === null) return;
    const anchor = card.parentElement?.getBoundingClientRect();
    const rect = card.getBoundingClientRect();
    if (anchor === undefined) return;
    const desiredLeft = anchor.left - rect.width - 8;
    const left = clampedHoverCardLeft(desiredLeft, rect.width, window.innerWidth);
    const maximumTop = Math.max(8, window.innerHeight - rect.height - 8);
    const top = Math.min(Math.max(8, anchor.top), maximumTop);
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
  }, []);

  return (
    <div className="info-tooltip" id={id} ref={cardRef} role="tooltip">
      {text.split('\n').map((line) => (
        <p key={line}>{line}</p>
      ))}
    </div>
  );
}

export function Hud({ controller, inputEnabled, onMainMenu, onChooseSave, onVisitMap }: HudProps) {
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const [artVisible, setArtVisible] = useState(isArtLoaded());
  const [artOn, setArtOn] = useState(readArtEnabled());
  const [, setArtVersion] = useState(0);
  useEffect(() => {
    const refresh = (): void => {
      setArtVisible(isArtLoaded());
      setArtOn(readArtEnabled());
      setArtVersion((version) => version + 1);
    };
    window.addEventListener(ART_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(ART_CHANGED_EVENT, refresh);
  }, []);
  const [cashOrderPounds, setCashOrderPounds] = useState('');
  const [cashCollectPounds, setCashCollectPounds] = useState('');
  const [cashOrderError, setCashOrderError] = useState<string | null>(null);
  const [cashCollectError, setCashCollectError] = useState<string | null>(null);
  const [cashPolicyMinPounds, setCashPolicyMinPounds] = useState('');
  const [cashPolicyMaxPounds, setCashPolicyMaxPounds] = useState('');
  const [cashPolicyError, setCashPolicyError] = useState<string | null>(null);
  const [cashPolicyEnabled, setCashPolicyEnabled] = useState(false);
  const [noticeEnabled, setNoticeEnabled] = useState(false);
  const [noticePounds, setNoticePounds] = useState('');
  const [noticeError, setNoticeError] = useState<string | null>(null);
  const [noticeTooltipOpen, setNoticeTooltipOpen] = useState(false);
  const [noticeTouched, setNoticeTouched] = useState(false);
  const [dailyLimitPounds, setDailyLimitPounds] = useState(
    String(SUGGESTED_DAILY_LIMIT_PENCE / 100),
  );
  const [dailyLimitError, setDailyLimitError] = useState<string | null>(null);
  const [dailyLimitTooltipOpen, setDailyLimitTooltipOpen] = useState(false);
  const [dailyLimitConfirmOpen, setDailyLimitConfirmOpen] = useState(false);
  const [dailyLimitTouched, setDailyLimitTouched] = useState(false);
  const [emergencyPounds, setEmergencyPounds] = useState('');
  const [emergencyError, setEmergencyError] = useState<string | null>(null);
  const [emergencyTooltipOpen, setEmergencyTooltipOpen] = useState(false);
  const [cashRuleTooltipOpen, setCashRuleTooltipOpen] = useState(false);
  const [bandRatesTooltipOpen, setBandRatesTooltipOpen] = useState(false);
  const [accountLimitInput, setAccountLimitInput] = useState('');
  const [minimumReserveInput, setMinimumReserveInput] = useState('');
  const [minimumReserveError, setMinimumReserveError] = useState<string | null>(null);
  const [bandCapInputs, setBandCapInputs] = useState<Record<LoanRisk, string>>({
    low: '',
    medium: '',
    high: '',
  });
  const [bandCapErrors, setBandCapErrors] = useState<Record<LoanRisk, string | null>>({
    low: null,
    medium: null,
    high: null,
  });
  const [accountLimitError, setAccountLimitError] = useState<string | null>(null);
  const [openingCardMinimised, setOpeningCardMinimised] = useState(false);
  const [saveFormOpen, setSaveFormOpen] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [saveBusy, setSaveBusy] = useState(false);
  const [mainMenuBusy, setMainMenuBusy] = useState(false);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const autosaveSchedulerRef = useRef<AutosaveScheduler | null>(null);
  const manualSaveInFlightRef = useRef<Promise<boolean> | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const footerRef = useRef<HTMLElement | null>(null);
  const figuresRowRef = useRef<HTMLDivElement | null>(null);
  const [figuresHidden, setFiguresHidden] = useState<readonly string[]>([]);

  /* When the figures row overflows, the least important figures hide one at
     a time — queuing first, then gave-up, then served, then tomorrow's
     forecast — rather than wrapping or squeezing into unreadability. The
     order is deliberate: the counters duplicate what the scene and the
     Today panel already show, and the forecast is advisory. Everything else
     in the row — the day, the clock, the money — never hides. Layout effects
     run synchronously before paint, so the iterations are never visible.
     Hiding is conservative within a window size: widening the window resets
     it and the row recomputes. */
  useLayoutEffect(() => {
    const row = figuresRowRef.current;
    if (row === null) return;
    if (row.scrollWidth - row.clientWidth <= 1) return;
    const next = FIGURE_HIDE_PRIORITY.find((key) => !figuresHidden.includes(key));
    if (next === undefined) return;
    setFiguresHidden((current) => (current.includes(next) ? current : [...current, next]));
  }, [figuresHidden, snapshot]);
  useEffect(() => {
    const reset = (): void => setFiguresHidden([]);
    window.addEventListener('resize', reset);
    return () => window.removeEventListener('resize', reset);
  }, []);
  const [detailTool, setDetailTool] = useState<BuildTool | null>(null);
  const openCategory = snapshot.openBuildCategory;

  useEffect(() => {
    const scheduler = new AutosaveScheduler({
      getTick: () => controller.getWorld().tick,
      isExternalSaveInFlight: () => manualSaveInFlightRef.current !== null,
      save: (() => {
        const write = createAutosaveWriter(
          () => controller.createSaveFile('', 'autosave'),
          postSave,
          (text, tone) => controller.showMessage(text, tone),
        );
        return async () => {
          if (snapshot.bankEnded) return;
          await write();
        };
      })(),
    });
    autosaveSchedulerRef.current = scheduler;
    scheduler.start();
    return () => {
      scheduler.stop();
      if (autosaveSchedulerRef.current === scheduler) autosaveSchedulerRef.current = null;
    };
  }, [controller]);

  useEffect(() => {
    if (!inputEnabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || isEditableKeyTarget(event.target)) {
        return;
      }
      if (saveFormOpen) {
        setSaveFormOpen(false);
        return;
      }
      if (leaveConfirmOpen) {
        setLeaveConfirmOpen(false);
        return;
      }
      const action = escapeLayerAction(
        openCategory !== null,
        controller.getSnapshot().tool !== null,
      );
      if (action === 'close-flyout') {
        controller.setOpenBuildCategory(null);
        setDetailTool(null);
      } else if (action === 'deselect-tool') {
        controller.setTool(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inputEnabled, openCategory, controller, saveFormOpen, leaveConfirmOpen]);
  const [panelTop, setPanelTop] = useState('3rem');
  const [panelBottom, setPanelBottom] = useState('6rem');
  const openPanel = snapshot.openPanel;
  const storedCashPolicy = snapshot.cashPolicy;
  const cashPolicyIsDefault =
    !storedCashPolicy.enabled &&
    storedCashPolicy.minVaultPence === 0 &&
    storedCashPolicy.maxVaultPence === 0;

  // Re-sync the rule inputs when the stored policy itself changes (Apply,
  // save or replay load). Snapshot refreshes alone must not clobber unapplied
  // edits, so a dirty form is left untouched unless the stored policy moved.
  const cashPolicyStoredKey = `${storedCashPolicy.enabled}:${storedCashPolicy.minVaultPence}:${storedCashPolicy.maxVaultPence}:${cashPolicyIsDefault}`;
  const lastCashPolicyKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const storedChanged = lastCashPolicyKeyRef.current !== cashPolicyStoredKey;
    lastCashPolicyKeyRef.current = cashPolicyStoredKey;
    const band = effectiveStoredBand(
      storedCashPolicy.minVaultPence,
      storedCashPolicy.maxVaultPence,
      cashPolicyIsDefault,
      snapshot.vaultCapacityPence,
    );
    const dirty = cashPolicyFormDiffers(
      cashPolicyEnabled,
      cashPolicyMinPounds,
      cashPolicyMaxPounds,
      storedCashPolicy.enabled,
      band.minVaultPence,
      band.maxVaultPence,
    );
    if (!shouldSyncCashPolicyForm(storedChanged, dirty)) return;
    setCashPolicyEnabled(storedCashPolicy.enabled);
    setCashPolicyMinPounds(String(storedCashPolicy.minVaultPence / 100));
    setCashPolicyMaxPounds(String(band.maxVaultPence / 100));
  }, [
    cashPolicyStoredKey,
    cashPolicyEnabled,
    cashPolicyMinPounds,
    cashPolicyMaxPounds,
    storedCashPolicy.enabled,
    storedCashPolicy.minVaultPence,
    storedCashPolicy.maxVaultPence,
    cashPolicyIsDefault,
    snapshot.vaultCapacityPence,
  ]);
  const peopleArtCatalog = artOn ? getLoadedArtCatalog() : null;

  useEffect(() => {
    const header = headerRef.current;
    const footer = footerRef.current;
    if (header === null || footer === null) return;
    const update = () => {
      setPanelTop(measuredPanelTop(header.getBoundingClientRect().bottom));
      setPanelBottom(measuredPanelBottom(footer.getBoundingClientRect().height));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(header);
    observer.observe(footer);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
  }, []);

  const togglePanel = (panel: PanelId): void => {
    controller.setOpenPanel(panelAfterToggle(openPanel, panel));
  };

  const submitCashOrder = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const amount = wholePoundsToPence(cashOrderPounds);
    if (amount === null || amount <= 0) {
      setCashOrderError('Enter a positive whole number of pounds.');
      return;
    }
    setCashOrderError(null);
    controller.orderCash(amount);
  };

  const submitCashCollection = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const amount = wholePoundsToPence(cashCollectPounds);
    if (amount === null || amount <= 0) {
      setCashCollectError('Enter a positive whole number of pounds.');
      return;
    }
    setCashCollectError(null);
    controller.collectCash(amount);
  };

  const sendCashPolicy = (enabled: boolean, minPence: number, maxPence: number): void => {
    const events = controller.setCashPolicy(enabled, minPence, maxPence);
    const rejection = events.find((entry) => entry.type === 'command.rejected');
    setCashPolicyError(
      rejection !== undefined && rejection.type === 'command.rejected' ? rejection.reason : null,
    );
  };

  const onCashPolicyApply = (): void => {
    const parsed = parseCashPolicyInputs(cashPolicyMinPounds, cashPolicyMaxPounds);
    if (parsed === null) {
      setCashPolicyError('Enter whole numbers of pounds.');
      return;
    }
    sendCashPolicy(cashPolicyEnabled, parsed.minVaultPence, parsed.maxVaultPence);
  };

  const onUseAutoCashPolicy = (): void => {
    controller.useAutoCash('cash-policy');
    setCashPolicyError(null);
  };

  const onUseAutoNotice = (): void => {
    controller.useAutoCash('notice-threshold');
    setNoticeError(null);
    setNoticeTouched(false);
  };

  const onNoticeApply = (): void => {
    const parsed = parseNoticeThresholdInput(noticePounds);
    if (parsed === null) {
      setNoticeError('Enter a whole number of pounds.');
      return;
    }
    const events = controller.setNoticeThreshold(noticeEnabled, parsed);
    const rejection = events.find((entry) => entry.type === 'command.rejected');
    setNoticeError(
      rejection !== undefined && rejection.type === 'command.rejected' ? rejection.reason : null,
    );
    setNoticeTouched(false);
  };

  const sendDailyLimit = (enabled: boolean): void => {
    const parsed = parseDailyLimitInput(dailyLimitPounds);
    if (parsed === null) {
      setDailyLimitError(
        dailyLimitInputError(dailyLimitPounds) ?? 'Enter a whole number of pounds.',
      );
      return;
    }
    const events = controller.setDailyCashLimit(enabled, parsed);
    const rejection = events.find((entry) => entry.type === 'command.rejected');
    setDailyLimitError(
      rejection !== undefined && rejection.type === 'command.rejected' ? rejection.reason : null,
    );
    setDailyLimitTouched(false);
    setDailyLimitConfirmOpen(false);
  };

  const onDailyLimitToggle = (): void => {
    if (snapshot.dailyCashLimit.enabled) {
      // Turning it off costs nothing and needs no confirmation.
      sendDailyLimit(false);
    } else {
      // Turning it on is a public announcement: confirm in-panel, never a
      // browser dialog.
      setDailyLimitConfirmOpen(true);
    }
  };

  // Pre-fill the threshold field with the suggestion until the player edits
  // it, and keep it in step with the applied setting afterwards.
  useEffect(() => {
    if (noticeTouched) return;
    setNoticeEnabled(snapshot.noticeThreshold.enabled);
    setNoticePounds(
      snapshot.noticeThreshold.enabled
        ? String(snapshot.noticeThreshold.thresholdPence / 100)
        : String(snapshot.suggestedNoticeThresholdPence / 100),
    );
  }, [
    noticeTouched,
    snapshot.noticeThreshold.enabled,
    snapshot.noticeThreshold.thresholdPence,
    snapshot.suggestedNoticeThresholdPence,
  ]);

  const noticeAutoLine = noticeAutoStatusOrNull(
    snapshot.noticeThreshold.auto,
    snapshot.noticeThreshold.enabled,
    snapshot.noticeThreshold.thresholdPence,
  );

  const sendEmergency = (direction: 'borrow' | 'repay'): void => {
    const error = direction === 'borrow' ? emergencyBorrowError : emergencyRepayError;
    if (error !== null) {
      setEmergencyError(error);
      return;
    }
    const amountPence = Number(emergencyPounds.trim()) * 100;
    const events =
      direction === 'borrow'
        ? controller.borrowEmergency(amountPence)
        : controller.repayEmergency(amountPence);
    const rejection = events.find((event) => event.type === 'command.rejected');
    if (rejection !== undefined && rejection.type === 'command.rejected') {
      setEmergencyError(rejection.reason);
    } else {
      setEmergencyError(null);
      setEmergencyPounds('');
    }
  };

  const onRushOrder = (): void => {
    const inputError = rushOrderInputError(cashOrderPounds);
    if (inputError !== null) {
      setCashOrderError(inputError);
      return;
    }
    const events = controller.rushOrderCash(Number(cashOrderPounds.trim()) * 100);
    const rejection = events.find((event) => event.type === 'command.rejected');
    if (rejection !== undefined && rejection.type === 'command.rejected') {
      setCashOrderError(rejection.reason);
    } else {
      setCashOrderError(null);
    }
  };
  const rushTransitLine = rushInTransitLine(
    snapshot.rushInTransitPence,
    snapshot.rushArrivalClockText,
  );

  const cashPolicyBand = effectiveStoredBand(
    storedCashPolicy.minVaultPence,
    storedCashPolicy.maxVaultPence,
    cashPolicyIsDefault,
    snapshot.vaultCapacityPence,
  );
  const cashPolicyStatus = cashPolicyFormStatus(
    cashPolicyEnabled,
    cashPolicyMinPounds,
    cashPolicyMaxPounds,
    storedCashPolicy.enabled,
    cashPolicyBand.minVaultPence,
    cashPolicyBand.maxVaultPence,
    snapshot.vaultCapacityPence,
  );
  const cashPolicyApplyOn = cashPolicyApplyEnabled(
    cashPolicyEnabled,
    cashPolicyMinPounds,
    cashPolicyMaxPounds,
    storedCashPolicy.enabled,
    cashPolicyBand.minVaultPence,
    cashPolicyBand.maxVaultPence,
    snapshot.vaultCapacityPence,
  );

  const submitAccountLimit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const limit = nonNegativeIntegerInput(accountLimitInput);
    if (limit === null) {
      setAccountLimitError('Enter a whole number of accounts.');
      return;
    }
    setAccountLimitError(null);
    controller.setSavingsAccountLimit(limit);
  };

  const submitMinimumReserve = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const amount = wholePoundsToPence(minimumReserveInput);
    if (amount === null) {
      setMinimumReserveError('Enter a non-negative whole number of pounds.');
      return;
    }
    setMinimumReserveError(null);
    controller.setLoanMinimumReserve(amount);
  };

  const submitBandCap =
    (band: LoanRisk) =>
    (event: FormEvent<HTMLFormElement>): void => {
      event.preventDefault();
      const amount = wholePoundsToPence(bandCapInputs[band]);
      if (amount === null) {
        setBandCapErrors((previous) => ({
          ...previous,
          [band]: 'Enter a non-negative whole number of pounds.',
        }));
        return;
      }
      const events = controller.setLoanBandCap(band, amount);
      const rejection = events.find((entry) => entry.type === 'command.rejected');
      setBandCapErrors((previous) => ({
        ...previous,
        [band]:
          rejection !== undefined && rejection.type === 'command.rejected'
            ? rejection.reason
            : null,
      }));
    };

  const warnings = bankingWarnings({
    withdrawalsRefusedToday: snapshot.customerFiguresToday.withdrawalsRefused,
    hasUsableVault: snapshot.hasUsableVault,
    accountsOpen: snapshot.savingsAccountsOpen,
    savingsAccountMaximum: snapshot.savingsAccountMaximum,
    filingCabinetCapacity: snapshot.savingsAccountCapacity,
  });
  const withdrawalWarningInput = {
    withdrawalDaysRecorded: snapshot.withdrawalDaysRecorded,
    typicalDailyWithdrawalsPence: snapshot.typicalDailyWithdrawalsPence,
    busyDayWithdrawalsPence: snapshot.busyDayWithdrawalsPence,
    ruleEnabled: snapshot.cashPolicy.enabled,
    ruleMinVaultPence: snapshot.cashPolicy.minVaultPence,
    vaultCashPence: snapshot.vaultCashPence,
  };
  const withdrawalsLine = withdrawalsSummaryLine(withdrawalWarningInput);
  const shortfallWarning = cashShortfallWarning(withdrawalWarningInput);
  const cashTomorrow = cashTomorrowForecast({
    vaultCashPence: snapshot.vaultCashPence,
    arrivingPence: snapshot.pendingCashOrderPence + (snapshot.rushInTransitPence ?? 0),
    bookingsDueCount: snapshot.bookingsDueTomorrow.count,
    bookingsDueTotalPence: snapshot.bookingsDueTomorrow.totalPence,
    cashRuleEnabled: snapshot.cashPolicy.enabled,
    busyDayWithdrawalsPence: snapshot.busyDayWithdrawalsPence,
  });
  const noticeInputError = noticeThresholdInputError(noticePounds, noticeEnabled);
  // Pre-fill the daily limit with the suggestion until the player edits it.
  useEffect(() => {
    if (!dailyLimitTouched && !snapshot.dailyCashLimit.enabled) {
      setDailyLimitPounds(String(SUGGESTED_DAILY_LIMIT_PENCE / 100));
    }
  }, [dailyLimitTouched, snapshot.dailyCashLimit.enabled]);

  const dailyLimitParsedError = dailyLimitTouched ? dailyLimitInputError(dailyLimitPounds) : null;

  const emergencyInput = {
    owedPence: snapshot.emergencyBorrowingOwedPence,
    limitPence: snapshot.emergencyBorrowingLimitPence,
    amountPounds: emergencyPounds,
    localEconomy: snapshot.localEconomy,
  };
  const emergencyBorrowError = emergencyAmountError(
    emergencyInput,
    'borrow',
    snapshot.reservesPence,
  );
  const emergencyRepayError = emergencyAmountError(emergencyInput, 'repay', snapshot.reservesPence);
  const emergencyWarning = emergencyStigmaWarning(emergencyInput);
  const emergencyFreezeLine = emergencyFreezeStatusLine(snapshot.emergencyBorrowingOwedPence);
  const lowerRate = snapshot.savingsRateBps - SAVINGS_RATE_STEP_BPS;
  const higherRate = snapshot.savingsRateBps + SAVINGS_RATE_STEP_BPS;
  const lowerFee = snapshot.currentAccountFeePence - CURRENT_ACCOUNT_FEE_STEP_PENCE;
  const higherFee = snapshot.currentAccountFeePence + CURRENT_ACCOUNT_FEE_STEP_PENCE;
  const serviceRows = [
    ['savings', 'Savings accounts'],
    ['current', 'Current accounts'],
    ['personal-loans', 'Personal loans'],
  ] as const;
  const today = snapshot.customerFiguresToday;
  const yesterday = snapshot.customerFiguresYesterday;
  const depositCost = depositCostView({
    totalDepositsPence: snapshot.depositCost.totalDepositsPence,
    savingsBalancePence: snapshot.depositCost.savingsBalancePence,
    currentBalancePence: snapshot.depositCost.currentBalancePence,
    savingsRateBps: snapshot.savingsRateBps,
    averageDepositRateBps: snapshot.depositCost.averageDepositRateBps,
    loansOutstandingPence: snapshot.depositCost.loansOutstandingPence,
    unlentDepositsPence: snapshot.depositCost.unlentDepositsPence,
    unlentInReservesPence: snapshot.depositCost.unlentInReservesPence,
    unlentIdleCashPence: snapshot.depositCost.unlentIdleCashPence,
    dailyCarryPence: snapshot.depositCost.dailyCarryPence,
  });
  const { failingNowLine, guidanceLine, modeLabel, cushionText } = regulatorHudView(
    snapshot.regulatorEnabled,
    snapshot.regulator,
  );
  const mergedLoanWriteOff = snapshot.loanWriteOffOpen ? null : snapshot.loanWriteOff;
  const noticeCard = regulatorNoticeCardModel(
    snapshot.regulator,
    snapshot.regulatorSpareCashPence,
    snapshot.cashPolicy.enabled,
    mergedLoanWriteOff,
    snapshot.regulatorNoticeRepeat,
  );
  const liftedCard = regulatorLiftedCardModel(snapshot.regulator, mergedLoanWriteOff);
  const insolvencyBarText = insolvencyStatusBarText(snapshot.insolvency);
  const insolvencyWarningCard = insolvencyWarningCardModel(snapshot.insolvency);
  const insolvencyLiftedCard = insolvencyLiftedCardModel();
  const insolvencyEndCard = insolvencyEndCardModel(
    snapshot.day,
    snapshot.insolvency.netWorthPence,
    snapshot.totalDepositsPence,
  );
  const lenderBarText = lenderStatusBarText(snapshot.lender);
  const bankRunCard = bankRunCardModel();
  const livelihoodRumourCard =
    snapshot.livelihoodRumourCard !== null
      ? livelihoodRumourCardModel(
          snapshot.livelihoodRumourCard.group,
          snapshot.livelihoodRumourCard.lineIndex,
        )
      : null;
  const livelihoodShockCard =
    snapshot.livelihoodShockCard !== null
      ? livelihoodShockCardModel(
          snapshot.livelihoodShockCard.group,
          snapshot.livelihoodShockCard.lineIndex,
        )
      : null;
  const lenderCallCard =
    snapshot.lenderCall === null ? null : lenderCalledCardModel(snapshot.lenderCall);
  const lenderTakenCard =
    snapshot.lenderTaken === null ? null : lenderLoansTakenCardModel(snapshot.lenderTaken);
  const loanWriteOffCard =
    snapshot.loanWriteOff === null ? null : loanWriteOffCardModel(snapshot.loanWriteOff);
  const depositMovement = depositMovementView(depositMovementInput(snapshot));
  const moneyToday = moneyPeriodFigures(snapshot.moneyMovementsToday, snapshot.ledgerAccountTypes);
  const moneyYesterday = moneyPeriodFigures(
    snapshot.moneyMovementsYesterday,
    snapshot.ledgerAccountTypes,
  );
  const moneyLine = moneyRecentDaysLine(
    snapshot.moneyRecentDays.map((entry) =>
      moneyPeriodFigures(entry.movements, snapshot.ledgerAccountTypes),
    ),
  );
  const filingWarning = filingHeaderWarning({
    accountsOpen: snapshot.savingsAccountsOpen,
    cabinetCapacity: snapshot.savingsAccountCapacity,
    playerLimit: snapshot.savingsAccountLimit,
  });
  const slotView = headerSlotView({
    bankEndedText: snapshot.bankEnded
      ? snapshot.insolvency.state === 'administration'
        ? 'In administration'
        : 'Bank closed'
      : null,
    bankRunText: snapshot.bankRunActive ? BANK_RUN_STATUS_TEXT : null,
    failingNowText: failingNowLine !== null ? REGULATOR_FAILING_NOW_HEADER : null,
    insolvencyText: insolvencyBarText,
    regulatorNoticeText:
      snapshot.regulator.state === 'under-notice'
        ? `Regulator notice: ${snapshot.regulator.daysLeft ?? 0} days left`
        : null,
    lenderText: lenderBarText,
    alertMessageText: snapshot.lastMessage?.tone === 'alert' ? snapshot.lastMessage.text : null,
    thinCushionText:
      snapshot.regulatorEnabled && snapshot.regulator.state === 'thin' && failingNowLine === null
        ? 'Thin cushion'
        : null,
    filingWarning,
    infoMessageText: snapshot.lastMessage?.tone === 'info' ? snapshot.lastMessage.text : null,
  });
  /** What clicking a slot item does — what the scattered warnings each did
   * before they shared one slot. Kinds without an action never render as
   * buttons, so this is only called for clickable ones. */
  const activateSlotItem = (kind: HeaderSlotItemKind): void => {
    if (kind === 'bank-run') controller.reopenBankRun();
    if (kind === 'failing-now' || kind === 'regulator-notice') controller.setOpenPanel('bank');
    if (kind === 'insolvency') controller.reopenInsolvencyWarning();
    if (kind === 'lender-call') controller.reopenLenderCall();
  };
  const filingCard = filingFullCardModel({
    accountsOpen: snapshot.savingsAccountsOpen,
    cabinetCapacity: snapshot.savingsAccountCapacity,
    playerLimit: snapshot.savingsAccountLimit,
  });
  const profitRow = profitRowDisplay(moneyToday.profit, moneyYesterday.profit);
  type FigureRow = [string, string, string] | [string, string, string, string];
  const todayGroups: Array<{ heading: string; rows: FigureRow[] }> = [
    {
      heading: 'Money',
      rows: [
        [
          'Income',
          formatMoney(moneyToday.income),
          formatMoney(moneyYesterday.income),
          incomeBreakdownTooltip(moneyToday.incomeBreakdown),
        ],
        ['Wages', formatMoney(moneyToday.wages), formatMoney(moneyYesterday.wages)],
        [
          'Other costs',
          formatMoney(moneyToday.otherCosts),
          formatMoney(moneyYesterday.otherCosts),
          moneyBreakdownTooltip(moneyToday.otherCostBreakdown),
        ],
        [profitRow.label, profitRow.today, profitRow.yesterday],
      ],
    },
    {
      heading: 'Customers',
      rows: [
        ['Arrived', String(today.arrived), String(yesterday.arrived)],
        ['Served', String(today.served), String(yesterday.served)],
        ['Gave up', String(today.gaveUp), String(yesterday.gaveUp)],
        [
          'Unserved at closing',
          String(today.unservedAtClosing),
          String(yesterday.unservedAtClosing),
        ],
        ['Turned away', String(today.turnedAway), String(yesterday.turnedAway)],
        [
          'Average wait',
          `${today.averageWaitMinutes.toFixed(1)} min`,
          `${yesterday.averageWaitMinutes.toFixed(1)} min`,
        ],
      ],
    },
    {
      heading: 'Savings',
      rows: [
        ['Accounts opened', String(today.accountsOpened), String(yesterday.accountsOpened)],
        ['Accounts closed', String(today.accountsClosed), String(yesterday.accountsClosed)],
        ['Joiners lost', String(today.accountsLost), String(yesterday.accountsLost)],
        ['Paid in', formatMoney(today.paidIn), formatMoney(yesterday.paidIn)],
        ['Withdrawn', formatMoney(today.withdrawn), formatMoney(yesterday.withdrawn)],
        [
          'Withdrawals refused',
          String(today.withdrawalsRefused),
          String(yesterday.withdrawalsRefused),
        ],
        [
          'Savings interest paid',
          formatMoney(today.interestPaid),
          formatMoney(yesterday.interestPaid),
        ],
        [
          'Reserve interest',
          formatMoney(today.interestEarned),
          formatMoney(yesterday.interestEarned),
        ],
        ['Fees collected', formatMoney(today.feesCollected), formatMoney(yesterday.feesCollected)],
      ],
    },
    {
      heading: 'Loans',
      rows: [
        [
          'Loan applicants',
          String(snapshot.loanFiguresToday.arrived),
          String(snapshot.loanFiguresYesterday.arrived),
        ],
        [
          'Interviews',
          String(snapshot.loanFiguresToday.interviewed),
          String(snapshot.loanFiguresYesterday.interviewed),
        ],
        [
          'Loans gave up',
          String(snapshot.loanFiguresToday.gaveUp),
          String(snapshot.loanFiguresYesterday.gaveUp),
        ],
        [
          'Loans turned away',
          String(snapshot.loanFiguresToday.turnedAway),
          String(snapshot.loanFiguresYesterday.turnedAway),
        ],
        [
          'Loans unserved at closing',
          String(snapshot.loanFiguresToday.unservedAtClosing),
          String(snapshot.loanFiguresYesterday.unservedAtClosing),
        ],
        [
          'Loans approved',
          String(snapshot.lendingFiguresToday.approved),
          String(snapshot.lendingFiguresYesterday.approved),
        ],
        [
          'Declined (risk)',
          String(snapshot.lendingFiguresToday.declinedRisk),
          String(snapshot.lendingFiguresYesterday.declinedRisk),
        ],
        [
          'Declined (reserves)',
          String(snapshot.lendingFiguresToday.declinedReserves),
          String(snapshot.lendingFiguresYesterday.declinedReserves),
        ],
        [
          'Declined terms',
          String(snapshot.lendingFiguresToday.declinedTerms),
          String(snapshot.lendingFiguresYesterday.declinedTerms),
        ],
        [
          'Amount lent',
          formatMoney(snapshot.lendingFiguresToday.amountLent),
          formatMoney(snapshot.lendingFiguresYesterday.amountLent),
        ],
        [
          'Principal repaid',
          formatMoney(snapshot.lendingFiguresToday.principalRepaid),
          formatMoney(snapshot.lendingFiguresYesterday.principalRepaid),
        ],
        [
          'Loan interest',
          formatMoney(snapshot.lendingFiguresToday.interestReceived),
          formatMoney(snapshot.lendingFiguresYesterday.interestReceived),
        ],
        [
          'Loan defaults',
          String(snapshot.lendingFiguresToday.defaults),
          String(snapshot.lendingFiguresYesterday.defaults),
        ],
        [
          'Written off',
          formatMoney(snapshot.lendingFiguresToday.amountWrittenOff),
          formatMoney(snapshot.lendingFiguresYesterday.amountWrittenOff),
        ],
        [
          'Recovered',
          formatMoney(snapshot.lendingFiguresToday.recovered),
          formatMoney(snapshot.lendingFiguresYesterday.recovered),
        ],
      ],
    },
  ];

  const freeToLend = freeToLendPence(
    snapshot.reservesPence,
    snapshot.totalPendingCashOrderPence,
    snapshot.loanMinimumReservePence,
  );
  const lendingWarningList = lendingWarnings({
    hasLoanOfficer: snapshot.hasLoanOfficer,
    hasUsableLoanDesk: snapshot.hasUsableLoanDesk,
    freeToLendPence: freeToLend,
  });
  const capWipeOutWarning = loanCapWipeOutWarning(
    snapshot.loanBandCapsPence,
    snapshot.loanStrictness,
    snapshot.regulator.ownMoneyPence,
  );
  if (capWipeOutWarning !== null) lendingWarningList.push(capWipeOutWarning);
  const riskCounts = countLoansByRisk(snapshot.activeLoans);
  const recentApplications = [...snapshot.loanApplications].reverse().slice(0, 20);

  const openSaveForm = (): void => {
    setSaveName(controller.defaultSaveName('manual'));
    setSaveFormOpen(true);
  };

  const submitSaveForm = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (saveBusy || manualSaveInFlightRef.current !== null || snapshot.bankEnded) return;
    const tick = controller.getWorld().tick;
    setSaveBusy(true);
    const write = attemptManualSave(
      () => controller.createSaveFile(saveName, 'manual'),
      // A manual save never overlaps an autosave already writing. Marking the
      // manual write before this await also makes the interval skip instead.
      async () => autosaveSchedulerRef.current?.waitForInFlight(),
      postSave,
      () => {
        autosaveSchedulerRef.current?.markSuccessfulSave(tick);
        controller.showMessage('Saved', 'info');
        setSaveFormOpen(false);
      },
      (message) => controller.showMessage(`Save failed: ${message}`, 'alert'),
    );
    manualSaveInFlightRef.current = write;
    void write.finally(() => {
      if (manualSaveInFlightRef.current === write) manualSaveInFlightRef.current = null;
      setSaveBusy(false);
    });
  };

  const requestMainMenu = (): void => {
    if (mainMenuBusy) return;
    setMainMenuBusy(true);
    const attempt = (async () => {
      const manualSave = manualSaveInFlightRef.current;
      if (manualSave !== null && !(await manualSave)) return 'failed';
      const scheduler = autosaveSchedulerRef.current;
      return scheduler === null ? ('failed' as const) : scheduler.forceFire();
    })();
    void attempt
      .then((result) => {
        if (result === 'failed' || result === 'in-flight') {
          setLeaveConfirmOpen(true);
        } else {
          onMainMenu();
        }
      })
      .finally(() => setMainMenuBusy(false));
  };

  return (
    <>
      <header ref={headerRef} className="status-bar" aria-label="Bank status">
        <div className="status-row status-row-figures" ref={figuresRowRef}>
          <h1>Reserve</h1>
          {modeLabel !== null && (
            <span className="mode-badge" title="No regulator: this bank cannot be closed.">
              {modeLabel}
            </span>
          )}
          <span>
            {formatCalendarDate(snapshot.day)} — {dayKindLabel(snapshot.dayKind)} ·{' '}
            {snapshot.weatherToday}
          </span>
          <span>{snapshot.timeText}</span>
          {figuresHidden.includes('tomorrow') ? null : (
            <span className="shrinkable" data-figure="tomorrow" title="Tomorrow">
              Tomorrow: {dayKindLabel(snapshot.tomorrowDayKind)} · {snapshot.weatherTomorrow}
            </span>
          )}
          <span className="cash-status">Reserves {formatMoney(snapshot.reservesPence)}</span>
          <span>
            Vault {formatMoney(snapshot.vaultCashPence)} /{' '}
            {formatMoney(snapshot.vaultCapacityPence)} · In drawers{' '}
            <span
              className="drawer-cash-amount"
              title={drawerCashTooltip(snapshot.drawerCashByCounter)}
            >
              {formatMoney(snapshot.drawerCashPence)}
            </span>
          </span>
          <span>
            Counters {snapshot.staffedCounters}/{snapshot.usableCounters}
            {snapshot.countersNotWorking > 0 && `, ${snapshot.countersNotWorking} not working`}
          </span>
          {figuresHidden.includes('served') ? null : (
            <span className="shrinkable" data-figure="served">
              Served {snapshot.servedToday}
            </span>
          )}
          {figuresHidden.includes('gaveup') ? null : (
            <span className="shrinkable" data-figure="gaveup">
              Gave up {snapshot.gaveUpToday}
            </span>
          )}
          {figuresHidden.includes('queuing') ? null : (
            <span className="shrinkable" data-figure="queuing">
              Queuing {snapshot.queuingCustomers}
            </span>
          )}
        </div>
        <div className="status-row status-row-buttons">
          <button type="button" onClick={onVisitMap}>
            Map
          </button>
          <button
            aria-pressed={openPanel === 'staff'}
            className={openPanel === 'staff' ? 'active' : ''}
            type="button"
            onClick={() => togglePanel('staff')}
          >
            Staff
          </button>
          <button
            aria-pressed={openPanel === 'today'}
            className={openPanel === 'today' ? 'active' : ''}
            type="button"
            onClick={() => togglePanel('today')}
          >
            Today
          </button>
          <button
            aria-pressed={openPanel === 'bank'}
            className={openPanel === 'bank' ? 'active' : ''}
            type="button"
            onClick={() => togglePanel('bank')}
          >
            Bank
          </button>
          <button
            aria-pressed={openPanel === 'services'}
            className={openPanel === 'services' ? 'active' : ''}
            type="button"
            onClick={() => togglePanel('services')}
          >
            Services
          </button>
          <button
            aria-pressed={openPanel === 'town'}
            className={openPanel === 'town' ? 'active' : ''}
            type="button"
            onClick={() => togglePanel('town')}
          >
            Town
          </button>
          <button
            aria-pressed={openPanel === 'lending'}
            className={openPanel === 'lending' ? 'active' : ''}
            type="button"
            onClick={() => togglePanel('lending')}
          >
            Lending
          </button>
          {artVisible && (
            <button
              aria-pressed={artOn}
              className={artOn ? 'active' : ''}
              type="button"
              onClick={() => {
                writeArtEnabled(!artOn);
                window.dispatchEvent(new Event(ART_CHANGED_EVENT));
              }}
            >
              Art: {artOn ? 'on' : 'off'}
            </button>
          )}
          <span>Seed {snapshot.seed}</span>
          <div className="speed-controls" aria-label="Simulation speed">
            {GAME_SPEEDS.map((speed) => (
              <button
                aria-pressed={snapshot.speed === speed}
                className={snapshot.speed === speed ? 'active' : ''}
                key={speed}
                onClick={() => controller.setSpeed(speed)}
                type="button"
              >
                {speedLabel(speed)}
              </button>
            ))}
          </div>
          {slotView.primary !== null && (
            // The single warning slot, dead last in the header: everything
            // that comes and goes competes for this one fixed position, so
            // nothing arriving or leaving can move a button. The hover list
            // shows every active item in full; clickable rows do what the
            // old scattered warnings did.
            <div className="header-slot">
              {slotView.primary.clickable ? (
                <button
                  className={`header-slot-primary header-slot-${slotView.primary.tone}`}
                  type="button"
                  onClick={() => activateSlotItem(slotView.primary!.kind)}
                >
                  {slotView.slotText}
                </button>
              ) : (
                <span className={`header-slot-primary header-slot-${slotView.primary.tone}`}>
                  {slotView.slotText}
                </span>
              )}
              <div className="header-slot-hover">
                {slotView.items.map((slotItem) =>
                  slotItem.clickable ? (
                    <button
                      className={`header-slot-row header-slot-${slotItem.tone}`}
                      key={slotItem.kind}
                      type="button"
                      onClick={() => activateSlotItem(slotItem.kind)}
                    >
                      {slotItem.text}
                    </button>
                  ) : (
                    <span
                      className={`header-slot-row header-slot-${slotItem.tone}`}
                      key={slotItem.kind}
                    >
                      {slotItem.text}
                    </span>
                  ),
                )}
              </div>
            </div>
          )}
        </div>
      </header>

      {!snapshot.town.opened && (
        <aside
          aria-label="Opening checklist"
          className={`opening-card ${openingCardMinimised ? 'minimised' : ''}`}
          style={{ top: panelTop }}
        >
          <div className="opening-card-heading">
            <strong>Opening checklist</strong>
            <button
              type="button"
              aria-expanded={!openingCardMinimised}
              onClick={() => setOpeningCardMinimised((minimised) => !minimised)}
            >
              {openingCardMinimised ? 'Show' : 'Minimise'}
            </button>
          </div>
          {!openingCardMinimised && (
            <>
              <ul>
                {snapshot.openingChecklist.items.map((item) => (
                  <li
                    className={`${item.met ? 'met' : 'unmet'}${item.required ? '' : ' suggested'}`}
                    key={item.id}
                  >
                    {item.required ? (item.met ? '✓' : '×') : item.met ? '✓' : '○'}{' '}
                    {capitaliseFirst(item.text)}
                    {item.required ? '' : ' (suggested)'}
                  </li>
                ))}
              </ul>
              <button
                disabled={!snapshot.openingChecklist.complete}
                type="button"
                onClick={() => controller.openForBusiness()}
              >
                Open for business
              </button>
            </>
          )}
        </aside>
      )}

      {openPanel !== null && (
        <div className="panel-row" style={{ top: panelTop, bottom: panelBottom }}>
          {openPanel === 'today' && (
            <aside className="hud-panel today-panel" aria-label="Today and yesterday">
              <div className="hud-panel-heading">
                <strong>Today so far / Yesterday</strong>
              </div>
              <p>
                <small>Local economy: {capitaliseFirst(snapshot.localEconomy)}</small>
              </p>
              {todayGroups.map((group) => (
                <section key={group.heading}>
                  <p className="figures-heading">{group.heading}</p>
                  {group.heading === 'Money' && (
                    <p className="figures-today-note">
                      <small>{MONEY_TODAY_UNFINISHED_NOTE}</small>
                    </p>
                  )}
                  <ul className="figures-list">
                    {group.rows.map(([label, todayValue, yesterdayValue, tooltip]) => (
                      <li key={label} title={tooltip}>
                        <span>{label === 'Profit' ? <strong>{label}</strong> : label}</span>
                        <span>
                          {label === 'Profit' ? (
                            <strong>
                              <span className={`money-${profitRow.todayTone}`}>{todayValue}</span>
                              {' / '}
                              <span className={`money-${profitRow.yesterdayTone}`}>
                                {yesterdayValue}
                              </span>
                            </strong>
                          ) : (
                            `${todayValue} / ${yesterdayValue}`
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {group.heading === 'Money' && moneyLine !== null && (
                    <p className="figures-recent-line">
                      <small>{moneyLine.text}</small>
                    </p>
                  )}
                </section>
              ))}
            </aside>
          )}

          {openPanel === 'bank' && (
            <aside className="hud-panel bank-panel" aria-label="Bank">
              <div className="hud-panel-heading">
                <strong>Bank</strong>
              </div>
              {warnings.length > 0 && (
                <div className="bank-warnings" role="alert">
                  {warnings.map((warning) => (
                    <p key={warning}>{warning}</p>
                  ))}
                </div>
              )}

              <dl className="bank-facts">
                <div>
                  <dt>Accounts open</dt>
                  <dd>{snapshot.savingsAccountsOpen}</dd>
                </div>
                <div>
                  <dt>Player limit</dt>
                  <dd>{snapshot.savingsAccountLimit ?? 'none'}</dd>
                </div>
                <div>
                  <dt>Filing capacity</dt>
                  <dd>{snapshot.savingsAccountCapacity}</dd>
                </div>
                <div>
                  <dt>Vault cash</dt>
                  <dd>{formatMoney(snapshot.vaultCashPence)}</dd>
                </div>
                <div>
                  <dt>In drawers</dt>
                  <dd>{formatMoney(snapshot.drawerCashPence)}</dd>
                </div>
                <div>
                  <dt>Cash on hand</dt>
                  <dd>{formatMoney(snapshot.cashOnHandPence)}</dd>
                </div>
                <div>
                  <dt>Savings deposits</dt>
                  <dd>{formatMoney(snapshot.savingsDepositsPence)}</dd>
                </div>
                <div>
                  <dt>Current deposits</dt>
                  <dd>{formatMoney(snapshot.currentDepositsPence)}</dd>
                </div>
                <div>
                  <dt>Fee income</dt>
                  <dd>{formatMoney(snapshot.feeIncomePence)}</dd>
                </div>
                <div>
                  <dt>Your money</dt>
                  <dd>{formatMoney(snapshot.yourMoneyPence)}</dd>
                </div>
                <div title="Your money plus what you own: premises, land and equipment.">
                  <dt>Net worth</dt>
                  <dd>{formatMoney(snapshot.netWorthPence)}</dd>
                </div>
                <div>
                  <dt>Lent out</dt>
                  <dd>{formatMoney(snapshot.totalOutstandingLoansPence)}</dd>
                </div>
              </dl>

              {snapshot.regulatorEnabled ? (
                <section className="regulator-section" aria-label="Regulator">
                  <h3>Regulator</h3>
                  <dl className="panel-grid">
                    <div>
                      <dt>Rating</dt>
                      <dd>{regulatorStateLabel(snapshot.regulator)}</dd>
                    </div>
                  </dl>
                  {failingNowLine !== null && <p className="panel-note">{failingNowLine}</p>}
                  {guidanceLine !== null && <p className="panel-note">{guidanceLine}</p>}
                </section>
              ) : (
                <dl className="panel-grid">
                  <div>
                    <dt>{CUSHION_NO_REGULATOR_LABEL}</dt>
                    <dd>{cushionText}</dd>
                  </div>
                </dl>
              )}

              <form className="panel-form" onSubmit={submitAccountLimit}>
                <label>
                  Account limit
                  <input
                    inputMode="numeric"
                    min="0"
                    placeholder="none"
                    step="1"
                    type="number"
                    value={accountLimitInput}
                    onChange={(event) => setAccountLimitInput(event.target.value)}
                  />
                </label>
                <div className="form-buttons">
                  <button type="submit">Set limit</button>
                  <button
                    type="button"
                    onClick={() => clearAccountLimit(controller, setAccountLimitInput)}
                  >
                    No limit
                  </button>
                </div>
                {accountLimitError !== null && <p className="input-error">{accountLimitError}</p>}
              </form>

              <form className="panel-form" onSubmit={submitCashCollection}>
                <label>
                  Cash collection (£)
                  <input
                    inputMode="numeric"
                    min="1"
                    step="1"
                    type="number"
                    value={cashCollectPounds}
                    onChange={(event) => setCashCollectPounds(event.target.value)}
                  />
                </label>
                <div className="form-buttons">
                  <button type="submit">Collect cash</button>
                  <button
                    disabled={snapshot.pendingCashCollectionPence <= 0}
                    type="button"
                    onClick={() => controller.cancelCashCollection()}
                  >
                    Cancel collection
                  </button>
                </div>
                {cashCollectError !== null && <p className="input-error">{cashCollectError}</p>}
              </form>
              <p className="pending-order">
                {snapshot.pendingCashCollectionPence > 0
                  ? `Pending ${formatMoney(snapshot.pendingCashCollectionPence)} — collected 08:00, in transit until midnight`
                  : 'No cash collection pending'}
              </p>
              <p className="fee-disclosure">
                A {formatMoney(toMoney(TRANSIT_FEE_PENCE))} transit fee applies per shipment.{' '}
                {RUSH_DELIVERY_FEE_SENTENCE}
              </p>

              <form className="panel-form" onSubmit={submitCashOrder}>
                <label>
                  Cash order (£)
                  <input
                    inputMode="numeric"
                    min="1"
                    step="1"
                    type="number"
                    value={cashOrderPounds}
                    onChange={(event) => setCashOrderPounds(event.target.value)}
                  />
                </label>
                <div className="form-buttons">
                  <button type="submit">Order cash</button>
                  <button
                    disabled={snapshot.pendingCashOrderPence <= 0}
                    type="button"
                    onClick={() => controller.cancelCashOrder()}
                  >
                    Cancel order
                  </button>
                  <button
                    disabled={snapshot.rushInTransitPence !== null}
                    type="button"
                    onClick={onRushOrder}
                  >
                    Rush delivery
                  </button>
                </div>
                <p className="fee-disclosure">{RUSH_DELIVERY_HINT}</p>
                {rushTransitLine !== null && <p className="pending-order">{rushTransitLine}</p>}
                {cashOrderError !== null && <p className="input-error">{cashOrderError}</p>}
              </form>
              <p className="pending-order">
                {snapshot.pendingCashOrderPence > 0
                  ? `Pending ${formatMoney(snapshot.pendingCashOrderPence)} — arrives 08:00`
                  : 'No cash order pending'}
              </p>
              <p className="fee-disclosure">
                A {formatMoney(toMoney(TRANSIT_FEE_PENCE))} transit fee applies per shipment.
              </p>

              <section>
                <div
                  className="cash-rule-heading-row"
                  onMouseEnter={() => setCashRuleTooltipOpen(true)}
                  onMouseLeave={() => setCashRuleTooltipOpen(false)}
                  onFocus={() => setCashRuleTooltipOpen(true)}
                  onBlur={() => setCashRuleTooltipOpen(false)}
                >
                  <p className="figures-heading cash-rule-heading">
                    Standing cash rule
                    <span aria-hidden="true" className="info-icon">
                      ?
                    </span>
                  </p>
                  <label className="cash-rule-toggle">
                    <input
                      aria-describedby="cash-rule-tooltip"
                      checked={cashPolicyEnabled}
                      type="checkbox"
                      onChange={(event) => setCashPolicyEnabled(event.target.checked)}
                    />
                    On
                  </label>
                  {cashRuleTooltipOpen ? (
                    <InfoTooltip id="cash-rule-tooltip" text={STANDING_CASH_RULE_TOOLTIP} />
                  ) : null}
                </div>
                <div className="cash-rule-current-figures">
                  <span>Cash to keep in the vault after drawers are filled.</span>
                  <span>
                    Vault now {formatMoney(snapshot.vaultCashPence)} · In drawers{' '}
                    {formatMoney(snapshot.drawerCashPence)}
                  </span>
                </div>
                <div className="cash-rule-inputs">
                  <label>
                    Minimum (£)
                    <input
                      inputMode="numeric"
                      min="0"
                      step="1"
                      type="number"
                      value={cashPolicyMinPounds}
                      onChange={(event) => setCashPolicyMinPounds(event.target.value)}
                    />
                  </label>
                  <label>
                    Maximum (£)
                    <input
                      inputMode="numeric"
                      min="0"
                      step="1"
                      type="number"
                      value={cashPolicyMaxPounds}
                      onChange={(event) => setCashPolicyMaxPounds(event.target.value)}
                    />
                  </label>
                </div>
                {cashPolicyStatus.kind === 'error' && (
                  <p className="input-error">{cashPolicyStatus.message}</p>
                )}
                {cashPolicyError !== null && <p className="input-error">{cashPolicyError}</p>}
                <div className="form-buttons">
                  <button disabled={!cashPolicyApplyOn} type="button" onClick={onCashPolicyApply}>
                    Apply rule
                  </button>
                </div>
                {cashPolicyStatus.kind !== 'error' && (
                  <p className="pending-order">
                    {cashPolicyStatus.kind === 'not-applied'
                      ? 'Not applied yet.'
                      : (cashRuleAutoStatusOrNull(
                          storedCashPolicy.auto,
                          storedCashPolicy.enabled,
                          storedCashPolicy.minVaultPence,
                          storedCashPolicy.maxVaultPence,
                          snapshot.busyDayWithdrawalsPence,
                          snapshot.nextAutoCashCheckText,
                        ) ?? cashPolicyStatus.text)}
                  </p>
                )}
                {offerUseAuto(storedCashPolicy.auto) && (
                  <div className="form-buttons">
                    <button type="button" onClick={onUseAutoCashPolicy}>
                      Use auto
                    </button>
                  </div>
                )}
                {snapshot.cashRuleGuardActive && (
                  <p className="fee-disclosure">
                    Kept extra cash in the vault to cover a busy day.
                  </p>
                )}
                <p className="fee-disclosure">
                  Idle vault cash costs about{' '}
                  {formatMoney(toMoney(idleVaultCashDailyCostPence(snapshot.vaultCashPence)))} per
                  day.
                </p>
                {withdrawalsLine !== null && <p className="fee-disclosure">{withdrawalsLine}</p>}
                {shortfallWarning !== null && (
                  <div className="bank-warnings" role="alert">
                    <p>{shortfallWarning}</p>
                  </div>
                )}
                {snapshot.drawerRefillShortfall && (
                  <div className="bank-warnings" role="alert">
                    <p>{DRAWERS_SHORT_WARNING}</p>
                  </div>
                )}
                <p className="pending-order">{cashTomorrow.text}</p>
                {cashTomorrow.ruleLine !== null && (
                  <p className="fee-disclosure">{cashTomorrow.ruleLine}</p>
                )}
                {cashTomorrow.warningText !== null && (
                  <div className="bank-warnings" role="alert">
                    <p>{cashTomorrow.warningText}</p>
                  </div>
                )}
              </section>

              <section>
                <div
                  className="cash-rule-heading-row"
                  onMouseEnter={() => setNoticeTooltipOpen(true)}
                  onMouseLeave={() => setNoticeTooltipOpen(false)}
                  onFocus={() => setNoticeTooltipOpen(true)}
                  onBlur={() => setNoticeTooltipOpen(false)}
                >
                  <p className="figures-heading cash-rule-heading">
                    Notice for large withdrawals
                    <span aria-hidden="true" className="info-icon">
                      ?
                    </span>
                  </p>
                  <label className="cash-rule-toggle">
                    <input
                      aria-describedby="notice-tooltip"
                      checked={noticeEnabled}
                      type="checkbox"
                      onChange={(event) => {
                        setNoticeEnabled(event.target.checked);
                        setNoticeTouched(true);
                      }}
                    />
                    On
                  </label>
                  {noticeTooltipOpen ? (
                    <InfoTooltip id="notice-tooltip" text={NOTICE_TOOLTIP} />
                  ) : null}
                </div>
                <div className="cash-rule-inputs">
                  <label>
                    Threshold (£)
                    <input
                      inputMode="numeric"
                      min="0"
                      step="1"
                      type="number"
                      value={noticePounds}
                      onChange={(event) => {
                        setNoticePounds(event.target.value);
                        setNoticeTouched(true);
                        setNoticeError(null);
                      }}
                    />
                  </label>
                </div>
                <p className="fee-disclosure">
                  Suggested: {formatWholePounds(snapshot.suggestedNoticeThresholdPence)}
                </p>
                {noticeInputError !== null && <p className="input-error">{noticeInputError}</p>}
                {noticeError !== null && <p className="input-error">{noticeError}</p>}
                {noticeAutoLine !== null && <p className="pending-order">{noticeAutoLine}</p>}
                <div className="form-buttons">
                  <button
                    disabled={noticeInputError !== null}
                    type="button"
                    onClick={onNoticeApply}
                  >
                    Apply notice setting
                  </button>
                  {offerUseAuto(snapshot.noticeThreshold.auto) && (
                    <button type="button" onClick={onUseAutoNotice}>
                      Use auto
                    </button>
                  )}
                </div>
              </section>

              <section>
                <p className="figures-heading">What deposits cost</p>
                {depositCost.lines.map((line) => (
                  <p className="fee-disclosure" key={line}>
                    {line}
                  </p>
                ))}
                {depositCost.carryLine !== null &&
                  (depositCost.carryIsWarning ? (
                    <div className="bank-warnings" role="alert">
                      <p>{depositCost.carryLine}</p>
                    </div>
                  ) : (
                    <p className="fee-disclosure">{depositCost.carryLine}</p>
                  ))}
              </section>

              <section>
                <p className="figures-heading">Why deposits are moving (last 7 days)</p>
                <p className="fee-disclosure">{depositMovement.summaryLine}</p>
                <p className="fee-disclosure">{depositMovement.rateLine}</p>
                <p className="fee-disclosure">{depositMovement.serviceLine}</p>
                <p className="fee-disclosure">{depositMovement.trustLine}</p>
                <p className="fee-disclosure">
                  <strong>{depositMovement.pushLine}</strong>
                </p>
              </section>

              <section className="crisis-measures-section">
                <p className="figures-heading crisis-measures-heading">Crisis measures</p>
                <p className="crisis-measures-subtitle">
                  For emergencies only. Using these tells the town something is wrong.
                </p>

                <section>
                  <div
                    className="cash-rule-heading-row"
                    onMouseEnter={() => setDailyLimitTooltipOpen(true)}
                    onMouseLeave={() => setDailyLimitTooltipOpen(false)}
                    onFocus={() => setDailyLimitTooltipOpen(true)}
                    onBlur={() => setDailyLimitTooltipOpen(false)}
                  >
                    <p className="figures-heading cash-rule-heading">
                      Daily limit
                      <span aria-hidden="true" className="info-icon">
                        ?
                      </span>
                    </p>
                    {dailyLimitTooltipOpen ? (
                      <InfoTooltip id="daily-limit-tooltip" text={DAILY_LIMIT_TOOLTIP} />
                    ) : null}
                    <label className="cash-rule-toggle">
                      <input
                        type="checkbox"
                        checked={snapshot.dailyCashLimit.enabled}
                        onChange={onDailyLimitToggle}
                      />
                      On
                    </label>
                  </div>
                  {snapshot.dailyCashLimit.enabled ? (
                    <p className="pending-order">
                      {dailyLimitStatusLine(snapshot.dailyCashLimit.limitPence)}
                    </p>
                  ) : null}
                  <div className="cash-rule-inputs">
                    <label>
                      Amount (£)
                      <input
                        inputMode="numeric"
                        min="0"
                        step="100"
                        type="number"
                        value={dailyLimitPounds}
                        onChange={(event) => {
                          setDailyLimitPounds(event.target.value);
                          setDailyLimitTouched(true);
                          setDailyLimitError(null);
                        }}
                      />
                    </label>
                  </div>
                  {!snapshot.dailyCashLimit.enabled ? (
                    <p className="fee-disclosure">
                      Suggested: {formatWholePounds(SUGGESTED_DAILY_LIMIT_PENCE)}
                    </p>
                  ) : null}
                  {dailyLimitParsedError !== null && (
                    <p className="input-error">{dailyLimitParsedError}</p>
                  )}
                  {dailyLimitError !== null && <p className="input-error">{dailyLimitError}</p>}
                  {dailyLimitConfirmOpen && !snapshot.dailyCashLimit.enabled ? (
                    <div className="bank-warnings" role="alert">
                      <p>{dailyLimitConfirmationLine(snapshot.localEconomy)}</p>
                      <div className="form-buttons">
                        <button type="button" onClick={() => sendDailyLimit(true)}>
                          Confirm
                        </button>
                        <button type="button" onClick={() => setDailyLimitConfirmOpen(false)}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : null}
                  {snapshot.dailyCashLimit.enabled ? (
                    <div className="form-buttons">
                      <button
                        disabled={dailyLimitInputError(dailyLimitPounds) !== null}
                        type="button"
                        onClick={() => sendDailyLimit(true)}
                      >
                        Apply new amount
                      </button>
                    </div>
                  ) : null}
                </section>

                <section>
                  <div
                    className="cash-rule-heading-row"
                    onMouseEnter={() => setEmergencyTooltipOpen(true)}
                    onMouseLeave={() => setEmergencyTooltipOpen(false)}
                    onFocus={() => setEmergencyTooltipOpen(true)}
                    onBlur={() => setEmergencyTooltipOpen(false)}
                  >
                    <p className="figures-heading cash-rule-heading">
                      Emergency borrowing
                      <span aria-hidden="true" className="info-icon">
                        ?
                      </span>
                    </p>
                    {emergencyTooltipOpen ? (
                      <InfoTooltip id="emergency-tooltip" text={EMERGENCY_BORROWING_TOOLTIP} />
                    ) : null}
                  </div>
                  <p className="pending-order">
                    Available {formatMoney(toMoney(snapshot.emergencyBorrowingLimitPence))} — owed{' '}
                    {formatMoney(toMoney(snapshot.emergencyBorrowingOwedPence))}
                  </p>
                  {lenderPanelLines(snapshot.lender, snapshot.emergencyBorrowingOwedPence).map(
                    (line) => (
                      <p className="fee-disclosure" key={line}>
                        {line}
                      </p>
                    ),
                  )}
                  {snapshot.emergencyBorrowingOwedPence > 0 && (
                    <p className="fee-disclosure">
                      Costing about{' '}
                      {formatMoney(
                        toMoney(
                          emergencyBorrowingDailyCostPence(snapshot.emergencyBorrowingOwedPence),
                        ),
                      )}{' '}
                      per day.
                    </p>
                  )}
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      sendEmergency('borrow');
                    }}
                  >
                    <div className="cash-rule-inputs">
                      <label>
                        Amount (£)
                        <input
                          inputMode="numeric"
                          min="0"
                          step="1"
                          type="number"
                          value={emergencyPounds}
                          onChange={(event) => {
                            setEmergencyPounds(event.target.value);
                            setEmergencyError(null);
                          }}
                        />
                      </label>
                    </div>
                    {emergencyError !== null && <p className="input-error">{emergencyError}</p>}
                    <div className="form-buttons">
                      <button disabled={emergencyBorrowError !== null} type="submit">
                        Borrow
                      </button>
                      <button
                        disabled={emergencyRepayError !== null}
                        type="button"
                        onClick={() => sendEmergency('repay')}
                      >
                        Repay
                      </button>
                    </div>
                  </form>
                  {emergencyWarning !== null && <p className="input-error">{emergencyWarning}</p>}
                  {emergencyFreezeLine !== null && (
                    <div className="bank-warnings" role="alert">
                      <p>{emergencyFreezeLine}</p>
                    </div>
                  )}
                </section>
              </section>
            </aside>
          )}

          {openPanel === 'services' && (
            <aside className="hud-panel services-panel" aria-label="Services">
              <div className="hud-panel-heading">
                <strong>Services</strong>
              </div>
              <ul className="service-list">
                {serviceRows.map(([service, label]) => (
                  <li key={service}>
                    <span>{label}</span>
                    <button
                      aria-pressed={snapshot.services[service]}
                      className={snapshot.services[service] ? 'active' : ''}
                      type="button"
                      onClick={() => controller.setService(service, !snapshot.services[service])}
                    >
                      {snapshot.services[service] ? 'On' : 'Off'}
                    </button>
                  </li>
                ))}
              </ul>

              <section>
                <p className="figures-heading">Savings</p>
                <div className="rate-controls" aria-label="Savings rate controls">
                  <button
                    aria-label="Decrease savings rate"
                    disabled={lowerRate < 0}
                    type="button"
                    onClick={() => controller.setSavingsRate(lowerRate)}
                  >
                    −
                  </button>
                  <span>{formatRateBps(snapshot.savingsRateBps)}</span>
                  <button
                    aria-label="Increase savings rate"
                    disabled={higherRate > MAX_SAVINGS_RATE_BPS}
                    type="button"
                    onClick={() => controller.setSavingsRate(higherRate)}
                  >
                    +
                  </button>
                  <small>Castlegate {formatRateBps(snapshot.rivalSavingsRateBps)}</small>
                </div>
                {depositCost.carryLine !== null && (
                  <p className="fee-disclosure">{depositCost.carryLine}</p>
                )}
              </section>

              <section>
                <p className="figures-heading">Current accounts</p>
                <div className="rate-controls" aria-label="Current account fee controls">
                  <button
                    aria-label="Decrease current account fee"
                    disabled={lowerFee < 0}
                    type="button"
                    onClick={() => controller.setCurrentAccountFee(lowerFee)}
                  >
                    −
                  </button>
                  <span>{formatMoney(snapshot.currentAccountFeePence)}</span>
                  <button
                    aria-label="Increase current account fee"
                    disabled={higherFee > MAX_CURRENT_ACCOUNT_FEE_PENCE}
                    type="button"
                    onClick={() => controller.setCurrentAccountFee(higherFee)}
                  >
                    +
                  </button>
                  <small>
                    Castlegate {formatMoney(toMoney(snapshot.rivalCurrentAccountFeePence))}
                  </small>
                </div>
                <small>Weekly fee in 25p steps.</small>
              </section>

              <section>
                <p className="figures-heading">Personal loans</p>
                <p>
                  <small>The loan rate is set in Lending.</small>
                </p>
              </section>
            </aside>
          )}

          {openPanel === 'town' && (
            <aside className="hud-panel town-panel" aria-label="Town">
              <div className="hud-panel-heading">
                <strong>{snapshot.town.name}</strong>
              </div>
              {snapshot.town.trust < 30 && (
                <div className="bank-warnings" role="alert">
                  <p>Trust is dangerously low: people are much more likely to leave.</p>
                </div>
              )}
              {!snapshot.town.opened && (
                <div className="bank-warnings" role="alert">
                  <p>Not open yet</p>
                </div>
              )}
              {snapshot.town.opened && !snapshot.town.trading && (
                <div className="bank-warnings" role="alert">
                  <p>Not trading. Missing: {snapshot.town.missing.join(', ')}.</p>
                </div>
              )}
              <p className="town-register-line">
                {snapshot.town.name}: {snapshot.town.population.toLocaleString()} people.{' '}
                {snapshot.town.bankingWithYou.toLocaleString()} bank with you,{' '}
                {snapshot.town.castlegateCustomers.toLocaleString()} with Castlegate.
              </p>
              <dl className="bank-facts">
                <div>
                  <dt>Population</dt>
                  <dd>{snapshot.town.population}</dd>
                </div>
                <div>
                  <dt>Plot</dt>
                  <dd>{snapshot.town.plotName}</dd>
                </div>
                <div>
                  <dt>Joiner effect</dt>
                  <dd>{snapshot.town.plotJoinerEffect}</dd>
                </div>
                <div>
                  <dt>Savings customers</dt>
                  <dd>{snapshot.town.products.savings.customers}</dd>
                </div>
                <div>
                  <dt>Current customers</dt>
                  <dd>{snapshot.town.products.current.customers}</dd>
                </div>
                <div>
                  <dt>Castlegate customers</dt>
                  <dd>{snapshot.town.castlegateCustomers}</dd>
                </div>
                <div>
                  <dt>Your prices</dt>
                  <dd>
                    {formatRateBps(snapshot.savingsRateBps)} /{' '}
                    {formatMoney(snapshot.currentAccountFeePence)} weekly
                  </dd>
                </div>
                <div>
                  <dt>Castlegate prices</dt>
                  <dd>
                    {formatRateBps(snapshot.rivalSavingsRateBps)} /{' '}
                    {formatMoney(toMoney(snapshot.rivalCurrentAccountFeePence))} weekly
                  </dd>
                </div>
                <div>
                  <dt>Castlegate loan rates</dt>
                  <dd>
                    {formatRateBps(snapshot.rivalLoanRatesBps.low)} low /{' '}
                    {formatRateBps(snapshot.rivalLoanRatesBps.medium)} medium
                  </dd>
                </div>
                {snapshot.rivalOffer !== null && (
                  <div>
                    <dt>Castlegate offer</dt>
                    <dd>
                      {formatRateBps(snapshot.rivalOffer.rateBps)} for new savers until{' '}
                      {formatCalendarDate(snapshot.rivalOffer.endDay)}
                    </dd>
                  </div>
                )}
                <div>
                  <dt>Trust</dt>
                  <dd>{snapshot.town.trust} / 100</dd>
                </div>
                <div>
                  <dt>Savings appeal</dt>
                  <dd>{factorText(snapshot.town.products.savings.appeal)}</dd>
                </div>
                <div>
                  <dt>Current appeal</dt>
                  <dd>{factorText(snapshot.town.products.current.appeal)}</dd>
                </div>
                <div>
                  <dt>Savings price part</dt>
                  <dd>{factorText(snapshot.town.products.savings.price)}</dd>
                </div>
                <div>
                  <dt>Current price part</dt>
                  <dd>{factorText(snapshot.town.products.current.price)}</dd>
                </div>
                <div>
                  <dt>Service part</dt>
                  <dd>{factorText(snapshot.town.service)}</dd>
                </div>
                <div>
                  <dt>Trust part</dt>
                  <dd>{factorText(snapshot.town.trustFactor)}</dd>
                </div>
                <div>
                  <dt>Unhappy share</dt>
                  <dd>{percentText(snapshot.town.unhappyShare)}</dd>
                </div>
                <div>
                  <dt>Average wait</dt>
                  <dd>{snapshot.town.averageWaitMinutes.toFixed(1)} min</dd>
                </div>
                <div>
                  <dt>Savings last night</dt>
                  <dd>
                    +{snapshot.town.products.savings.lastNightJoiners} / −
                    {snapshot.town.products.savings.lastNightLeavers}
                  </dd>
                </div>
                <div>
                  <dt>Current last night</dt>
                  <dd>
                    +{snapshot.town.products.current.lastNightJoiners} / −
                    {snapshot.town.products.current.lastNightLeavers}
                  </dd>
                </div>
                <div>
                  <dt>Waiting to close</dt>
                  <dd>
                    {snapshot.town.products.savings.leavingAccounts} savings /{' '}
                    {snapshot.town.products.current.leavingAccounts} current
                  </dd>
                </div>
                <div>
                  <dt>Personalities</dt>
                  <dd>
                    {snapshot.town.personalities.ordinary} ordinary /{' '}
                    {snapshot.town.personalities.loyal} loyal /{' '}
                    {snapshot.town.personalities.bargain} bargain /{' '}
                    {snapshot.town.personalities.impatient} impatient /{' '}
                    {snapshot.town.personalities.worrier} worrier
                  </dd>
                </div>
                <div>
                  <dt>Mood</dt>
                  <dd>
                    {snapshot.town.moodBands.content} content / {snapshot.town.moodBands.unhappy}{' '}
                    unhappy / {snapshot.town.moodBands['fed up']} fed up
                  </dd>
                </div>
                <div>
                  <dt>Livelihoods</dt>
                  <dd>
                    {snapshot.livelihoodMix
                      .map(
                        (entry) =>
                          `${LIVELIHOOD_DISPLAY_NAMES[entry.group]} ${Math.round(entry.share)}%`,
                      )
                      .join(' / ')}
                  </dd>
                </div>
              </dl>
              <div className="town-livelihoods" aria-label="Livelihoods">
                {snapshot.livelihoodMix.map((entry) => (
                  <p key={entry.group}>
                    <small>
                      <strong>{LIVELIHOOD_DISPLAY_NAMES[entry.group]}</strong> —{' '}
                      {LIVELIHOOD_WHO[entry.group]}
                    </small>
                  </p>
                ))}
                {snapshot.livelihoodTownStatusText !== null && (
                  <p className="livelihood-status" role="status">
                    <small>{snapshot.livelihoodTownStatusText}</small>
                  </p>
                )}
              </div>
              <p>
                <small>Appeal 1.00 is level with Castlegate.</small>
              </p>
              <div className="town-log" aria-label="Town log">
                <strong>Town log</strong>
                {snapshot.townSeasonSummaryText !== null && (
                  <p className="town-log-season" role="status">
                    <small>{snapshot.townSeasonSummaryText}</small>
                  </p>
                )}
                {snapshot.townLog.length === 0 ? (
                  <p>
                    <small>Nothing yet. The town is still making up its mind.</small>
                  </p>
                ) : (
                  <ul>
                    {snapshot.townLog.map((entry, index) => (
                      <li key={`${entry.day}-${index}`}>
                        <small>{entry.text}</small>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </aside>
          )}

          {openPanel === 'lending' && (
            <aside className="hud-panel lending-panel" aria-label="Lending">
              <div className="hud-panel-heading">
                <strong>Lending</strong>
              </div>
              {!snapshot.services['personal-loans'] && (
                <div className="bank-warnings" role="alert">
                  <p>Personal loans are switched off. Turn them on in Services.</p>
                </div>
              )}
              {lendingWarningList.length > 0 && (
                <div className="bank-warnings" role="alert">
                  {lendingWarningList.map((warning) => (
                    <p key={warning}>{warning}</p>
                  ))}
                </div>
              )}

              <dl className="bank-facts">
                <div>
                  <dt>Advertised rate</dt>
                  <dd>{formatRateBps(snapshot.loanRatesBps.low)} from</dd>
                </div>
                <div>
                  <dt>Rival rate</dt>
                  <dd>{formatRateBps(snapshot.rivalLoanRatesBps.low)} from</dd>
                </div>
                <div>
                  <dt>Local economy</dt>
                  <dd>{capitaliseFirst(snapshot.localEconomy)}</dd>
                </div>
                <div>
                  <dt>Minimum reserve</dt>
                  <dd>{formatMoney(snapshot.loanMinimumReservePence)}</dd>
                </div>
                <div>
                  <dt>Free to lend</dt>
                  <dd>{formatMoney(toMoney(freeToLend))}</dd>
                </div>
                <div>
                  <dt>Lent out</dt>
                  <dd>{formatMoney(snapshot.totalOutstandingLoansPence)}</dd>
                </div>
                <div>
                  <dt>Active loans</dt>
                  <dd>{snapshot.activeLoans.length}</dd>
                </div>
                <div>
                  <dt>By risk</dt>
                  <dd>
                    {riskCounts.low} low, {riskCounts.medium} medium, {riskCounts.high} high
                  </dd>
                </div>
                <div>
                  <dt>Interest received</dt>
                  <dd>{formatMoney(snapshot.loanInterestReceivedPence)}</dd>
                </div>
                <div>
                  <dt>Write-offs</dt>
                  <dd>{formatMoney(snapshot.loanWriteOffsPence)}</dd>
                </div>
                <div>
                  <dt>In recovery</dt>
                  <dd>
                    {snapshot.inRecoveryCount} loans,{' '}
                    {formatMoney(snapshot.inRecoveryOutstandingAtDefaultPence)} outstanding at
                    default
                  </dd>
                </div>
                <div>
                  <dt>Recovered to date</dt>
                  <dd>{formatMoney(snapshot.recoveredToDatePence)}</dd>
                </div>
              </dl>

              <div className="loan-book-groups" aria-label="Loan book by livelihood">
                <strong>Loan book by livelihood</strong>
                <div className="panel-table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Group</th>
                        <th>Loans</th>
                        <th>Out</th>
                        <th>Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {snapshot.loanBookByGroup.map((row) => (
                        <tr
                          key={row.group}
                          className={row.mark !== null ? `marked-${row.mark}` : undefined}
                        >
                          <td>
                            {row.displayName}
                            {row.mark === 'shock' && (
                              <span className="livelihood-mark"> — hit</span>
                            )}
                            {row.mark === 'rumour' && (
                              <span className="livelihood-mark"> — talk</span>
                            )}
                          </td>
                          <td>{row.count}</td>
                          <td>{formatMoney(toMoney(row.outstandingPence))}</td>
                          <td>{Math.round(row.share * 100)}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div
                className="cash-rule-heading-row"
                onMouseEnter={() => setBandRatesTooltipOpen(true)}
                onMouseLeave={() => setBandRatesTooltipOpen(false)}
                onFocus={() => setBandRatesTooltipOpen(true)}
                onBlur={() => setBandRatesTooltipOpen(false)}
              >
                <p className="figures-heading cash-rule-heading">
                  Band rates
                  <span aria-hidden="true" className="info-icon">
                    ?
                  </span>
                </p>
                {bandRatesTooltipOpen ? (
                  <InfoTooltip id="loan-band-rates-tooltip" text={LOAN_BAND_RATES_TOOLTIP} />
                ) : null}
              </div>
              {(['low', 'medium', 'high'] as const).map((band) => {
                const rate = snapshot.loanRatesBps[band];
                const lowerRate = rate - LOAN_RATE_STEP_BPS;
                const higherRate = rate + LOAN_RATE_STEP_BPS;
                return (
                  <div
                    className="rate-controls"
                    aria-label={`${band} loan rate controls`}
                    key={band}
                  >
                    <button
                      aria-label={`Decrease ${band} loan rate`}
                      disabled={lowerRate < MIN_LOAN_RATE_BPS}
                      type="button"
                      onClick={() => controller.setLoanBandRate(band, lowerRate)}
                    >
                      -
                    </button>
                    <span>
                      {band} {formatRateBps(rate)}
                    </span>
                    <button
                      aria-label={`Increase ${band} loan rate`}
                      disabled={higherRate > MAX_LOAN_RATE_BPS}
                      type="button"
                      onClick={() => controller.setLoanBandRate(band, higherRate)}
                    >
                      +
                    </button>
                  </div>
                );
              })}
              <small className="panel-hint">
                The low rate is what the town sees advertised:{' '}
                {inMarketBorrowersText(
                  snapshot.inMarketBorrowers,
                  snapshot.wouldEverBorrowResidents,
                )}
                . Rates must stay low &lt;= medium &lt;= high in 0.25% steps.
              </small>
              <small className="panel-hint">
                {castlegateLendingText(
                  snapshot.castlegateLending.count,
                  snapshot.castlegateLending.outstandingPence,
                )}
                .
              </small>
              <small className="panel-hint">
                {rivalLendingToYouText(
                  snapshot.rivalLendingToYou.count,
                  snapshot.rivalLendingToYou.outstandingPence,
                )}
                .
              </small>

              {(['low', 'medium', 'high'] as const).map((band) => (
                <form
                  className="panel-form band-cap-form"
                  aria-label={`${band} loan cap`}
                  key={`cap-${band}`}
                  onSubmit={submitBandCap(band)}
                >
                  <label>
                    {band} cap (£, now {formatMoney(snapshot.loanBandCapsPence[band])})
                    <input
                      inputMode="numeric"
                      min="0"
                      step="1"
                      type="number"
                      value={bandCapInputs[band]}
                      onChange={(event) =>
                        setBandCapInputs((previous) => ({
                          ...previous,
                          [band]: event.target.value,
                        }))
                      }
                    />
                  </label>
                  <div className="form-buttons">
                    <button type="submit">Set</button>
                  </div>
                  {bandCapErrors[band] !== null && (
                    <p className="input-error">{bandCapErrors[band]}</p>
                  )}
                </form>
              ))}
              <small>
                Caps limit the most the bank will lend in one loan per risk band, in £100 steps.
              </small>

              <div className="panel-table-scroll">
                <table className="panel-table" aria-label="Lending by assessed risk">
                  <thead>
                    <tr>
                      <th aria-label="measure" />
                      <th>low</th>
                      <th>med</th>
                      <th>high</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(
                      [
                        ['Made', (stats) => String(stats.loansMade)],
                        ['Repaid', (stats) => String(stats.repaid)],
                        ['Defaulted', (stats) => String(stats.defaulted)],
                        ['Declined terms', (stats) => String(stats.declinedTerms)],
                        ['Interest', (stats) => formatMoney(stats.interestReceived)],
                        ['Written off', (stats) => formatMoney(stats.amountWrittenOff)],
                        ['Recovered', (stats) => formatMoney(stats.recovered)],
                      ] as ReadonlyArray<
                        readonly [string, (stats: (typeof snapshot.loanBandStats)['low']) => string]
                      >
                    ).map(([label, cell]) => (
                      <tr key={label}>
                        <th>{label}</th>
                        {(['low', 'medium', 'high'] as const).map((band) => (
                          <td key={band}>{cell(snapshot.loanBandStats[band])}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="strictness-controls" aria-label="Lending strictness">
                {(['strict', 'normal', 'loose'] as const).map((strictness) => (
                  <div key={strictness}>
                    <button
                      aria-pressed={snapshot.loanStrictness === strictness}
                      className={snapshot.loanStrictness === strictness ? 'active' : ''}
                      type="button"
                      onClick={() => controller.setLoanStrictness(strictness)}
                    >
                      {strictness[0]?.toUpperCase()}
                      {strictness.slice(1)}
                    </button>
                    <small>{strictnessAcceptsLine(strictness)}</small>
                  </div>
                ))}
              </div>

              <form className="panel-form" onSubmit={submitMinimumReserve}>
                <label>
                  Minimum reserve (£)
                  <input
                    inputMode="numeric"
                    min="0"
                    step="1"
                    type="number"
                    value={minimumReserveInput}
                    onChange={(event) => setMinimumReserveInput(event.target.value)}
                  />
                </label>
                <div className="form-buttons">
                  <button type="submit">Set</button>
                </div>
                {minimumReserveError !== null && (
                  <p className="input-error">{minimumReserveError}</p>
                )}
              </form>

              <div className="application-history" aria-label="Recent loan applications">
                <strong>Recent applications</strong>
                {recentApplications.length === 0 ? (
                  <p>No applications yet.</p>
                ) : (
                  <ul>
                    {recentApplications.map((application) => (
                      <li key={application.id}>
                        {formatCalendarDate(application.day)}: asked{' '}
                        {formatMoney(application.requestedAmount)}, offered{' '}
                        {formatMoney(application.amount)} over {application.termDays} days, assessed{' '}
                        {application.assessment} risk, {formatRateBps(application.rateBps)} —{' '}
                        {applicationResultLabel(
                          application.result,
                          application.reason,
                          application.memoryDeclineDay,
                        )}
                        {application.memoryText !== null ? ` — ${application.memoryText}` : ''}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </aside>
          )}

          {openPanel === 'staff' && (
            <aside className="hud-panel staff-panel" aria-label="Staff">
              <div className="hud-panel-heading">
                <strong>Staff</strong>
              </div>
              <p className="staff-wage-bill">
                Wages: {formatMoney(snapshot.staffWageBillPence)} a day
              </p>
              <StaffMenu
                catalog={peopleArtCatalog}
                fireStaff={(staffId) => controller.fireStaff(staffId)}
                hireCandidate={(role, candidateId) => controller.hireCandidate(role, candidateId)}
                passCandidate={(candidateId) => controller.passCandidate(candidateId)}
                staff={snapshot.staff}
                staffPool={snapshot.staffPool}
              />
            </aside>
          )}
        </div>
      )}

      {snapshot.regulatorEnabled && snapshot.regulatorNoticeOpen && (
        <div className="regulator-card" role="alert">
          <h2>{noticeCard.title}</h2>
          {noticeCard.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          <button type="button" onClick={() => controller.dismissRegulatorNotice()}>
            {noticeCard.buttonText}
          </button>
        </div>
      )}

      {snapshot.regulatorEnabled && snapshot.regulatorLiftedOpen && (
        <div className="regulator-card" role="alert">
          <h2>{liftedCard.title}</h2>
          {liftedCard.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          <button type="button" onClick={() => controller.dismissRegulatorLifted()}>
            {liftedCard.buttonText}
          </button>
        </div>
      )}

      {snapshot.loanWriteOffOpen && loanWriteOffCard !== null && (
        <div className="regulator-card" role="alert">
          <h2>{loanWriteOffCard.title}</h2>
          {loanWriteOffCard.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          <button type="button" onClick={() => controller.dismissLoanWriteOff()}>
            {loanWriteOffCard.buttonText}
          </button>
        </div>
      )}

      {snapshot.regulatorEnabled && snapshot.regulatorEndOpen && (
        <div className="regulator-card end" role="alert">
          <h2>The regulator has closed this bank</h2>
          <p>
            {regulatorEndLine(
              snapshot.day,
              snapshot.regulator.ownMoneyPence,
              snapshot.regulator.amountLentPence,
            )}
          </p>
          {mergedLoanWriteOff !== null && <p>{loanWriteOffLine(mergedLoanWriteOff)}</p>}
          <div className="form-buttons">
            <button type="button" onClick={onChooseSave}>
              Choose a save
            </button>
            <button type="button" onClick={onMainMenu}>
              Back to the map
            </button>
          </div>
        </div>
      )}

      {snapshot.insolvencyWarningOpen && snapshot.insolvency.state === 'warned' && (
        <div className="regulator-card" role="alert">
          <h2>{insolvencyWarningCard.title}</h2>
          {insolvencyWarningCard.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          <button type="button" onClick={() => controller.dismissInsolvencyWarning()}>
            {insolvencyWarningCard.buttonText}
          </button>
        </div>
      )}

      {snapshot.insolvencyLiftedOpen && (
        <div className="regulator-card" role="alert">
          <h2>{insolvencyLiftedCard.title}</h2>
          <button type="button" onClick={() => controller.dismissInsolvencyLifted()}>
            {insolvencyLiftedCard.buttonText}
          </button>
        </div>
      )}

      {lenderCallCard !== null && snapshot.lender.call !== null && (
        <div className="regulator-card" role="alert">
          <h2>{lenderCallCard.title}</h2>
          {lenderCallCard.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          <button type="button" onClick={() => controller.dismissLenderCall()}>
            {lenderCallCard.buttonText}
          </button>
        </div>
      )}

      {snapshot.bankRunOpen && snapshot.bankRunActive && (
        <div className="regulator-card" role="alert">
          <h2>{bankRunCard.title}</h2>
          {bankRunCard.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          <button type="button" onClick={() => controller.dismissBankRun()}>
            {bankRunCard.buttonText}
          </button>
        </div>
      )}

      {snapshot.filingFullOpen && (
        <div className="regulator-card filing-card" role="alert">
          <h2>{filingCard.title}</h2>
          {filingCard.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          <button type="button" onClick={() => controller.dismissFilingFull()}>
            {filingCard.buttonText}
          </button>
        </div>
      )}

      {snapshot.livelihoodRumourOpen && livelihoodRumourCard !== null && (
        <div className="regulator-card livelihood-card" role="alert">
          <h2>{livelihoodRumourCard.title}</h2>
          {livelihoodRumourCard.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          <button type="button" onClick={() => controller.dismissLivelihoodRumour()}>
            {livelihoodRumourCard.buttonText}
          </button>
        </div>
      )}

      {snapshot.livelihoodShockOpen && livelihoodShockCard !== null && (
        <div className="regulator-card livelihood-card" role="alert">
          <h2>{livelihoodShockCard.title}</h2>
          {livelihoodShockCard.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          <button type="button" onClick={() => controller.dismissLivelihoodShock()}>
            {livelihoodShockCard.buttonText}
          </button>
        </div>
      )}

      {lenderTakenCard !== null && (
        <div className="regulator-card" role="alert">
          <h2>{lenderTakenCard.title}</h2>
          {lenderTakenCard.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          <button type="button" onClick={() => controller.dismissLenderTaken()}>
            {lenderTakenCard.buttonText}
          </button>
        </div>
      )}

      {snapshot.insolvencyEndOpen && (
        <div className="regulator-card end" role="alert">
          <h2>{insolvencyEndCard.title}</h2>
          {insolvencyEndCard.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          <div className="form-buttons">
            <button type="button" onClick={onChooseSave}>
              Choose a save
            </button>
            <button type="button" onClick={onMainMenu}>
              Back to the map
            </button>
          </div>
        </div>
      )}

      {leaveConfirmOpen && (
        <div className="leave-confirm" role="alert">
          <strong>Couldn't save. Leave anyway? Unsaved progress will be lost.</strong>
          <div className="form-buttons">
            <button type="button" onClick={onMainMenu}>
              Leave
            </button>
            <button type="button" onClick={() => setLeaveConfirmOpen(false)}>
              Stay
            </button>
          </div>
        </div>
      )}

      <footer ref={footerRef} className="tool-bar menu-bar" aria-label="Construction tools">
        {openCategory !== null &&
          (() => {
            const category = BUILD_MENU.find((candidate) => candidate.id === openCategory);
            if (category === undefined) return null;
            const shownEntry = detailEntry(category, detailTool);
            const detail = detailModelForEntry(shownEntry);
            return (
              <div className="menu-flyout" aria-label={`${category.label} menu`}>
                <div className="menu-flyout-head">
                  <strong>{category.label}</strong>
                  <button
                    aria-label={`Close ${category.label} menu`}
                    className="menu-close"
                    onClick={() => controller.setOpenBuildCategory(null)}
                    type="button"
                  >
                    ×
                  </button>
                </div>
                <div className="menu-flyout-body">
                  <div className="menu-flyout-sections">
                    {category.sections.map((section) => (
                      <div className="menu-section" key={section.label}>
                        {category.sections.length > 1 && (
                          <span className="menu-section-label">{section.label}</span>
                        )}
                        <div className="menu-entries">
                          {section.entries.map((menuEntry) => (
                            <button
                              aria-pressed={snapshot.tool === menuEntry.tool}
                              className={`menu-entry${snapshot.tool === menuEntry.tool ? ' active' : ''}`}
                              key={menuEntry.tool}
                              onClick={() => {
                                controller.setTool(
                                  toggleToolSelection(snapshot.tool, menuEntry.tool),
                                );
                                setDetailTool(menuEntry.tool);
                              }}
                              onFocus={() => setDetailTool(menuEntry.tool)}
                              onMouseEnter={() => setDetailTool(menuEntry.tool)}
                              type="button"
                            >
                              <MenuIcon id={menuEntry.icon} />
                              <span>{menuEntry.label}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                  <aside className="menu-detail" aria-label="Entry details">
                    <strong>{detail.title}</strong>
                    <p>{detail.description}</p>
                    {detail.costText !== null && (
                      <p className="menu-detail-cost">{detail.costText}</p>
                    )}
                    {detail.requirements !== null && (
                      <ul>
                        {detail.requirements.map((requirement) => (
                          <li key={requirement}>{requirement}</li>
                        ))}
                      </ul>
                    )}
                  </aside>
                </div>
              </div>
            );
          })()}
        <div className="menu-rail">
          <div className="menu-categories">
            {BUILD_MENU.map((category) => {
              const activeCategory = categoryForTool(snapshot.tool);
              const isActive = activeCategory?.id === category.id;
              const isOpen = openCategory === category.id;
              return (
                <button
                  aria-expanded={isOpen}
                  aria-pressed={isActive}
                  className={`menu-category${isActive ? ' active' : ''}${isOpen ? ' open' : ''}`}
                  key={category.id}
                  onClick={() => {
                    controller.setOpenBuildCategory(nextOpenCategory(openCategory, category.id));
                    setDetailTool(null);
                  }}
                  type="button"
                >
                  <MenuIcon id={category.icon} />
                  <span>{category.label}</span>
                </button>
              );
            })}
          </div>
          <span className="active-tool-summary">
            {activeToolSummary(snapshot.tool, snapshot.itemFacing)}
          </span>
          <div className="menu-utilities">
            <button
              aria-pressed={snapshot.highlightEnclosed}
              className={snapshot.highlightEnclosed ? 'active' : ''}
              onClick={() => controller.toggleEnclosureHighlight()}
              type="button"
            >
              Indoor
            </button>
            <button disabled={mainMenuBusy} type="button" onClick={requestMainMenu}>
              Main menu
            </button>
            <button
              disabled={saveBusy || mainMenuBusy || snapshot.bankEnded}
              type="button"
              onClick={openSaveForm}
            >
              Save game
            </button>
            <button onClick={() => downloadReplay(controller)} type="button">
              Export replay
            </button>
            {saveFormOpen && (
              <form className="save-game-form" onSubmit={submitSaveForm}>
                <label>
                  Save name
                  <input
                    autoFocus
                    maxLength={60}
                    type="text"
                    value={saveName}
                    onChange={(event) => setSaveName(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') {
                        event.preventDefault();
                        setSaveFormOpen(false);
                      }
                    }}
                  />
                </label>
                <button disabled={saveBusy} type="submit">
                  Save
                </button>
                <button type="button" onClick={() => setSaveFormOpen(false)}>
                  Cancel
                </button>
              </form>
            )}
          </div>
        </div>
      </footer>
    </>
  );
}
