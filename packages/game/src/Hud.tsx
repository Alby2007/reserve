import {
  CURRENT_ACCOUNT_FEE_STEP_PENCE,
  formatMoney,
  GAME_SPEEDS,
  LOAN_OFFICER_DAILY_WAGE_PENCE,
  LOAN_RATE_STEP_BPS,
  MAX_CURRENT_ACCOUNT_FEE_PENCE,
  MAX_LOAN_RATE_BPS,
  MAX_SAVINGS_RATE_BPS,
  MIN_LOAN_RATE_BPS,
  RIVAL_CURRENT_ACCOUNT_FEE_PENCE,
  RIVAL_LOAN_RATE_BPS,
  SAVINGS_RATE_STEP_BPS,
  TELLER_DAILY_WAGE_PENCE,
  toMoney,
} from '@reserve/sim';
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';

import {
  bankingWarnings,
  clearAccountLimit,
  formatRateBps,
  nonNegativeIntegerInput,
  wholePoundsToPence,
} from './bankingPanel';
import type { GameController } from './gameController';
import {
  applicantMultiplierText,
  applicationResultLabel,
  countLoansByRisk,
  freeToLendPence,
  lendingWarnings,
  strictnessAcceptsLine,
} from './lendingPanel';
import { measuredPanelBottom, measuredPanelTop, panelAfterToggle } from './panelLayout';
import { formatStaffRole, formatStaffStatus } from './staffText';
import { TOOL_GROUPS } from './toolGroups';
import { ART_CHANGED_EVENT, isArtLoaded, readArtEnabled, writeArtEnabled } from './artState';

interface HudProps {
  controller: GameController;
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

export function Hud({ controller }: HudProps) {
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const [artVisible, setArtVisible] = useState(isArtLoaded());
  const [artOn, setArtOn] = useState(readArtEnabled());
  useEffect(() => {
    const refresh = (): void => {
      setArtVisible(isArtLoaded());
      setArtOn(readArtEnabled());
    };
    window.addEventListener(ART_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(ART_CHANGED_EVENT, refresh);
  }, []);
  const [cashOrderPounds, setCashOrderPounds] = useState('');
  const [cashOrderError, setCashOrderError] = useState<string | null>(null);
  const [accountLimitInput, setAccountLimitInput] = useState('');
  const [minimumReserveInput, setMinimumReserveInput] = useState('');
  const [minimumReserveError, setMinimumReserveError] = useState<string | null>(null);
  const [accountLimitError, setAccountLimitError] = useState<string | null>(null);
  const [openingCardMinimised, setOpeningCardMinimised] = useState(false);
  const headerRef = useRef<HTMLElement | null>(null);
  const footerRef = useRef<HTMLElement | null>(null);
  const [panelTop, setPanelTop] = useState('3rem');
  const [panelBottom, setPanelBottom] = useState('6rem');
  const openPanel = snapshot.openPanel;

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

  const warnings = bankingWarnings({
    withdrawalsRefusedToday: snapshot.customerFiguresToday.withdrawalsRefused,
    hasUsableVault: snapshot.hasUsableVault,
    accountsOpen: snapshot.savingsAccountsOpen,
    savingsAccountMaximum: snapshot.savingsAccountMaximum,
    filingCabinetCapacity: snapshot.savingsAccountCapacity,
  });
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
  const todayGroups: Array<{ heading: string; rows: Array<[string, string, string]> }> = [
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
      ],
    },
  ];

  const loanLowerRate = snapshot.loanRateBps - LOAN_RATE_STEP_BPS;
  const loanHigherRate = snapshot.loanRateBps + LOAN_RATE_STEP_BPS;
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
  const riskCounts = countLoansByRisk(snapshot.activeLoans);
  const recentApplications = [...snapshot.loanApplications].reverse().slice(0, 20);

