/**
 * @fileoverview
 * @summary The conformance suite of `@webkrnl/diagnostics`: the rules `DGN` of the Logger and Analytics.
 * @description The rules, their sources and their procedures are in `docs/CONFORMANCE.md`.
 * Each feature of Diagnostics has its rules in a folder of its own.
 * @author MathAid
 */
import { runConformanceRules, type IConformanceReport } from '@webkrnl/core/conformance';

import { analyticsRules } from './analytics';
import { DIAGNOSTICS_CONFORMANCE_SUITE } from './conformance.const';
import type { IDiagnosticsConformanceOptions } from './conformance.types';
import { loggerRules } from './logger';

/**
 * @summary Runs the rules of Diagnostics (`DGN`): the Logger and Analytics.
 *
 * @description
 * The suite checks the build of `@webkrnl/diagnostics` that it ships in, so a fork runs it to check its changes.
 * It boots Diagnostics many times, with small stand-ins for Consent, Storage, the Queue and the server. One rule
 * needs a page that can hide, so it reports `skip` in Node. In a browser it sends the event `pagehide` to the
 * page, so run the suite in a page of its own.
 *
 * @example
 * Example 1: In a test
 * ```ts
 * const report = await runDiagnosticsConformance();
 * expect(report.results.filter((r) => r.outcome === 'fail')).toEqual([]);
 * ```
 *
 * @example
 * Example 2: The rules of consent and of the sign-out
 * ```ts
 * const report = await runDiagnosticsConformance({ only: ['DGN-09', 'DGN-11', 'DGN-12', 'DGN-24'] });
 * console.table(report.results.map(({ id, outcome, detail }) => ({ id, outcome, detail })));
 * ```
 *
 * @param {IDiagnosticsConformanceOptions} [options] Which rules to run, and the time limit of each one.
 * @returns {Promise<IConformanceReport>} The report, one result for each rule.
 * @public
 */
export function runDiagnosticsConformance(
  options: IDiagnosticsConformanceOptions = {},
): Promise<IConformanceReport> {
  return runConformanceRules(
    DIAGNOSTICS_CONFORMANCE_SUITE,
    [...loggerRules(), ...analyticsRules()],
    options,
  );
}
