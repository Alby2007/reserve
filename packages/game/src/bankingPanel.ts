export interface BankingWarningInput {
  withdrawalsRefusedToday: number;
  hasUsableVault: boolean;
  accountsOpen: number;
  savingsAccountMaximum: number;
  filingCabinetCapacity: number;
}

export function formatRateBps(rateBps: number): string {
  return `${(rateBps / 100).toFixed(2)}%`;
}

export function wholePoundsToPence(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const pounds = Number(trimmed);
  if (!Number.isSafeInteger(pounds) || !Number.isSafeInteger(pounds * 100)) return null;
  return pounds * 100;
}

export function nonNegativeIntegerInput(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

/** Warning messages for banking states that need the player's attention. */
export function bankingWarnings(input: BankingWarningInput): string[] {
  const warnings: string[] = [];
  if (input.withdrawalsRefusedToday > 0) {
    warnings.push(
      `${input.withdrawalsRefusedToday} withdrawal${input.withdrawalsRefusedToday === 1 ? '' : 's'} refused today: not enough usable vault cash.`,
    );
  }
  if (!input.hasUsableVault) {
    warnings.push('No usable vault: customers cannot open accounts or withdraw cash.');
  }
  if (input.accountsOpen >= input.savingsAccountMaximum) {
    if (input.filingCabinetCapacity === 0) {
      warnings.push('No room for new accounts: needs a filing cabinet in a valid office.');
    } else if (input.savingsAccountMaximum === input.filingCabinetCapacity) {
      warnings.push(
        'No room for new accounts: all filing cabinets are full; add another in a valid office.',
      );
    } else {
      warnings.push('No room for new accounts: the account limit is reached.');
    }
  }
  return warnings;
}

/** Clears the account limit in the world and empties the input box together. */
export function clearAccountLimit(
  controller: { setSavingsAccountLimit(limit: number | null): unknown },
  setInput: (value: string) => void,
): void {
  controller.setSavingsAccountLimit(null);
  setInput('');
}
