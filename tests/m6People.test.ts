import { describe, expect, it } from 'vitest';
import { testPerson } from './helpers/people.js';

import {
  ACCOUNT_IDS,
  DESK_CASH_FLOAT_PENCE,
  createWorld,
  dayKind,
  deserialise,
  expectedJoiners,
  expectedLeavers,
  hashWorld,
  leaverChances,
  postTransaction,
  serialise,
  step,
  toMoney,
  visitDayMultiplier,
  type DepositProduct,
  type Personality,
  type World,
  leaverCapShare,
  pickJoinerResident,
  type PendingTownVisit,
} from '@reserve/sim';
import { buildOperatingBranch, send } from './helpers/m5Branches.js';
import { allocateResidentOwner, joinerVisitFor } from './helpers/residents.js';

function openWorld(seed = 5): World {
  const world = createWorld({ seed, startingCash: 80_000_000 });
  buildOperatingBranch(world, 'branch-1');
  // These deposit-market fixtures predate risk-based demand. Disable lending so
  // the larger in-market borrower pool cannot crowd out the deposit behaviour
  // this file is intended to measure.
  send(world, { type: 'service.set', service: 'personal-loans', enabled: false });
  return world;
}

function addAccount(
  world: World,
  id: string,
  product: DepositProduct = 'savings',
  personality: Personality = 'ordinary',
  mood = 70,
  leaving = false,
): void {
  const ledgerId = product === 'savings' ? ACCOUNT_IDS.deposits : ACCOUNT_IDS.currentDeposits;
  const deposit = postTransaction(world.ledger, world.tick, `Test ${product} deposit`, [
    { accountId: 'cash-branch-1', amount: toMoney(1_000) },
    { accountId: ledgerId, amount: toMoney(-1_000) },
  ]);
  expect(deposit.ok).toBe(true);
  // Accounts belong to real register residents now, and validation requires
  // the account's person copy to match the resident exactly — so a fixture
  // that wants a personality must allocate a resident who genuinely has it.
  const owner = allocateResidentOwner(world, personality, product);
  world.savingsAccounts.push({
    id,
    product,
    openedDay: 1,
    residentId: owner.id,
    person: { ...owner.person },
    mood,
    balance: toMoney(1_000),
    interestRemainder: 0,
    cashPaidTodayPence: 0,
    lastPartMoveDay: null,
    leaving,
  });
  const idNumber = Number(id.replace('account-', ''));
  if (Number.isSafeInteger(idNumber)) {
    world.nextSavingsAccountNumber = Math.max(world.nextSavingsAccountNumber, idNumber + 1);
  }
}

function stepToTick(world: World, tick: number): void {
  while (world.tick < tick) step(world);
}

function makeHolder(
  world: World,
  accountId: string,
  overrides: Partial<World['branches'][number]['customers'][number]> = {},
): World['branches'][number]['customers'][number] {
  const account = world.savingsAccounts.find((candidate) => candidate.id === accountId);
  return {
    id: `customer-${world.nextCustomerNumber}`,
    x: 4,
    y: 3,
    status: 'queuing',
    counterId: 'item-1',
    arrivedTick: world.tick,
    queueOrdinal: 1,
    waitedTicks: 0,
    patienceRemainingTicks: 200,
    serviceStartedTick: null,
    serviceDurationTicks: null,
    served: false,
    joinerLossCounted: false,
    visitType: 'cash-draw',
    borrowerId: null,
    product: 'savings',
    accountId,
    residentId: account?.residentId ?? null,
    person: account?.person ?? testPerson(),
    transactionType: 'deposit',
    transactionAmount: toMoney(1_000),
    path: [],
    pathTargetX: null,
    pathTargetY: null,
    pathLayoutRevision: -1,
    routeFailedLayoutRevision: -1,
    routeFailedTargetX: null,
    routeFailedTargetY: null,
    leavingSinceTick: null,
    unstaffedSinceTick: null,
    queueRouteFailedSinceTick: null,
    arrivalEnd: 'south',
    departureEnd: null,
    ...overrides,
  };
}

/** A leaver visit exactly as midnight scheduling writes it for the account:
 *  the account owner's own resident id and person copy. */
function leaverVisitFor(world: World, accountId: string, minute: number): PendingTownVisit {
  const account = world.savingsAccounts.find((candidate) => candidate.id === accountId);
  const owner = world.town.residents.find((resident) => resident.id === account?.residentId);
  if (account === undefined || owner === undefined) throw new Error('fixture account missing');
  return {
    kind: 'leaver',
    product: account.product,
    accountId,
    residentId: owner.id,
    person: { ...owner.person },
    minute,
  };
}

