/**
 * @fileoverview
 * @module @webkrnl/diagnostics/conformance
 * @summary `@webkrnl/diagnostics/conformance`: the suite that checks the rules `DGN` of `docs/CONFORMANCE.md`.
 * @description `runDiagnosticsConformance` checks a build or a fork of `@webkrnl/diagnostics`.
 * It returns a report with one result for each rule id.
 * @author MathAid
 */
export { runDiagnosticsConformance } from './conformance';
export { DIAGNOSTICS_CONFORMANCE_SUITE } from './conformance.const';
export type { IDiagnosticsConformanceOptions } from './conformance.types';
