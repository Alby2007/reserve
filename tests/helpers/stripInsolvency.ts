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
 * Removes the bank-run state added after the emergency-lender milestone: the
 * world's `bankRun` record and the two withdrawal-queue peak figures. A bank
 * that never made news and never saw a queue must hash exactly as it did
 * before once these are stripped — but only with the run rules themselves
 * switched off (see the attribution tests), since news and queues now move
 * trust for any bank they touch.
 */
export function stripBankRunState(world: World): World {
  const clone = structuredClone(world);
  delete (clone as unknown as Record<string, unknown>)['bankRun'];
  delete (clone as unknown as Record<string, unknown>)['withdrawalQueuePeaksToday'];
  delete (clone as unknown as Record<string, unknown>)['withdrawalQueuePeakYesterday'];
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