function collectJoinerPersonalities(world: World, days: number): Map<Personality, number> {
  const counts = new Map<Personality, number>();
  for (let day = 0; day < days; day += 1) {
    let midnight = Math.floor(world.tick / 1440) * 1440 + 960;
    if (midnight <= world.tick) midnight += 1440;
    stepToTick(world, midnight);
    for (const visit of world.town.pendingVisits) {
      if (visit.kind !== 'joiner') continue;
      counts.set(visit.person.personality, (counts.get(visit.person.personality) ?? 0) + 1);
    }
  }
  return counts;
}

describe('M6 part 3 people', () => {
  it('draws joiner personalities near 60/10/10/10/10 at level prices', () => {
    const world = openWorld(21);
    // Teller cash trips cost real service capacity, so nightly joiner
    // expectations sit slightly below the pre-physicalised calibration. The
    // distribution assertions below are the statistical point of this test —
    // the window simply lengthens to keep the sample size significant rather
    // than lowering the bar.
    const counts = collectJoinerPersonalities(world, 40);
    const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
    expect(total).toBeGreaterThan(150);
    const share = (personality: Personality) => (counts.get(personality) ?? 0) / total;
    expect(share('ordinary')).toBeGreaterThan(0.5);
    expect(share('ordinary')).toBeLessThan(0.7);
    for (const personality of ['loyal', 'impatient', 'worrier', 'bargain'] as const) {
      expect(share(personality)).toBeGreaterThan(0.04);
      expect(share(personality)).toBeLessThan(0.18);
    }
  }, 30000);

  it('raises the bargain pick share when the player price is better', () => {
    // The register makes joining a stock-flow problem: a better price pulls
    // bargain-hunters in EARLIER, and because nobody is invented any more the
    // eligible pool then drains of them — so a flat share over a long window
    // cannot measure the tilt. What the price really moves is the nightly pick
    // distribution itself, measured here by repeated picks over independent
    // clones of the same frozen register — before any depletion can act.
    const pickShare = (rateBps: number | null): number => {
      const base = openWorld(22);
      if (rateBps !== null) {
        send(base, { type: 'savings.set-rate', rateBps });
      }
      // Sequential picks on one world: each pick consumes its draw but
      // nothing else — nobody joins, nobody is excluded — so the sequence
      // measures the frozen pick distribution, never the depletion.
      let bargain = 0;
      const iterations = 400;
      for (let iteration = 0; iteration < iterations; iteration += 1) {
        const picked = pickJoinerResident(base, 'savings', new Set());
        expect(picked).not.toBeNull();
        if (picked?.person.personality === 'bargain') bargain += 1;
      }
      return bargain / iterations;
    };
    const levelShare = pickShare(null);
    // 300bps — inside the unclamped response range, the same price the
    // pre-register version of this test used. At 700 both personality weights
    // saturate the 2.5 clamp and the differential tilt disappears entirely.
    const betterShare = pickShare(300);
    expect(betterShare).toBeGreaterThan(levelShare + 0.01);
    // The level-price share stays near the population's bargain base rate —
    // price indifference means the pick is a population census, not a tilt.
    expect(levelShare).toBeGreaterThan(0.05);
    expect(levelShare).toBeLessThan(0.18);
  });

  it('still expects eight savings and eight current joiners at level prices', () => {
    const world = openWorld(23);
    send(world, { type: 'service.set', service: 'current', enabled: true });
    expect(expectedJoiners(world, 'savings')).toBeCloseTo(8, 8);
    expect(expectedJoiners(world, 'current')).toBeCloseTo(8, 8);
  });

  it('gives joiners and visitors names and personalities', () => {
    const world = openWorld(24);
    stepToTick(world, 960 + 60);
    expect(world.town.pendingVisits.length).toBeGreaterThan(0);
    for (const visit of world.town.pendingVisits) {
      expect(visit.person.name.length).toBeGreaterThan(0);
      expect(visit.person.personality).toBeTruthy();
    }
    stepToTick(world, 960 + 990);
    expect(world.town.pendingVisits).toHaveLength(0);
    expect(world.savingsAccounts.length).toBeGreaterThan(0);
    for (const account of world.savingsAccounts) {
      expect(account.person.name.length).toBeGreaterThan(0);
      // 80 joined the observed set when the credit-memory stream shift changed
      // which visitors arrive — mood values remain stream-dependent draws.
      expect([65, 70, 75, 80]).toContain(account.mood);
    }
  });

  it('gives impatient visitors about three fifths of the usual patience', () => {
    // Joiners are real Castlegate residents now: each world injects the visit
    // of a genuine resident of the personality under test. Both towns share
    // the seed, so the patience draw is identical and only the personality
    // multiplier can differ.
    const castlegateWith = (world: World, personality: Personality) => {
      const resident = world.town.residents.find(
        (candidate) =>
          candidate.bank === 'castlegate' && candidate.person.personality === personality,
      );
      if (resident === undefined) throw new Error(`no Castlegate ${personality} resident`);
      return resident;
    };

    const ordinary = openWorld(25);
    ordinary.town.pendingVisits = [joinerVisitFor(castlegateWith(ordinary, 'ordinary'), 10 * 60)];
    stepToTick(ordinary, 121);
    const ordinaryPatience = ordinary.branches[0].customers[0]?.patienceRemainingTicks;

    const impatient = openWorld(25);
    impatient.town.pendingVisits = [
      joinerVisitFor(castlegateWith(impatient, 'impatient'), 10 * 60),
    ];
    stepToTick(impatient, 121);
    const impatientPatience = impatient.branches[0].customers[0]?.patienceRemainingTicks;

    expect(ordinaryPatience).toBeDefined();
    expect(impatientPatience).toBe(Math.ceil((ordinaryPatience ?? 0) * 0.6));
  });
});

