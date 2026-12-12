import { ACCOUNT_IDS, type World } from '@reserve/sim';

/**
 * Removes the emergency lender's state added after the insolvency milestone: the
 * world's `emergencyLender` record and the zero-balance `loans-seized` ledger
 * account. A bank that never borrowed must reproduce the previous pins once
 * these are stripped.
 */
export function stripEmergencyLenderState(world: World): World {
  const clone = stripBankRunState(world);
  delete (clone as unknown as Record<string, unknown>)['emergencyLender'];
  delete (clone.ledger.accounts as Record<string, unknown>)[ACCOUNT_IDS.loansSeized];
  delete (clone.ledger.balances as Record<string, unknown>)[ACCOUNT_IDS.loansSeized];
  return clone;
}

/**
 * Removes the livelihood state added after the bank-runs milestone: the
 * world's `livelihoodShocks` record and `livelihoodPrng` stream, and every
 * person's `livelihood` field. A town that never heard a rumour must hash
 * exactly as it did before once these are stripped — livelihood draws consume
 * only their own stream, and every shock mechanic draws only the shock
 * stream, so no existing randomness moves whether or not shocks ever fire.
 */
export function stripLivelihoodState(world: World): World {
  const clone = stripRivalState(world);
  delete (clone as unknown as Record<string, unknown>)['livelihoodShocks'];
  delete (clone as unknown as Record<string, unknown>)['livelihoodPrng'];
  const stripPerson = (person: unknown): void => {
    delete (person as Record<string, unknown>)['livelihood'];
  };
  for (const borrower of clone.borrowers) stripPerson(borrower.person);
  for (const account of clone.savingsAccounts) stripPerson(account.person);
  for (const branch of clone.branches) {
    for (const customer of branch.customers) stripPerson(customer.person);
  }
  for (const visit of clone.town.pendingVisits) stripPerson(visit.person);
  return clone;
}

/**
 * Removes the living-rival state added after the local-downturns milestone:
 * the town's `rival` record, `log` and `rivalCurrentAccountFeePence`, and
 * every account's `lastPartMoveDay`. Castlegate's rolls draw only from its
 * own stream, so a town where the society never moved must hash exactly as
 * it did before once these are stripped.
 */
export function stripRivalState(world: World): World {
  const clone = structuredClone(world);
  delete (clone.town as unknown as Record<string, unknown>)['rival'];
  delete (clone.town as unknown as Record<string, unknown>)['log'];
  delete (clone.town as unknown as Record<string, unknown>)['rivalCurrentAccountFeePence'];
  for (const account of clone.savingsAccounts) {
    delete (account as unknown as Record<string, unknown>)['lastPartMoveDay'];
  }
  return clone;
}

/**
 * Removes the bank-run state added after the emergency-lender milestone: the
 * world's `bankRun` record and the two closing-queue peak figures. A bank
 * that never made news and never saw a queue must hash exactly as it did
 * before once these are stripped — but only with the run rules themselves
 * switched off (see the attribution tests), since news and queues now move
 * trust for any bank they touch.
 */
export function stripBankRunState(world: World): World {
  const clone = stripRivalState(stripLivelihoodState(world));
  delete (clone as unknown as Record<string, unknown>)['bankRun'];
  delete (clone as unknown as Record<string, unknown>)['closingQueuePeaksToday'];
  delete (clone as unknown as Record<string, unknown>)['closingQueuePeakYesterday'];
  return clone;
}

/**
 * Removes all state added after the regulator-choice milestone so a world
 * hashes exactly as it did before: the emergency lender's state (see above),
 * the world's `insolvency` record, and each staff member's `unpaidDays`. A
 * world that never became insolvent, never missed a wage and never borrowed
 * must reproduce the old pins once these are stripped.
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
