export interface BankRunCardModel {
  title: string;
  paragraphs: string[];
  buttonText: string;
}

/** The line added to the regulator, insolvency and central-bank cards when
 * their news reaches the town and costs trust. */
export const BANK_RUN_NEWS_LINE = 'Word has got around town, and some customers are nervous.';

export const BANK_RUN_STATUS_TEXT = 'Run on the bank';

export function bankRunCardModel(): BankRunCardModel {
  return {
    title: 'Customers are queuing to take their money out.',
    paragraphs: [
      'Ways to respond: get cash in with a rush delivery, staff more counters, raise the savings rate, or set a daily withdrawal limit — though limiting withdrawals worries people too.',
    ],
    buttonText: 'Keep going',
  };
}
