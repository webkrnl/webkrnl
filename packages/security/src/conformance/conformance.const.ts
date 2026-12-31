/**
 * @fileoverview
 * @summary The constants of the conformance suite of `@webkrnl/security`.
 * @author MathAid
 */

/**
 * @summary The name of the suite in its report.
 * @example
 * Example 1
 * ```ts
 * (await runSecurityConformance()).suite === SECURITY_CONFORMANCE_SUITE; // true
 * ```
 * @public
 */
export const SECURITY_CONFORMANCE_SUITE = 'security';

/** The origin of the server that the rules of Auth protect. */
export const CONFORMANCE_ORIGIN = 'https://api.conformance.test';
