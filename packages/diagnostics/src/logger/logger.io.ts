/**
 * @fileoverview
 * @summary The reports of the browser, for the Logger.
 * @description
 * Only this file of the Logger reads the browser. The console mirror is not a
 * read, and it is in `logger.ts`.
 * @author MathAid
 */

import type { IBrowserReport, TBrowserReportSource } from './logger.types';

/** The type that has a second source: the event `securitypolicyviolation`. */
const CSP_VIOLATION = 'csp-violation';

/**
 * @summary Creates the source that reads the reports of the browser.
 * @description
 * The source uses `ReportingObserver`, and also the event
 * `securitypolicyviolation`, because the observer of an older browser has no
 * CSP violations. So one violation can come two times. Without both APIs, the
 * source gives nothing.
 *
 * @example
 * Example 1: The browser
 * ```ts
 * const stop = createBrowserReports()(console.log, { types: ['deprecation'], buffered: true });
 * ```
 *
 * @example
 * Example 2: Another global object, in a test
 * ```ts
 * createBrowserReports(fakeWindow);
 * ```
 *
 * @param {typeof globalThis} [scope] The global object. The default is `globalThis`.
 * @returns {TBrowserReportSource} The source.
 *
 * @internal
 */
export function createBrowserReports(scope: typeof globalThis = globalThis): TBrowserReportSource {
  return (onReport, options) => {
    const stops: Array<() => void> = [];
    const Observer = (scope as Partial<typeof globalThis>).ReportingObserver;
    if (typeof Observer === 'function') {
      const observer = new Observer(
        (reports) => {
          for (const { type = '', url = '', body } of reports) {
            // The fields of a body are getters of its class, so this is not a copy.
            onReport({ type, url, body: (body ?? {}) as unknown as IBrowserReport['body'] });
          }
        },
        { types: [...options.types], buffered: options.buffered },
      );
      observer.observe();
      stops.push(() => observer.disconnect());
    }
    if (options.types.includes(CSP_VIOLATION) && typeof scope.addEventListener === 'function') {
      const onViolation = (event: Event) => {
        const violation = event as SecurityPolicyViolationEvent;
        onReport({
          type: CSP_VIOLATION,
          url: violation.documentURI,
          body: {
            blockedURL: violation.blockedURI,
            effectiveDirective: violation.effectiveDirective,
            disposition: violation.disposition,
            sourceFile: violation.sourceFile,
            lineNumber: violation.lineNumber,
            columnNumber: violation.columnNumber,
          },
        });
      };
      scope.addEventListener('securitypolicyviolation', onViolation);
      stops.push(() => scope.removeEventListener('securitypolicyviolation', onViolation));
    }
    return () => {
      for (const stop of stops) stop();
    };
  };
}
