/**
 * @fileoverview
 * @summary The constants of the conformance suite of `@webkrnl/state`.
 * @author MathAid
 */

/**
 * @summary The name of the suite in its report.
 * @example
 * Example 1
 * ```ts
 * (await runStateConformance()).suite === STATE_CONFORMANCE_SUITE; // true
 * ```
 * @public
 */
export const STATE_CONFORMANCE_SUITE = 'state';

/** The domain of the storage keys that the suite writes. */
export const CONFORMANCE_DOMAIN = 'conformance';
