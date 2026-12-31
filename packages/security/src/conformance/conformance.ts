/**
 * @fileoverview
 * @summary The conformance suite of `@webkrnl/security`: the rules `SEC` of Crypto, Consent and Auth.
 * @description The rules, their sources and their procedures are in `docs/CONFORMANCE.md`.
 * Each feature of Security has its rules in a folder of its own.
 * @author MathAid
 */
import { runConformanceRules, type IConformanceReport } from '@webkrnl/core/conformance';

import { authRules } from './auth';
import { SECURITY_CONFORMANCE_SUITE } from './conformance.const';
import type { ISecurityConformanceOptions } from './conformance.types';
import { consentRules } from './consent';
import { cryptoRules } from './crypto';

/**
 * @summary Runs the rules of Security (`SEC`): Crypto, Consent and Auth.
 *
 * @description
 * The suite checks the build of `@webkrnl/security` that it ships in, so a fork runs it to check its changes.
 * It boots Security many times, with small stand-ins for Storage, Network and the hub. It needs no browser and
 * no server: a rule that needs an API that the runtime does not have reports `skip`. Each rule uses a key
 * database of its own, and removes it at the end.
 *
 * @example
 * Example 1: In a test
 * ```ts
 * const report = await runSecurityConformance();
 * expect(report.results.filter((r) => r.outcome === 'fail')).toEqual([]);
 * ```
 *
 * @example
 * Example 2: The rules with Crypto in a worker
 * ```ts
 * const report = await runSecurityConformance({ crypto: { hosts: ['dedicated', 'virtual'] } });
 * console.table(report.results.map(({ id, outcome, detail }) => ({ id, outcome, detail })));
 * ```
 *
 * @param {ISecurityConformanceOptions} [options] Which rules to run, the time limit of each one, and the hosts of Crypto.
 * @returns {Promise<IConformanceReport>} The report, one result for each rule.
 * @public
 */
export function runSecurityConformance(
  options: ISecurityConformanceOptions = {},
): Promise<IConformanceReport> {
  return runConformanceRules(
    SECURITY_CONFORMANCE_SUITE,
    [...cryptoRules(options), ...consentRules(), ...authRules()],
    options,
  );
}
