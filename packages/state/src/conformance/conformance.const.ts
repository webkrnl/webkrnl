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

/**
 * The limit of a wait in a rule with two tabs, in milliseconds. The tabs take turns on one lock for each request, and
 * a slow computer needs more than the usual limit. The limit of the rule itself still counts.
 */
export const TWO_TABS_WAIT_MS = 15_000;
