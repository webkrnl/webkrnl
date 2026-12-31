/**
 * @fileoverview
 * @summary The constants of the Analytics feature: its ids and the defaults of its options.
 * @author MathAid
 */

/**
 * @summary The id the Analytics feature registers under.
 * @constant {'analytics'}
 * @public
 */
export const ANALYTICS_ID = 'analytics';

/**
 * @summary The Storage collection where batches wait while they cannot be sent.
 * @constant {'analytics.outbox'}
 * @public
 */
export const ANALYTICS_OUTBOX = 'analytics.outbox';

/**
 * @summary The default number of events that makes a batch go out: 50.
 * @constant {50}
 * @public
 */
export const DEFAULT_BATCH_SIZE = 50;

/**
 * @summary The default time between batches: 30 000 ms.
 * @constant {30000}
 * @public
 */
export const DEFAULT_FLUSH_INTERVAL_MS = 30_000;

/**
 * @summary The default part of sessions that collect: 1 (every session).
 * @constant {1}
 * @public
 */
export const DEFAULT_SAMPLE_RATE = 1;

/**
 * @summary The default largest number of batches that wait to be sent: 100.
 * @constant {100}
 * @public
 */
export const DEFAULT_MAX_STORED = 100;

/**
 * @summary The default largest number of values of one histogram in one batch: 1000.
 * @constant {1000}
 * @public
 */
export const DEFAULT_MAX_HISTOGRAM_VALUES = 1000;

/**
 * @summary The longest time for one send, in milliseconds.
 * @constant {30000}
 * @internal
 */
export const DEFAULT_SEND_TIMEOUT_MS = 30_000;

/**
 * @summary The depth up to which the properties of an event are copied.
 * @constant {20}
 * @internal
 */
export const MAX_PROPERTY_DEPTH = 20;

/**
 * @summary The HTTP status codes of a client error that can end by itself: a timeout, too early, too many requests.
 * @constant
 * @internal
 */
export const TRANSIENT_STATUSES: readonly number[] = Object.freeze([408, 425, 429]);

/**
 * @summary The summary of a histogram that has no values.
 * @constant
 * @public
 */
export const EMPTY_HISTOGRAM_SUMMARY = Object.freeze({
  count: 0,
  sum: 0,
  min: 0,
  max: 0,
  p50: 0,
  p90: 0,
  p99: 0,
});

/**
 * @summary The id of the Auth feature (`@webkrnl/security`).
 * @description `@webkrnl/diagnostics` does not depend on `@webkrnl/security`, so it keeps its own copy.
 * It must equal `AUTH_ID` of `@webkrnl/security`. A test in `@webkrnl/platform` checks this.
 * @constant
 * @internal
 */
export const AUTH_ID = 'security/auth';

/**
 * @summary The id of the Consent feature (`@webkrnl/security`).
 * @description `@webkrnl/diagnostics` does not depend on `@webkrnl/security`, so it keeps its own copy.
 * It must equal `CONSENT_ID` of `@webkrnl/security`. A test in `@webkrnl/platform` checks this.
 * @constant
 * @internal
 */
export const CONSENT_ID = 'security/consent';

/**
 * @summary The id of the Global State subsystem (`@webkrnl/state`).
 * @description `@webkrnl/diagnostics` does not depend on `@webkrnl/state`, so it keeps its own copy.
 * It must equal `DEVICE_ID` of `@webkrnl/state`. A test in `@webkrnl/platform` checks this.
 * @constant
 * @internal
 */
export const DEVICE_ID = 'state/device';

/**
 * @summary The id of the Network feature (`@webkrnl/transport`).
 * @description `@webkrnl/diagnostics` does not depend on `@webkrnl/transport`, so it keeps its own copy.
 * It must equal `NETWORK_ID` of `@webkrnl/transport`. A test in `@webkrnl/platform` checks this.
 * @constant
 * @internal
 */
export const NETWORK_ID = 'transport/network';

/**
 * @summary The id of the Settings feature (`@webkrnl/state`).
 * @description `@webkrnl/diagnostics` does not depend on `@webkrnl/state`, so it keeps its own copy.
 * It must equal `SETTINGS_ID` of `@webkrnl/state`. A test in `@webkrnl/platform` checks this.
 * @constant
 * @internal
 */
export const SETTINGS_ID = 'state/settings';

/**
 * @summary The id of the Storage feature (`@webkrnl/state`).
 * @description `@webkrnl/diagnostics` does not depend on `@webkrnl/state`, so it keeps its own copy.
 * It must equal `STORAGE_ID` of `@webkrnl/state`. A test in `@webkrnl/platform` checks this.
 * @constant
 * @internal
 */
export const STORAGE_ID = 'state/storage';

/**
 * @summary The id of the profiler, a feature of Analytics: `diagnostics/analytics/profiler`.
 * @constant {'profiler'}
 * @public
 */
export const PROFILER_ID = 'profiler';

/**
 * @summary The name of the Analytics event that has the result of a profile.
 * @constant {'profile'}
 * @public
 */
export const PROFILE_EVENT = 'profile';

/**
 * @summary The default options of the profiler.
 * @constant
 * @public
 */
export const DEFAULT_PROFILER_OPTIONS = Object.freeze({
  sampleRate: 1,
  sampleIntervalMs: 10,
  maxSamples: 1000,
  maxFunctions: 20,
} as const);
