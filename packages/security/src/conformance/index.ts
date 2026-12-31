/**
 * @fileoverview
 * @module @webkrnl/security/conformance
 * @summary `@webkrnl/security/conformance`: the suite that checks Security against the rules `SEC` of `docs/CONFORMANCE.md`.
 * @description A team that did not write WebKrnl runs the suite to check a build or a fork of `@webkrnl/security`. It returns a report with one result for each rule id.
 * @author MathAid
 */
export { runSecurityConformance } from './conformance';
export { SECURITY_CONFORMANCE_SUITE } from './conformance.const';
export type { ISecurityConformanceOptions } from './conformance.types';
