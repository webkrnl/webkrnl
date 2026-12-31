/**
 * @fileoverview
 * @summary Makes a log entry from a report of the browser.
 * @description
 *
 * ```text
 *   ReportingObserver ------------+
 *   'securitypolicyviolation' ----+--> describeReport --> key seen before, or too many --> nothing
 *                                                     \-> new --> one log entry
 *   ```
 *
 * The functions here read no browser API, so they work in every runtime.
 *
 * @example
 * From a report to the text of an entry
 * ```ts
 * describeReport({
 *   type: 'deprecation',
 *   url: 'https://shop.example/',
 *   body: { id: 'OldApi', message: 'OldApi is deprecated.' },
 * })?.message; // 'Deprecated: OldApi is deprecated.'
 * ```
 *
 * @author MathAid
 */

import { LOG_LEVEL } from '@webkrnl/core';

import type { IBrowserReport, IReportEntry } from '../logger.types';

/**
 * @summary Removes the parts of a URL that can hold data of the user.
 * @description
 * The result has no query, no hash, no user name and no password. A `data:` or
 * `blob:` URL keeps only its scheme. A text that is not a URL, such as
 * `inline` or `eval` in a CSP report, stays as it is.
 *
 * @example
 * Example 1: A token in the query
 * ```ts
 * cleanUrl('https://api.example/me?token=1#top'); // 'https://api.example/me'
 * ```
 *
 * @example
 * Example 2: Not a URL
 * ```ts
 * cleanUrl('inline'); // 'inline'
 * ```
 *
 * @param {string} value The URL.
 * @returns {string} The URL without these parts.
 *
 * @internal
 */
export function cleanUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return value;
  }
  if (url.protocol === 'data:' || url.protocol === 'blob:') return url.protocol;
  url.username = '';
  url.password = '';
  url.search = '';
  url.hash = '';
  return url.href;
}

/**
 * @summary Makes the text, the level and the key of the entry for a browser report.
 * @description
 * The key has no line number, because the two sources of a CSP violation give
 * different ones. The result is `null` for a report that a browser extension
 * caused: the application cannot change it.
 *
 * @example
 * Example 1: A blocked image
 * ```ts
 * describeReport(report)?.message; // 'CSP (img-src) blocked https://ads.example/a.png'
 * ```
 *
 * @example
 * Example 2: A report-only policy is a warning
 * ```ts
 * describeReport({ ...report, body: { ...report.body, disposition: 'report' } })?.level; // 'WARN'
 * ```
 *
 * @param {IBrowserReport} report The report.
 * @returns {IReportEntry | null} The entry, or `null` when the report is not for the application.
 *
 * @internal
 */
export function describeReport(report: IBrowserReport): IReportEntry | null {
  const { type, body } = report;
  const text = (name: string): string | undefined => {
    const value = body[name];
    return typeof value === 'string' && value !== '' ? value : undefined;
  };
  const url = (name: string) => {
    const value = text(name);
    return value === undefined ? undefined : cleanUrl(value);
  };
  const line = (name: string) => (typeof body[name] === 'number' && body[name]) || undefined;

  const blocked = url('blockedURL');
  const source = url('sourceFile');
  if ([blocked, source].some((value) => /^[a-z-]+-extension:/.test(value ?? ''))) return null;

  const rule = text('effectiveDirective') ?? text('featureId') ?? text('id') ?? text('destination');
  const detail = text('message');
  // A policy that only reports did not block the action.
  const reportOnly = text('disposition') === 'report' || body.reportOnly === true;
  const enforced = text('disposition') === 'enforce' || type === 'integrity-violation';
  const verb = reportOnly ? 'would block' : 'blocked';
  const named = rule ? ` (${rule})` : '';
  const messages: Readonly<Record<string, string>> = {
    'csp-violation': `CSP${named} ${verb} ${blocked ?? 'a resource'}`,
    'permissions-policy-violation': `Permissions policy${named} ${verb} a feature`,
    'integrity-violation': `Integrity policy${named} ${verb} ${blocked ?? 'a resource'}`,
    coep: `COEP${named} ${verb} ${blocked ?? 'a resource'}`,
    deprecation: `Deprecated: ${detail ?? rule ?? 'a feature'}`,
    intervention: `Intervention: ${detail ?? rule ?? 'the browser stopped an action'}`,
  };
  const message = Object.hasOwn(messages, type)
    ? messages[type]!
    : `Browser report ${type}${named}${detail ? `: ${detail}` : ''}`;

  const context = {
    page: cleanUrl(report.url),
    rule,
    blocked,
    source,
    line: line('lineNumber'),
    column: line('columnNumber'),
    disposition: text('disposition'),
  };
  return {
    key: JSON.stringify([type, message]),
    level: enforced && !reportOnly ? LOG_LEVEL.ERROR : LOG_LEVEL.WARN,
    message,
    context: Object.fromEntries(Object.entries(context).filter(([, value]) => value !== undefined)),
  };
}
