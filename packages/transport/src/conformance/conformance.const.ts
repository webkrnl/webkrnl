/**
 * @fileoverview
 * @summary The constants of the conformance suite of `@webkrnl/transport`.
 * @author MathAid
 */

/**
 * @summary The name of the suite in its report.
 * @example
 * Example 1
 * ```ts
 * (await runTransportConformance()).suite === TRANSPORT_CONFORMANCE_SUITE; // true
 * ```
 * @public
 */
export const TRANSPORT_CONFORMANCE_SUITE = 'transport';

/** The origin of the stand-in for the server. */
export const CONFORMANCE_ORIGIN = 'https://api.conformance.test';

/** The address of the stand-in for the realtime server. */
export const CONFORMANCE_SOCKET = 'wss://api.conformance.test/realtime';

/** The id of the unit that sends the packets of a rule. */
export const SENDER_ID = 'sender';
