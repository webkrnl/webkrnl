/**
 * @fileoverview
 * @summary The constants of the conformance suite of `@webkrnl/diagnostics`.
 * @author MathAid
 */

/**
 * @summary The name of the suite in its report.
 * @example
 * Example 1
 * ```ts
 * (await runDiagnosticsConformance()).suite === DIAGNOSTICS_CONFORMANCE_SUITE; // true
 * ```
 * @public
 */
export const DIAGNOSTICS_CONFORMANCE_SUITE = 'diagnostics';

/** The address of the stand-in for the analytics server. */
export const CONFORMANCE_ENDPOINT = 'https://t.conformance.test/batch';

/** A time that is longer than each rule, so nothing goes out by the interval. */
export const NO_INTERVAL_MS = 3_600_000;
