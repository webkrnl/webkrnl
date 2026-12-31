/**
 * @fileoverview
 * @module @webkrnl/transport/conformance
 * @summary `@webkrnl/transport/conformance`: the two suites that check the rules `TRN` of `docs/CONFORMANCE.md`.
 * @description
 * - `runTransportConformance` checks a build or a fork of `@webkrnl/transport`. It returns a
 *   report with one result for each rule id.
 * - `runConformance` checks a realtime server against the wire protocol.
 * @author MathAid
 */
export { runTransportConformance } from './conformance';
export { TRANSPORT_CONFORMANCE_SUITE } from './conformance.const';
export type { ITransportConformanceOptions } from './conformance.types';
export { runConformance, testEnvelope } from '../realtime/conformance';
export type { IConformanceOptions, IConformanceResult } from '../realtime/conformance';
