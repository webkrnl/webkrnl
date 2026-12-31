/**
 * @fileoverview
 * @module @webkrnl/state/conformance
 * @summary `@webkrnl/state/conformance`: the suite that checks State against the rules `STA` of `docs/CONFORMANCE.md`.
 * @description A team that did not write WebKrnl runs the suite to check a build or a fork of `@webkrnl/state`. It returns a report with one result for each rule id.
 * @author MathAid
 */
export { runStateConformance } from './conformance';
export { STATE_CONFORMANCE_SUITE } from './conformance.const';
export type { IStateConformanceOptions } from './conformance.types';
