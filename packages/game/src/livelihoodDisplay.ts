import type { Livelihood, LivelihoodRumour, LivelihoodShock, Money } from '@reserve/sim';

/** Display names for the four livelihood groups, as the player sees them. */
export const LIVELIHOOD_DISPLAY_NAMES: Record<Livelihood, string> = {
  'trades-and-works': 'Trades and works',
  'shops-and-market': 'Shops and market',
  'public-jobs': 'Public jobs',
  farming: 'Farming',
};

/** Short references for the false-alarm notice: "The talk about the works
 * came to nothing." */
const LIVELIHOOD_SHORT_NAMES: Record<Livelihood, string> = {
  'trades-and-works': 'the works',
  'shops-and-market': 'the market',
  'public-jobs': 'the town hall',
  farming: 'the farms',
};

/** Who each group is, for the town panel. */
export const LIVELIHOOD_WHO: Record<Livelihood, string> = {
  'trades-and-works': 'Builders, cleaners, gardeners, factory hands at the works',
  'shops-and-market': 'Shopkeepers, market traders, pub and café staff',
  'public-jobs': 'School, council, surgery, post office',
  farming: 'Farms and farm workers around the town',
};

interface LivelihoodStoryLine {
  rumour: string;
  shock: string;
}

/** Two story lines per group, indexed by the sim's lineIndex. The shock lines
 * are the brief's verbatim; the rumour lines are their uncertain twins. */
export const LIVELIHOOD_STORY_LINES: Record<
  Livelihood,
  readonly [LivelihoodStoryLine, LivelihoodStoryLine]
> = {
  'trades-and-works': [
    {
      rumour: 'Talk in the market that the works may be cutting shifts.',
      shock: 'Ashcombe Works is cutting shifts.',
    },
    {
      rumour: 'Builders say work is drying up around the town.',
      shock: 'Building work in the area has dried up.',
    },
  ],
  'shops-and-market': [
    {
      rumour: 'Talk of a supermarket opening on the bypass.',
      shock: 'A supermarket has opened on the bypass.',
    },
    {
      rumour: 'Traders say the market has gone quiet this season.',
      shock: 'Market trade has collapsed this season.',
    },
  ],
  'public-jobs': [
    {
      rumour: 'Talk of council budget cuts.',
      shock: 'The council has announced budget cuts.',
    },
    {
      rumour: "Talk that the surgery may merge with Kingsford's.",
      shock: "The surgery is merging with Kingsford's.",
    },
  ],
  farming: [
    {
      rumour: 'Talk that the wet weather will ruin the harvest.',
      shock: 'A wet summer has ruined the harvest.',
    },
    {
      rumour: 'Talk that farm prices are sliding.',
      shock: 'Farm prices have crashed.',
    },
  ],
};

function storyLine(group: Livelihood, lineIndex: number): LivelihoodStoryLine {
  const lines = LIVELIHOOD_STORY_LINES[group];
  return lines[lineIndex] ?? lines[0];
}

export interface LivelihoodCardModel {
  title: string;
  paragraphs: string[];
  buttonText: string;
}

/** The rumour card: the rumour line, and what it would mean if true. */
export function livelihoodRumourCardModel(
  group: Livelihood,
  lineIndex: number,
): LivelihoodCardModel {
  return {
    title: 'Talk around town',
    paragraphs: [
      storyLine(group, lineIndex).rumour,
      'If it proves true, people who earn their living that way may struggle — and anyone who has lent to them could feel it.',
    ],
    buttonText: 'Keep going',
  };
}

/** The shock card: the news line, what it means for borrowers and savers, in
 * words only — never the numbers behind it. */
export function livelihoodShockCardModel(
  group: Livelihood,
  lineIndex: number,
): LivelihoodCardModel {
  return {
    title: storyLine(group, lineIndex).shock,
    paragraphs: [
      `Borrowers in ${LIVELIHOOD_DISPLAY_NAMES[group].toLowerCase()} are likely to struggle for a while, and loans already made to them may go bad soon.`,
      'Savers in the same group may draw on their savings while times are hard.',
    ],
    buttonText: 'Keep going',
  };
}

