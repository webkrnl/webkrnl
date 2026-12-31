/**
 * @fileoverview
 * @summary The errors of the Analytics feature.
 * @author MathAid
 */

/**
 * @summary Thrown by {@linkcode createAnalytics} for options that cannot work.
 * @description It extends `RangeError`, so code that catches a `RangeError` still works.
 * @example
 * Example 1: No endpoint and no send function
 * ```ts
 * createAnalytics({}); // throws AnalyticsOptionsError
 * ```
 * @example
 * Example 2: A sample rate outside 0 to 1
 * ```ts
 * createAnalytics({ endpoint: '/t', sampleRate: 2 }); // throws AnalyticsOptionsError
 * ```
 * @public
 */
export class AnalyticsOptionsError extends RangeError {
  /**
   * @summary The name of the error class: `'AnalyticsOptionsError'`.
   */
  override readonly name = 'AnalyticsOptionsError';
}

/**
 * @summary One send took longer than the time limit.
 * @description The batch stays in the outbox, and Analytics sends it again later with the same id.
 * @example
 * Example 1: The message in the state
 * ```ts
 * views.state.getSnapshot().lastError; // 'The batch was not sent within 30000 ms.'
 * ```
 * @public
 */
export class AnalyticsSendTimeoutError extends Error {
  /**
   * @summary The name of the error: `AnalyticsSendTimeoutError`.
   */
  override readonly name = 'AnalyticsSendTimeoutError';

  /**
   * @summary Makes the error.
   * @param {number} timeoutMs The time limit.
   */
  constructor(timeoutMs: number) {
    super(`The batch was not sent within ${timeoutMs} ms.`);
  }
}

/**
 * @summary A metric that is not a finite number. Analytics reports it and leaves it out.
 * @example
 * Example 1: A division by zero
 * ```ts
 * analytics.commands.gauge('ratio', 0 / 0); // reported, not collected
 * ```
 * @public
 */
export class AnalyticsValueError extends RangeError {
  /**
   * @summary The name of the error: `AnalyticsValueError`.
   */
  override readonly name = 'AnalyticsValueError';

  /**
   * @summary Makes the error.
   * @param {string} metric The name of the metric.
   * @param {unknown} value The value.
   */
  constructor(metric: string, value: unknown) {
    super(`The metric "${metric}" needs a finite number, not ${String(value)}.`);
  }
}

/**
 * @summary Thrown when the analytics endpoint answers with an error status.
 * @description The batch stays in the outbox, and Analytics sends it again later.
 * @example
 * Example 1: The message in the state
 * ```ts
 * views.state.getSnapshot().lastError; // 'The analytics endpoint answered 503.'
 * ```
 * @public
 */
export class AnalyticsSendError extends Error {
  /**
   * @summary The name of the error class: `'AnalyticsSendError'`.
   */
  override readonly name = 'AnalyticsSendError';

  /**
   * @summary The HTTP status of the answer, for example `503`.
   */
  readonly status: number;

  /**
   * @summary Creates the error for one HTTP status.
   * @param {number} status The HTTP status of the answer.
   */
  constructor(status: number) {
    super(`The analytics endpoint answered ${status}.`);
    this.status = status;
  }
}

/**
 * @summary Reported when the browser refuses to start a profile.
 * @description
 * The page needs the header `Document-Policy: js-profiling`. The profiler
 * reports this one time, and does not try again on this page. The error of the browser is in `cause`.
 * @example
 * Example 1: Finding the problem in the errors of the kernel
 * ```ts
 * new Kernel(units, { onError: (error) => console.log(error instanceof ProfilerBlockedError) });
 * ```
 * @public
 */
export class ProfilerBlockedError extends Error {
  /**
   * @summary The name of the error class: `'ProfilerBlockedError'`.
   */
  override readonly name = 'ProfilerBlockedError';

  /**
   * @summary Makes the error.
   * @param {unknown} cause The error of the browser.
   */
  constructor(cause: unknown) {
    super(
      'The browser refused to start a profile. Send the page with the header "Document-Policy: js-profiling".',
      { cause },
    );
  }
}