describe('M6 part 3 mood', () => {
  function servedWorld(personality: Personality, waitedTicks: number): World {
    const world = openWorld(30);
    world.tick = 30;
    const teller = world.branches[0].staff[0];
    if (teller !== undefined) {
      Object.assign(teller, { x: 2, y: 3, status: 'at-counter', counterId: 'item-1', paidDay: 1 });
    }
    addAccount(world, 'account-1', 'savings', personality);
    // Fund the serving desk to its float so the teller's morning refill is a
    // no-op: these tests pin mood against waiting time, not cash logistics.
    const desk = 'cash-desk-item-1';
    if (world.ledger.accounts[desk] === undefined) {
      world.ledger.accounts[desk] = { type: 'asset' };
      world.ledger.balances[desk] = toMoney(0);
    }
    const float = postTransaction(world.ledger, world.tick, 'Test desk float', [
      { accountId: desk, amount: toMoney(DESK_CASH_FLOAT_PENCE) },
      { accountId: ACCOUNT_IDS.reserves, amount: toMoney(-DESK_CASH_FLOAT_PENCE) },
    ]);
    expect(float.ok).toBe(true);
    const customer = makeHolder(world, 'account-1', { waitedTicks });
    world.branches[0].customers.push(customer);
    world.nextCustomerNumber += 1;
    world.nextCustomerQueueNumber += 1;
    for (let index = 0; index < 20 && !customer.served; index += 1) step(world);
    expect(customer.served).toBe(true);
    return world;
  }

  it('adds five mood when served within five minutes', () => {
    const world = servedWorld('ordinary', 0);
    expect(world.savingsAccounts[0]?.mood).toBe(75);
  });

  it('removes five mood when served after more than ten minutes', () => {
    const world = servedWorld('ordinary', 11);
    expect(world.savingsAccounts[0]?.mood).toBe(65);
  });

  it('removes twenty five mood when the holder gives up', () => {
    const world = openWorld(31);
    world.tick = 30;
    addAccount(world, 'account-1');
    const customer = makeHolder(world, 'account-1', { patienceRemainingTicks: 1 });
    world.branches[0].customers.push(customer);
    world.nextCustomerNumber += 1;
    step(world);
    expect(world.customerFiguresToday.gaveUp).toBe(1);
    expect(world.savingsAccounts[0]?.mood).toBe(45);
  });

  it('halves the loss for loyal people, rounded up', () => {
    const world = openWorld(32);
    world.tick = 30;
    addAccount(world, 'account-1', 'savings', 'loyal');
    const customer = makeHolder(world, 'account-1', { patienceRemainingTicks: 1 });
    world.branches[0].customers.push(customer);
    world.nextCustomerNumber += 1;
    step(world);
    expect(world.savingsAccounts[0]?.mood).toBe(57);
  });

  it('removes twenty five mood when a leaver is turned away', () => {
    const world = openWorld(33);
    addAccount(world, 'account-1', 'savings', 'ordinary', 70, true);
    world.branches[0].staff = [];
    world.town.pendingVisits = [leaverVisitFor(world, 'account-1', 10 * 60)];
    stepToTick(world, 10 * 60);
    expect(world.customerFiguresToday.turnedAway).toBe(1);
    expect(world.savingsAccounts[0]?.mood).toBe(45);
  });

  it('removes forty mood when a withdrawal is refused for short vault', () => {
    const world = openWorld(34);
    addAccount(world, 'account-1', 'savings', 'ordinary', 70, true);
    const drain = postTransaction(world.ledger, world.tick, 'Test cash drain', [
      { accountId: 'cash-branch-1', amount: toMoney(-1_000) },
      { accountId: ACCOUNT_IDS.reserves, amount: toMoney(1_000) },
    ]);
    expect(drain.ok).toBe(true);
    world.town.pendingVisits = [leaverVisitFor(world, 'account-1', 10 * 60)];
    stepToTick(world, 11 * 60);
    expect(world.customerFiguresToday.withdrawalsRefused).toBe(1);
    expect(world.savingsAccounts[0]?.mood).toBe(30);
  });

  it('rises every mood below seventy by one at midnight', () => {
    const world = openWorld(35);
    addAccount(world, 'account-1', 'savings', 'ordinary', 45);
    addAccount(world, 'account-2', 'savings', 'ordinary', 70);
    addAccount(world, 'account-3', 'savings', 'ordinary', 80);
    // Measure the rule's exact signature: the delta across the midnight
    // processing, not absolute values. The fixture holders are real register
    // residents, so organic walk-in serves (+5 within five minutes) can shift
    // absolute moods in ways that depend on the demand streams and say nothing
    // about this rule — the delta across midnight is immune because the branch
    // is shut then and no serve can land inside the measured window.
    stepToTick(world, 950);
    const before = world.savingsAccounts.map((account) => account.mood);
    stepToTick(world, 960);
    const after = world.savingsAccounts.map((account) => account.mood);
    expect(after.map((mood, index) => mood - (before[index] ?? Number.NaN))).toEqual([1, 0, 0]);
  });

  it('clamps mood to the 0 to 100 range', () => {
    const world = openWorld(36);
    addAccount(world, 'account-1', 'savings', 'ordinary', 2, true);
    world.branches[0].staff = [];
    world.town.pendingVisits = [leaverVisitFor(world, 'account-1', 10 * 60)];
    stepToTick(world, 10 * 60);
    expect(world.savingsAccounts[0]?.mood).toBe(0);
  });
});

