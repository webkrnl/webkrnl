/**
 * @fileoverview
 * @summary The conformance suite of `@webkrnl/state`: the rules `STA` of Device, Settings, Storage and Sync.
 * @description The rules, their sources and their procedures are in `docs/CONFORMANCE.md`.
 * Each feature of State has its rules in a folder of its own.
 * @author MathAid
 */
import { runConformanceRules, type IConformanceReport } from '@webkrnl/core/conformance';

import { STATE_CONFORMANCE_SUITE } from './conformance.const';
import type { IStateConformanceOptions } from './conformance.types';
import { deviceRules } from './device';
import { settingsRules } from './settings';
import { storageRules } from './storage';
import { syncRules } from './sync';

/**
 * @summary Runs the rules of State (`STA`): Device, Settings, Storage and Sync.
 *
 * @description
 * The suite checks the build of `@webkrnl/state` that it ships in, so a fork runs it to check its changes.
 * It boots State many times, with small stand-ins for Consent, Auth and Network. It needs no browser: a rule
 * that needs an API that the runtime does not have reports `skip`. In a browser each rule uses a database of
 * its own, and removes it at the end.
 *
 * @example
 * Example 1: In a test
 * ```ts
 * const report = await runStateConformance();
 * expect(report.results.filter((r) => r.outcome === 'fail')).toEqual([]);
 * ```
 *
 * @example
 * Example 2: The rules of Storage on one backend
 * ```ts
 * const report = await runStateConformance({ storage: { backends: ['opfs'] } });
 * console.table(report.results.map(({ id, outcome, detail }) => ({ id, outcome, detail })));
 * ```
 *
 * @param {IStateConformanceOptions} [options] Which rules to run, the time limit of each one, and the backends of Storage.
 * @returns {Promise<IConformanceReport>} The report, one result for each rule.
 * @public
 */
export function runStateConformance(
  options: IStateConformanceOptions = {},
): Promise<IConformanceReport> {
  return runConformanceRules(
    STATE_CONFORMANCE_SUITE,
    [...deviceRules(), ...settingsRules(), ...storageRules(options), ...syncRules(options)],
    options,
  );
}
