/**
 * @fileoverview
 * @module @webkrnl/diagnostics
 * @summary The public API of `@webkrnl/diagnostics`.
 * @description
 * Re-exports the Analytics feature ({@linkcode createAnalytics}), its
 * helpers, validators, errors and types.
 *
 * ```text
 *   @webkrnl/diagnostics
 *   +-- createAnalytics       the subsystem: id 'analytics', featurized, Tab scope, requires Consent
 *   +-- summarize, createBatch
 *   +-- isAnalyticsEvent, isAnalyticsBatch, assertAnalyticsOptions
 *   +-- AnalyticsOptionsError, AnalyticsSendError
 *   +-- ANALYTICS_ID, ANALYTICS_OUTBOX, the DEFAULT_* options
 *   +-- types                 IAnalyticsControl, IAnalyticsData, IAnalyticsBatch, IAnalyticsEvent,
 *                             IAnalyticsOptions, IHistogramSummary
 *   ```
 *
 * @example
 * Registering it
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
 *     createSecurity(), // Analytics needs Consent
 *     createDiagnostics({ analytics: { endpoint: '/t/batch' } }),
 *   ],
 *   { router: transport.router },
 * );
 * ```
 *
 * @example
 * Recording
 * ```ts
 * kernel.unit<IAnalyticsControl>('diagnostics/analytics').control!.commands.track('search', { results: 12 });
 * ```
 *
 * @author MathAid
 */

export { createAnalytics } from './analytics';
export {
  ANALYTICS_ID,
  ANALYTICS_OUTBOX,
  DEFAULT_BATCH_SIZE,
  DEFAULT_FLUSH_INTERVAL_MS,
  DEFAULT_MAX_HISTOGRAM_VALUES,
  DEFAULT_MAX_STORED,
  DEFAULT_PROFILER_OPTIONS,
  DEFAULT_SAMPLE_RATE,
  DEFAULT_SEND_TIMEOUT_MS,
  EMPTY_HISTOGRAM_SUMMARY,
  PROFILE_EVENT,
  PROFILER_ID,
} from './analytics.const';
export {
  AnalyticsOptionsError,
  AnalyticsSendError,
  AnalyticsSendTimeoutError,
  AnalyticsValueError,
  ProfilerBlockedError,
} from './analytics.error';
export {
  assertAnalyticsOptions,
  isAnalyticsBatch,
  isAnalyticsEvent,
  isHistogramSummary,
  assertHistogramSummary,
  assertAnalyticsEvent,
  assertAnalyticsBatch,
} from './analytics.schema';
export type {
  IAnalyticsBatch,
  IAnalyticsControl,
  IAnalyticsData,
  IAnalyticsEvent,
  IAnalyticsOptions,
  IHistogramSummary,
  IProfiledFunction,
  IProfileRecording,
  IProfilerControl,
  IProfilerData,
  IProfilerOptions,
  IProfileSummary,
  IProfileTrace,
} from './analytics.types';
export { createProfiler, summarizeProfile } from './profiler';
export {
  createBatch,
  summarize,
  createHistogramSummary,
  createAnalyticsEvent,
} from './analytics.utils';
