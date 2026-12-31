/**
 * @fileoverview
 * @summary The conformance suite of `@webkrnl/transport`: the rules `TRN` of the Queue, the Notification Center, the hub, Network and Realtime.
 * @description The rules, their sources and their procedures are in `docs/CONFORMANCE.md`.
 * Each feature of Transport has its rules in a folder of its own. The rules of a realtime server are in the
 * wire runner, `runConformance`.
 * @author MathAid
 */
import { runConformanceRules, type IConformanceReport } from '@webkrnl/core/conformance';

import { TRANSPORT_CONFORMANCE_SUITE } from './conformance.const';
import type { ITransportConformanceOptions } from './conformance.types';
import { hubRules } from './hub';
import { networkRules } from './network';
import { notificationRules } from './notification';
import { queueRules } from './queue';
import { realtimeRules } from './realtime';

/**
 * @summary Runs the rules of Transport (`TRN`): the Queue, the Notification Center, the hub, Network and Realtime.
 *
 * @description
 * The suite checks the build of `@webkrnl/transport` that it ships in, so a fork runs it to check its changes.
 * It boots Transport many times, with small stand-ins for Device, Storage, the hub page and the server. It needs
 * no browser, no server and no network. To check a realtime server, use `runConformance`, which has the rules
 * `TRN-42` to `TRN-48`.
 *
 * @example
 * Example 1: In a test
 * ```ts
 * const report = await runTransportConformance();
 * expect(report.results.filter((r) => r.outcome === 'fail')).toEqual([]);
 * ```
 *
 * @example
 * Example 2: The rules of one feature
 * ```ts
 * const report = await runTransportConformance({ only: ['TRN-25', 'TRN-26', 'TRN-27'] });
 * console.table(report.results.map(({ id, outcome, detail }) => ({ id, outcome, detail })));
 * ```
 *
 * @param {ITransportConformanceOptions} [options] Which rules to run, and the time limit of each one.
 * @returns {Promise<IConformanceReport>} The report, one result for each rule.
 * @public
 */
export function runTransportConformance(
  options: ITransportConformanceOptions = {},
): Promise<IConformanceReport> {
  return runConformanceRules(
    TRANSPORT_CONFORMANCE_SUITE,
    [...queueRules(), ...notificationRules(), ...hubRules(), ...networkRules(), ...realtimeRules()],
    options,
  );
}