  return (
    <>
      <header ref={headerRef} className="status-bar" aria-label="Bank status">
        <h1>Reserve</h1>
        <span>
          Day {snapshot.day} — {dayKindLabel(snapshot.dayKind)} · {snapshot.weatherToday}
        </span>
        <span>{snapshot.timeText}</span>
        <span title="Tomorrow">
          Tomorrow: {dayKindLabel(snapshot.tomorrowDayKind)} · {snapshot.weatherTomorrow}
        </span>
        <span className="cash-status">Reserves {formatMoney(snapshot.reservesPence)}</span>
        <span>
          Vault {formatMoney(snapshot.vaultCashPence)} / {formatMoney(snapshot.vaultCapacityPence)}
        </span>
        <span>
          Counters {snapshot.staffedCounters}/{snapshot.usableCounters}
        </span>
        <span>Served {snapshot.servedToday}</span>
        <span>Gave up {snapshot.gaveUpToday}</span>
        <span>Queuing {snapshot.queuingCustomers}</span>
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
        {snapshot.lastMessage !== null && (
          <span className="status-message" role="status">
            {snapshot.lastMessage}
          </span>
        )}
      </header>

      {!snapshot.town.opened && (
        <aside
          aria-label="Opening checklist"
          className={`opening-card ${openingCardMinimised ? 'minimised' : ''}`}
          style={{ bottom: panelBottom }}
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
                  <li className={item.met ? 'met' : 'unmet'} key={item.id}>
                    {item.met ? '✓' : '×'} {capitaliseFirst(item.text)}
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
                <strong>Today / Yesterday</strong>
              </div>
              {todayGroups.map((group) => (
                <section key={group.heading}>
                  <p className="figures-heading">{group.heading}</p>
                  <ul className="figures-list">
                    {group.rows.map(([label, todayValue, yesterdayValue]) => (
                      <li key={label}>
                        <span>{label}</span>
                        <span>
                          {todayValue} / {yesterdayValue}
                        </span>
                      </li>
                    ))}
                  </ul>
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
                <div>
                  <dt>Lent out</dt>
                  <dd>{formatMoney(snapshot.totalOutstandingLoansPence)}</dd>
                </div>
              </dl>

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
                </div>
                {cashOrderError !== null && <p className="input-error">{cashOrderError}</p>}
              </form>
              <p className="pending-order">
                {snapshot.pendingCashOrderPence > 0
                  ? `Pending ${formatMoney(snapshot.pendingCashOrderPence)} — arrives 08:00`
                  : 'No cash order pending'}
              </p>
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
                  <small>Castlegate {formatMoney(toMoney(RIVAL_CURRENT_ACCOUNT_FEE_PENCE))}</small>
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
                    {formatMoney(toMoney(RIVAL_CURRENT_ACCOUNT_FEE_PENCE))} weekly
                  </dd>
                </div>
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
              </dl>
              <p>
                <small>Appeal 1.00 is level with Castlegate.</small>
              </p>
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
                  <dt>Loan rate</dt>
                  <dd>{formatRateBps(snapshot.loanRateBps)}</dd>
                </div>
                <div>
                  <dt>Rival rate</dt>
                  <dd>{formatRateBps(RIVAL_LOAN_RATE_BPS)}</dd>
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
              </dl>

              <div className="rate-controls" aria-label="Loan rate controls">
                <button
                  aria-label="Decrease loan rate"
                  disabled={loanLowerRate < MIN_LOAN_RATE_BPS}
                  type="button"
                  onClick={() => controller.setLoanRate(loanLowerRate)}
                >
                  −
                </button>
                <span>{formatRateBps(snapshot.loanRateBps)}</span>
                <button
                  aria-label="Increase loan rate"
                  disabled={loanHigherRate > MAX_LOAN_RATE_BPS}
                  type="button"
                  onClick={() => controller.setLoanRate(loanHigherRate)}
                >
                  +
                </button>
                <small>
                  0.25% steps, {applicantMultiplierText(snapshot.loanApplicantMultiplier)}
                </small>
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
                        Day {application.day}: {formatMoney(application.amount)} over{' '}
                        {application.termDays} days, {application.risk} risk,{' '}
                        {formatRateBps(application.rateBps)} —{' '}
                        {applicationResultLabel(application.result, application.reason)}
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
              <div className="form-buttons">
                <button type="button" onClick={() => controller.hireTeller()}>
                  Hire teller {formatMoney(toMoney(TELLER_DAILY_WAGE_PENCE))}/day
                </button>
                <button type="button" onClick={() => controller.hireLoanOfficer()}>
                  Hire loan officer {formatMoney(toMoney(LOAN_OFFICER_DAILY_WAGE_PENCE))}/day
                </button>
              </div>
              {snapshot.staff.length === 0 ? (
                <p>No staff hired.</p>
              ) : (
                <ul>
                  {snapshot.staff.map((staff) => (
                    <li key={staff.id}>
                      <span>
                        {staff.name} — {formatStaffRole(staff.role)} —{' '}
                        {formatStaffStatus(staff.status, staff.role)}
                      </span>
                      {!staff.fired && (
                        <button type="button" onClick={() => controller.fireStaff(staff.id)}>
                          Fire
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </aside>
          )}
        </div>
      )}

      <footer ref={footerRef} className="tool-bar" aria-label="Construction tools">
        {TOOL_GROUPS.map((group) => (
          <div className="tool-group" key={group.label}>
            <span>{group.label}</span>
            {group.tools.map((tool) => (
              <button
                aria-pressed={snapshot.tool === tool.id}
                className={snapshot.tool === tool.id ? 'active' : ''}
                key={tool.id}
                onClick={() => controller.setTool(tool.id)}
                type="button"
              >
                {tool.label}
              </button>
            ))}
          </div>
        ))}
        {snapshot.tool.startsWith('item-') && snapshot.tool !== 'item-remove' && (
          <span className="facing-status">Facing {snapshot.itemFacing} (R)</span>
        )}
        <button
          aria-pressed={snapshot.highlightEnclosed}
          className={snapshot.highlightEnclosed ? 'active' : ''}
          onClick={() => controller.toggleEnclosureHighlight()}
          type="button"
        >
          Indoor
        </button>
        <button onClick={() => downloadReplay(controller)} type="button">
          Export replay
        </button>
      </footer>
    </>
  );
}
