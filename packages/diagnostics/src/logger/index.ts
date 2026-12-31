/**
 * @fileoverview
 * @module @webkrnl/diagnostics
 * @summary The public API of `@webkrnl/diagnostics`.
 * @description
 * Re-exports the Logger feature ({@linkcode createLogger}), its entry
 * formatter, and the sanitizer it runs on every context.
 *
 * ```text
 *   @webkrnl/diagnostics
 *   +-- createLogger      the subsystem: id 'logger', featurized, Tab scope
 *   +-- formatEntry       one entry as a line of text
 *   +-- LEVEL_RANK        DEBUG < INFO < WARN < ERROR < FATAL
 *   +-- sanitize          redacts secrets, describes values that cannot be cloned
 *   +-- types             ILogEntry, ILogOptions, ILogQuery, ITraceRecord, ITrace, ILoggerControl, ...
 *   ```
 *
 * @example
 * Registering the Logger
 * ```ts
 * import { createDiagnostics } from '@webkrnl/diagnostics';
 * import { createSecurity } from '@webkrnl/security';
 * import { createState } from '@webkrnl/state';
 * import { createTransport } from '@webkrnl/transport';
 *
 * const transport = createTransport();
 * const kernel = new Kernel(
 *   [
 *     createState(),
 *     transport.subsystem,
 *     createSecurity(), // Settings needs Consent
 *     createDiagnostics({ logger: { console: 'WARN' } }),
 *     ...subsystems,
 *   ],
 *   { router: transport.router },
 * );
 * ```
 *
 * @example
 * Reading a trace
 * ```ts
 * import type { ILoggerControl } from '@webkrnl/diagnostics';
 *
 * const { commands } = kernel.unit<ILoggerControl>('diagnostics/logger').control!;
 * commands.trace(traceId);
 * ```
 *
 * @author MathAid
 */

export {
  BROWSER_REPORT_TYPES,
  BROWSER_SOURCE,
  DEFAULT_MAX_REPORTS,
  DEFAULT_SENSITIVE_PATTERNS,
  LEVEL_RANK,
  LOGGER_ID,
  LOG_COLLECTION,
  REDACTED,
} from './logger.const';
export { createLogger, formatEntry } from './logger';
export type {
  IBrowserReport,
  IBrowserReportOptions,
  ILogEntry,
  ILogOptions,
  ILogQuery,
  ILogStorage,
  ILoggerControl,
  ILoggerData,
  ILoggerOptions,
  IObservedPacket,
  ISanitizeOptions,
  IStoredLog,
  ITrace,
  ITraceRecord,
  ITrailSource,
  TBrowserReportSource,
  TBrowserReportType,
  TExportFormat,
  TTraceKind,
} from './logger.types';
export { sanitize } from './sanitize';
export {
  isExportFormat,
  isTraceKind,
  isLogEntry,
  assertLogEntry,
  isTraceRecord,
  assertTraceRecord,
} from './logger.schema';
export { createLogEntry, createTraceRecord } from './logger.utils';