describe('M6 part 3 leaving', () => {
  it('gives each staying account its own chance by appeal, mood and personality', () => {
    const world = openWorld(40);
    // trust 40 -> trust factor 5/6; service 1.2; price 1.0 -> appeal exactly 1.0
    world.town.trust = 40;
    addAccount(world, 'account-1', 'savings', 'ordinary', 70);
    addAccount(world, 'account-2', 'savings', 'loyal', 70);
    addAccount(world, 'account-3', 'savings', 'ordinary', 10);
    const chances = leaverChances(world, 'savings');
    expect(chances.get('account-1')).toBeCloseTo(0.004, 8);
    expect(chances.get('account-2')).toBeCloseTo(0.0016, 8);
    expect(chances.get('account-3')).toBeCloseTo(0.016, 8);
  });

  it('adds panic at trust twenty of four percent ordinary and twelve percent worriers', () => {
    const world = openWorld(41);
    world.town.trust = 20;
    // appeal = 1.0 x 1.2 x (0.5 + 20/120) = 0.8; base = 0.004/0.64 = 0.00625
    addAccount(world, 'account-1', 'savings', 'ordinary', 70);
    addAccount(world, 'account-2', 'savings', 'worrier', 70);
    const chances = leaverChances(world, 'savings');
    expect(chances.get('account-1')).toBeCloseTo(0.04625, 8);
    expect(chances.get('account-2')).toBeCloseTo(0.12625, 8);
  });

  it('scales all chances down to the cap when over it, and the cap rises with fear', () => {
    const world = openWorld(42);
    world.town.trust = 0;
    for (let index = 1; index <= 100; index += 1) {
      addAccount(world, `account-${index}`, 'savings', 'worrier', 10);
    }
    // The bank-runs milestone raises the cap evenly from 15% at trust 20 to 30%
    // at trust 0: these 100 accounts now cap at 30, where the flat cap was 15.
    expect(expectedLeavers(world, 'savings')).toBeCloseTo(30, 8);
    const chances = leaverChances(world, 'savings');
    const total = [...chances.values()].reduce((sum, chance) => sum + chance, 0);
    expect(total).toBeCloseTo(30, 8);
    // At trust 20 and above the cap is still the original 15%, rising evenly
    // to 30% at trust 0 (leaverCapShare is the pure rule).
    expect(leaverCapShare(20)).toBeCloseTo(0.15, 8);
    expect(leaverCapShare(10)).toBeCloseTo(0.225, 8);
    expect(leaverCapShare(0)).toBeCloseTo(0.3, 8);
  });

  it('keeps already leaving accounts flagged without rolling again', () => {
    const world = openWorld(43);
    addAccount(world, 'account-1', 'savings', 'ordinary', 70, true);
    stepToTick(world, 960);
    expect(world.savingsAccounts[0]?.leaving).toBe(true);
    expect(world.town.pendingVisits.some((visit) => visit.accountId === 'account-1')).toBe(true);
  });
});

