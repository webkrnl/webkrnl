/**
 * @fileoverview
 * @summary The conformance suite of `@webkrnl/branding`: the rules `BRD` of Translation and the Design System.
 * @description The rules, their sources and their procedures are in `docs/CONFORMANCE.md`.
 * Each feature of Branding has its rules in a folder of its own.
 * @author MathAid
 */
import { runConformanceRules, type IConformanceReport } from '@webkrnl/core/conformance';

import { BRANDING_CONFORMANCE_SUITE } from './conformance.const';
import type { IBrandingConformanceOptions } from './conformance.types';
import { designSystemRules } from './design-system';
import { translationRules } from './translation';

/**
 * @summary Runs the rules of Branding (`BRD`): Translation and the Design System.
 *
 * @description
 * The suite checks the build of `@webkrnl/branding` that it ships in, so a fork runs it to check its changes.
 * It boots Branding many times, with small stand-ins for Settings, Storage, Device, Network, the root element and the
 * media queries. It does not change the page. In a browser, Translation compiles the catalogs in its worker.
 *
 * @example
 * Example 1: In a test
 * ```ts
 * const report = await runBrandingConformance();
 * expect(report.results.filter((r) => r.outcome === 'fail')).toEqual([]);
 * ```
 *
 * @example
 * Example 2: The rules of the messages
 * ```ts
 * const report = await runBrandingConformance({ only: ['BRD-03', 'BRD-04', 'BRD-05', 'BRD-06'] });
 * console.table(report.results.map(({ id, outcome, detail }) => ({ id, outcome, detail })));
 * ```
 *
 * @param {IBrandingConformanceOptions} [options] Which rules to run, and the time limit of each one.
 * @returns {Promise<IConformanceReport>} The report, one result for each rule.
 * @public
 */
export function runBrandingConformance(
  options: IBrandingConformanceOptions = {},
): Promise<IConformanceReport> {
  return runConformanceRules(
    BRANDING_CONFORMANCE_SUITE,
    [...translationRules(), ...designSystemRules()],
    options,
  );
}
