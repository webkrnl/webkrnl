/**
 * @fileoverview
 * @summary The constants of the test helpers.
 * @author MathAid
 */

/**
 * @summary The worker handshake timeout of {@linkcode createTestPlatform}, in milliseconds.
 *
 * @description
 * The production default is 5000. During a full run of the browser tests, the
 * dev server can take longer for the first transform of a worker module. The
 * runner then goes to the virtual host. This longer timeout keeps a slow first
 * load from looking like a failover. A test that checks the `handshake-timeout`
 * failover sets a short `handshakeTimeoutMs` on its processor definition, which
 * has precedence.
 *
 * @example
 * Example 1: Using it for a runner outside the test platform
 * ```ts
 * new ProcessorRunner(def, { handshakeTimeoutMs: TEST_HANDSHAKE_TIMEOUT_MS });
 * ```
 *
 * @public
 */
export const TEST_HANDSHAKE_TIMEOUT_MS = 30_000;
