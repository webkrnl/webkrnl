/**
 * @fileoverview
 * @module @webkrnl/branding/conformance
 * @summary `@webkrnl/branding/conformance`: the suite that checks the rules `BRD` of `docs/CONFORMANCE.md`.
 * @description `runBrandingConformance` checks a build or a fork of `@webkrnl/branding`.
 * It returns a report with one result for each rule id.
 * @author MathAid
 */
export { runBrandingConformance } from './conformance';
export { BRANDING_CONFORMANCE_SUITE } from './conformance.const';
export type { IBrandingConformanceOptions } from './conformance.types';
