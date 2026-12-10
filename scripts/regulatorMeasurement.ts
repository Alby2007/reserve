import {
  applyCommand,
  createWorld,
  getActiveBranch,
  getRegulatorStatus,
  getYourMoneyBalance,
  getTotalOutstandingLoans,
  step,
  worldTimeAtTick,
  type Command,
  type World,
} from '@reserve/sim';
import { buildPaceBank } from './paceBank.ts';

type Profile = 'careful' | 'greedy' | 'never-lends';

interface RunResult {
  profile: Profile;
  seed: number;
  firstThinDay: number | null;
  notices: number;
  firstNoticeDay: number | null;
  closedDay: number | null;
  liftedDay: number | null;
  cushionByDay: Record<number, number | null>;
  endOwnMoneyPence: number;
  endLentPence: number;
}

function send(world: World, command: Command): void {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) throw new Error(`${command.type}: ${rejection.reason}`);
}

function setup(world: World, profile: Profile): void {
  const greedy = profile === 'greedy';
  buildPaceBank(world, greedy, { completeLoanDesk: true, tellerCount: greedy ? 3 : 2 });
  if (profile !== 'never-lends') {
    send(world, { type: 'staff.hire', role: 'loan-officer' });
    send(world, { type: 'service.set', service: 'personal-loans', enabled: true });
    send(world, { type: 'loans.set-strictness', strictness: greedy ? 'loose' : 'strict' });
    const cap = greedy ? 2_500_000 : 500_000;
    for (const band of ['low', 'medium', 'high'] as const) {
      send(world, { type: 'loans.set-band-cap', band, capPence: cap });
    }
    if (!greedy) send(world, { type: 'loans.set-rate', rateBps: 500 });
    if (greedy) send(world, { type: 'loans.set-rate', rateBps: 1_200 });
  }
  send(world, {
    type: 'cash.set-policy',
    enabled: true,
    minVaultPence: 800_000,
    maxVaultPence: 2_000_000,
  });
}

function run(profile: Profile, seed: number, recover: boolean): RunResult {
  const world = createWorld({ seed, startingCash: greedyCash(profile) });
  setup(world, profile);
  let firstThinDay: number | null = null;
  let firstNoticeDay: number | null = null;
  let closedDay: number | null = null;
  let liftedDay: number | null = null;
  let notices = 0;
  let acted = false;
  const cushionByDay: Record<number, number | null> = {};
  const targetTick = 56 * 1440;

  while (world.tick < targetTick) {
    const events = step(world);
    const day = worldTimeAtTick(world.tick).day;
    if (events.some((event) => event.type === 'regulator.warned') && firstThinDay === null) {
      firstThinDay = day;
    }
    if (events.some((event) => event.type === 'regulator.notice-served')) {
      notices += 1;
      firstNoticeDay ??= day;
      if (recover && !acted) {
        acted = true;
        for (const command of recoveryCommands(world)) {
          applyCommand(world, command);
        }
      }
    }
    if (events.some((event) => event.type === 'regulator.notice-lifted')) liftedDay ??= day;
    if (events.some((event) => event.type === 'regulator.closed')) closedDay ??= day;
    if ([7, 14, 28, 42, 56].includes(day) && worldTimeAtTick(world.tick).minuteOfDay === 0) {
      const own = getYourMoneyBalance(world);
      const lent = getTotalOutstandingLoans(world);
      cushionByDay[day] = lent === 0 ? null : own / lent;
    }
  }
  const status = getRegulatorStatus(world);
  return {
    profile,
    seed,
    firstThinDay,
    notices,
    firstNoticeDay,
    closedDay,
    liftedDay,
    cushionByDay,
    endOwnMoneyPence: status.ownMoneyPence,
    endLentPence: status.amountLentPence,
  };
}

function greedyCash(profile: Profile): number {
  return profile === 'greedy' ? 20_000_000 : 15_000_000;
}

function recoveryCommands(world: World): Command[] {
  const commands: Command[] = [
    { type: 'service.set', service: 'personal-loans', enabled: false },
    { type: 'savings.set-rate', rateBps: 0 },
    { type: 'current.set-fee', feePence: 500 },
  ];
  const officer = getActiveBranch(world).staff.find(
    (staff) => staff.role === 'loan-officer' && !staff.fired,
  );
  if (officer !== undefined) commands.push({ type: 'staff.fire', staffId: officer.id });
  const spareTellers = getActiveBranch(world).staff.filter(
    (staff) => staff.role === 'teller' && !staff.fired,
  );
  if (spareTellers.length > 1 && spareTellers[0] !== undefined) {
    commands.push({ type: 'staff.fire', staffId: spareTellers[0].id });
  }
  return commands;
}

function money(pence: number): string {
  return `£${(pence / 100).toFixed(0)}`;
}

function percent(value: number | null): string {
  return value === null ? 'no loans' : `${(value * 100).toFixed(1)}%`;
}

for (const recover of [false, true]) {
  console.log(recover ? '\nRecovery action after first notice' : '\nNatural runs');
  console.log('profile seed thin notice closed lifted d7 d28 d56 own lent');
  for (const profile of ['careful', 'greedy', 'never-lends'] as const) {
    for (const seed of [1, 2, 3]) {
      const result = run(profile, seed, recover);
      console.log(
        [
          profile,
          seed,
          result.firstThinDay ?? '-',
          result.firstNoticeDay ?? '-',
          result.closedDay ?? '-',
          result.liftedDay ?? '-',
          percent(result.cushionByDay[7] ?? null),
          percent(result.cushionByDay[28] ?? null),
          percent(result.cushionByDay[56] ?? null),
          money(result.endOwnMoneyPence),
          money(result.endLentPence),
        ].join(' '),
      );
    }
  }
}
