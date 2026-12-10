import {
  ADVERSE_SELECTION_BASE_BPS,
  ADVERSE_SELECTION_SPAN_BPS,
  BORROWER_RATE_THRESHOLD_MIN_BPS,
  BORROWER_RATE_THRESHOLD_SPAN_BPS,
} from './constants.js';

/**
 * Fixed-point adverse-selection multiplier for a population borrower, in
 * ten-thousandths: 6,700 at the bottom of the raw rate-tolerance range,
 * 10,000 at its centre and 13,300 at the top. The input is the raw threshold
 * before the creditworthiness shift. Integer inputs, integer scaling and one
 * rounding keep the result deterministic; with the current constants every
 * reachable integer threshold lands exactly on an integer factor.
 */
export function toleranceDefaultFactorBps(drawnRateThresholdBps: number): number {
  const thresholdOffsetBps = drawnRateThresholdBps - BORROWER_RATE_THRESHOLD_MIN_BPS;
  return (
    ADVERSE_SELECTION_BASE_BPS +
    Math.round((ADVERSE_SELECTION_SPAN_BPS * thresholdOffsetBps) / BORROWER_RATE_THRESHOLD_SPAN_BPS)
  );
}
