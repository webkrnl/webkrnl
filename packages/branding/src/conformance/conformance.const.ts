/**
 * @fileoverview
 * @summary The constants of the conformance suite of `@webkrnl/branding`.
 * @author MathAid
 */

/**
 * @summary The name of the suite in its report.
 * @example
 * Example 1
 * ```ts
 * (await runBrandingConformance()).suite === BRANDING_CONFORMANCE_SUITE; // true
 * ```
 * @public
 */
export const BRANDING_CONFORMANCE_SUITE = 'branding';

/** The address of the catalogs on the stand-in for the server. */
export const CONFORMANCE_CATALOGS = 'https://i18n.conformance.test/{locale}/{namespace}.json';
