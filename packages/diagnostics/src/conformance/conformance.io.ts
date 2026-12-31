/**
 * @fileoverview
 * @summary The browser events that the conformance rules of `@webkrnl/diagnostics` need.
 * @author MathAid
 */
import { RuleSkippedError } from '@webkrnl/core/conformance';

/**
 * @summary Tells the page that it hides, as the browser does when the user leaves.
 * @returns {void}
 * @throws {RuleSkippedError} When the runtime has no page events, for example Node.
 * @internal
 */
export function hidePage(): void {
  if (typeof document === 'undefined' || typeof dispatchEvent !== 'function') {
    throw new RuleSkippedError('This runtime has no page that can hide.');
  }
  dispatchEvent(new Event('pagehide'));
}