/** The short notice when a rumour comes to nothing. */
export function livelihoodFalseAlarmText(group: Livelihood): string {
  return `The talk about ${LIVELIHOOD_SHORT_NAMES[group]} came to nothing.`;
}

export interface LoanBookGroupRow {
  group: Livelihood | 'other';
  displayName: string;
  count: number;
  outstandingPence: number;
  /** Share of the whole book, 0-1; 0 when the book is empty. */
  share: number;
  /** What marks this row right now, if anything. */
  mark: 'rumour' | 'shock' | null;
}

interface LoanBookLoan {
  borrowerId: string | null;
  outstanding: Money;
}

interface LoanBookBorrower {
  id: string;
  person: { livelihood: Livelihood };
}

/**
 * The loan book split by livelihood group, with amount out and share of the
 * book. Loans without a population borrower (the legacy walk-in seam) sit in
 * an "other" row — their borrower has no recorded livelihood. Rows are in the
 * canonical group order with other last; empty groups still show, so the
 * player sees the shape of the book at a glance.
 */
export function loanBookByGroup(
  loans: readonly LoanBookLoan[],
  borrowers: readonly LoanBookBorrower[],
  rumour: LivelihoodRumour | null,
  shock: LivelihoodShock | null,
): LoanBookGroupRow[] {
  const livelihoodByBorrower = new Map<string, Livelihood>(
    borrowers.map((borrower) => [borrower.id, borrower.person.livelihood]),
  );
  const groups: Livelihood[] = ['trades-and-works', 'shops-and-market', 'public-jobs', 'farming'];
  const totals = new Map<Livelihood | 'other', { count: number; outstandingPence: number }>();
  for (const loan of loans) {
    const livelihood =
      loan.borrowerId === null ? undefined : livelihoodByBorrower.get(loan.borrowerId);
    const key: Livelihood | 'other' = livelihood ?? 'other';
    const entry = totals.get(key) ?? { count: 0, outstandingPence: 0 };
    entry.count += 1;
    entry.outstandingPence += loan.outstanding;
    totals.set(key, entry);
  }
  const bookTotal = loans.reduce((total, loan) => total + loan.outstanding, 0);
  const rows: LoanBookGroupRow[] = groups.map((group) => {
    const entry = totals.get(group) ?? { count: 0, outstandingPence: 0 };
    return {
      group,
      displayName: LIVELIHOOD_DISPLAY_NAMES[group],
      count: entry.count,
      outstandingPence: entry.outstandingPence,
      share: bookTotal > 0 ? entry.outstandingPence / bookTotal : 0,
      mark: shock?.group === group ? 'shock' : rumour?.group === group ? 'rumour' : null,
    };
  });
  const other = totals.get('other');
  if (other !== undefined && other.count > 0) {
    rows.push({
      group: 'other',
      displayName: 'Other',
      count: other.count,
      outstandingPence: other.outstandingPence,
      share: bookTotal > 0 ? other.outstandingPence / bookTotal : 0,
      mark: null,
    });
  }
  return rows;
}

/** Town panel text for the current rumour or shock, with how long ago it
 * started, in days. Null when nothing is afoot. */
export function livelihoodTownStatusText(
  rumour: LivelihoodRumour | null,
  shock: LivelihoodShock | null,
  currentDay: number,
): string | null {
  if (shock !== null) {
    const age = Math.max(0, currentDay - shock.startDay);
    const groupName = LIVELIHOOD_DISPLAY_NAMES[shock.group].toLowerCase();
    return `${storyLine(shock.group, shock.lineIndex).shock} ${capitalizeAge(age)} — borrowers and savers in ${groupName} are feeling it.`;
  }
  if (rumour !== null) {
    const age = Math.max(0, currentDay - rumour.startDay);
    return `${storyLine(rumour.group, rumour.lineIndex).rumour} ${capitalizeAge(age)}`;
  }
  return null;
}

function capitalizeAge(ageDays: number): string {
  if (ageDays <= 0) return '(started today)';
  if (ageDays === 1) return '(started 1 day ago)';
  return `(started ${ageDays} days ago)`;
}
