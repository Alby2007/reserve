import { ACCOUNT_IDS, type World } from '@reserve/sim';

/**
 * Removes, in total: the world's `emergencyLender` record and the
 * zero-balance `loans-seized` ledger account, plus everything
 * `stripBankRunState` removes through its own cascade — the bank-run record
 * and closing-queue peaks, all livelihood state, all living-rival state and
 * the daily money figures;
 * see those functions for the full list. Nothing else: the fields each
 * feature added elsewhere in the world stay exactly as they are.
 */
export function stripEmergencyLenderState(world: World): World {
  const clone = stripBankRunState(world);
  delete (clone as unknown as Record<string, unknown>)['emergencyLender'];
  delete (clone.ledger.accounts as Record<string, unknown>)[ACCOUNT_IDS.loansSeized];
  delete (clone.ledger.balances as Record<string, unknown>)[ACCOUNT_IDS.loansSeized];
  return clone;
}

/**
 * Removes, in total: the world's `livelihoodShocks` record and
 * `livelihoodPrng` stream and every person's `livelihood` field, plus
 * everything `stripRivalState` removes — the town's `rival` record, `log`
 * and `rivalCurrentAccountFeePence`, and every account's `lastPartMoveDay`,
 * plus the daily money figures at the bottom of the cascade.
 * Nothing else.
 */
export function stripLivelihoodState(world: World): World {
  const clone = stripRivalState(world);
  delete (clone as unknown as Record<string, unknown>)['livelihoodShocks'];
  delete (clone as unknown as Record<string, unknown>)['livelihoodPrng'];
  const stripPerson = (person: unknown): void => {
    delete (person as Record<string, unknown>)['livelihood'];
  };
  for (const resident of clone.town.residents) stripPerson(resident.person);
  for (const account of clone.savingsAccounts) stripPerson(account.person);
  for (const branch of clone.branches) {
    for (const customer of branch.customers) stripPerson(customer.person);
  }
  for (const visit of clone.town.pendingVisits) stripPerson(visit.person);
  return clone;
}

/**
 * Removes the living-rival state plus everything `stripMoneyFiguresState`
 * removes: the town's `rival` record — including, since Castlegate lends,
 * the society's whole loan book, applications and lending tallies inside it
 * — plus `log`, `rivalCurrentAccountFeePence` and the per-band
 * `rivalLoanRatesBps`, and every account's `lastPartMoveDay`, on top of the
 * daily money figures. Nothing else.
 */
export function stripRivalState(world: World): World {
  const clone = stripMoneyFiguresState(world);
  delete (clone.town as unknown as Record<string, unknown>)['rival'];
  delete (clone.town as unknown as Record<string, unknown>)['log'];
  delete (clone.town as unknown as Record<string, unknown>)['rivalCurrentAccountFeePence'];
  delete (clone.town as unknown as Record<string, unknown>)['rivalLoanRatesBps'];
  for (const account of clone.savingsAccounts) {
    delete (account as unknown as Record<string, unknown>)['lastPartMoveDay'];
  }
  return clone;
}

/**
 * Removes the world's `moneyFigures` record — the daily income/expense
 * balance snapshots — and nothing else. This is the bottom of the strip
 * cascade: the money figures are the newest state in the world, so the clone
 * every other stripper builds on starts here.
 */
export function stripMoneyFiguresState(world: World): World {
  const clone = structuredClone(world);
  delete (clone as unknown as Record<string, unknown>)['moneyFigures'];
  return clone;
}

/**
 * Removes, in total: the world's `bankRun` record and the two closing-queue
 * peak figures, plus everything `stripLivelihoodState` removes through its
 * own cascade — all livelihood state, all living-rival state and the daily
 * money figures; see those functions for the full list. Nothing else.
 */
export function stripBankRunState(world: World): World {
  const clone = stripLivelihoodState(world);
  delete (clone as unknown as Record<string, unknown>)['bankRun'];
  delete (clone as unknown as Record<string, unknown>)['closingQueuePeaksToday'];
  delete (clone as unknown as Record<string, unknown>)['closingQueuePeakYesterday'];
  return clone;
}

/**
 * Removes, in total: the world's `insolvency` record and each staff member's
 * `unpaidDays`, plus everything `stripEmergencyLenderState` removes through
 * its own cascade — the emergency lender's record and ledger account, the
 * bank-run state, all livelihood state, all living-rival state and the
 * daily money figures; see those
 * functions for the full list. Nothing else: in particular no withdrawal,
 * cash-policy, rush-delivery or regulator state is removed here.
 */
export function stripInsolvencyState(world: World): World {
  const clone = stripEmergencyLenderState(world);
  delete (clone as unknown as Record<string, unknown>)['insolvency'];
  for (const branch of clone.branches) {
    for (const staff of branch.staff) {
      delete (staff as unknown as Record<string, unknown>)['unpaidDays'];
    }
  }
  return clone;
}