describe('M6 part 3 calendar and weather', () => {
  it('maps day numbers to payday, market day and normal days', () => {
    // Payday is Friday: day 1 is a Thursday, so days 2 and 9 are paydays.
    expect(dayKind(1)).toBe('normal');
    expect(dayKind(2)).toBe('payday');
    expect(dayKind(3)).toBe('market');
    expect(dayKind(7)).toBe('normal');
    expect(dayKind(9)).toBe('payday');
    expect(dayKind(10)).toBe('market');
    expect(dayKind(14)).toBe('normal');
  });

  it('draws today and tomorrow at world creation and rolls at midnight', () => {
    const world = createWorld({ seed: 50 });
    expect(['fine', 'bad']).toContain(world.weather.today);
    expect(['fine', 'bad']).toContain(world.weather.tomorrow);
    const tomorrow = world.weather.tomorrow;
    stepToTick(world, 960);
    expect(world.weather.today).toBe(tomorrow);
    expect(['fine', 'bad']).toContain(world.weather.tomorrow);
  });

  it('multiplies loan-demand visits by day kind and weather', () => {
    const world = createWorld({ seed: 51 });
    world.tick = 0;
    world.weather.today = 'fine';
    expect(visitDayMultiplier(world)).toBeCloseTo(0.9 * 1.05, 8);
    world.tick = 2 * 1440; // day 3: Saturday, market day
    expect(visitDayMultiplier(world)).toBeCloseTo(1.15 * 1.05, 8);
    world.tick = 8 * 1440; // day 9: Friday, payday
    expect(visitDayMultiplier(world)).toBeCloseTo(1.4 * 1.05, 8);
    world.weather.today = 'bad';
    expect(visitDayMultiplier(world)).toBeCloseTo(1.4 * 0.75, 8);
  });

  it('does not multiply joiner or leaver numbers by day or weather', () => {
    const fine = openWorld(52);
    fine.weather.today = 'bad';
    fine.weather.tomorrow = 'bad';
    const normal = openWorld(52);
    normal.weather.today = 'fine';
    normal.weather.tomorrow = 'fine';
    stepToTick(fine, 960);
    stepToTick(normal, 960);
    expect(fine.town.lastNightJoiners).toBe(normal.town.lastNightJoiners);
    expect(fine.town.lastNightLeavers).toBe(normal.town.lastNightLeavers);
  });
});

describe('M6 part 3 save and replay', () => {
  it('round-trips people, mood and weather with matching hashes', () => {
    const world = openWorld(60);
    addAccount(world, 'account-1', 'savings', 'bargain', 42);
    stepToTick(world, 960);
    const restored = deserialise(serialise(world));
    expect(restored.savingsAccounts[0]?.person).toEqual(world.savingsAccounts[0]?.person);
    // Pin returned to 43 when this deposit fixture stopped enabling loans; it had drifted 43 -> 48 in the borrower-population milestone: creation-time pool
    // generation consumes PRNG draws, shifting every downstream stream deterministically. The lender-choice milestone moved it back to 48: activation now
    // reads the cheaper of the two banks' advertised rates, so more residents roll in-market each tick even with the service off, and the shifted stream had
    // the fixture holder pay a quick day-1 visit (+5 served within five minutes at tick 280, +1 midnight recovery). The final-tuning milestone moves it
    // back to 43: Castlegate's normal rates settled at 7.5%/9.5%, its acceptance narrowed, and the shifted streams no longer send the holder any day-1
    // visit — 43 is exactly 42 + 1 midnight recovery with no serve, traced the same way. The mood value is incidental pinning; the round-trip fidelity
    // this test names is proven by the equality assertions either way.
    expect(restored.savingsAccounts[0]?.mood).toBe(43);
    expect(restored.weather).toEqual(world.weather);
    expect(hashWorld(restored)).toBe(hashWorld(world));
  });
});
