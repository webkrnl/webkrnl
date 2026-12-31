/**
 * @fileoverview
 * @summary The types of the Analytics feature: events, batches, options, state and the control interface.
 * @author MathAid
 */

import type { IControlInterface, IUnitDefinition, IView } from '@webkrnl/core';

/**
 * @summary The summary of the values of one histogram in one batch.
 *
 * @example
 * Example 1: Load times
 * ```ts
 * // { count: 4, sum: 1000, min: 100, max: 400, p50: 200, p90: 400, p99: 400 }
 * ```
 *
 * @example
 * Example 2: Making one
 * ```ts
 * summarize([100, 200, 300, 400]).p50; // 200
 * ```
 *
 * @public
 */
export interface IHistogramSummary {
  /**
   * @summary The number of values.
   */
  readonly count: number;
  /**
   * @summary The sum of the values.
   */
  readonly sum: number;
  /**
   * @summary The smallest value.
   */
  readonly min: number;
  /**
   * @summary The largest value.
   */
  readonly max: number;
  /**
   * @summary The median (nearest rank).
   */
  readonly p50: number;
  /**
   * @summary The 90th percentile (nearest rank).
   */
  readonly p90: number;
  /**
   * @summary The 99th percentile (nearest rank).
   */
  readonly p99: number;
}

/**
 * @summary One usage event.
 * @public
 */
export interface IAnalyticsEvent {
  /**
   * @summary The name of the event, for example `purchase`.
   */
  readonly name: string;
  /**
   * @summary The properties of the event. They must be JSON data.
   */
  readonly properties: Readonly<Record<string, unknown>>;
  /**
   * @summary The time of the event, in Unix milliseconds.
   */
  readonly timestamp: number;
}

/**
 * @summary What one request to the server carries.
 *
 * @example
 * Example 1: A batch
 * ```ts
 * // { id: 'b1…', sessionId: 's1…', createdAt: 1767225600000, counters: { 'page.view': 3 }, gauges: {}, histograms: {}, events: [] }
 * ```
 *
 * @example
 * Example 2: On the server, dropping repeats
 * ```ts
 * if (await seen(request.headers['idempotency-key'])) return reply(200);
 * ```
 *
 * @public
 */
export interface IAnalyticsBatch {
  /**
   * @summary The id of the batch. It is also the `Idempotency-Key`, so a batch sent twice counts once.
   */
  readonly id: string;
  /**
   * @summary The id of the session. A sign-out starts a new one.
   */
  readonly sessionId: string;
  /**
   * @summary When the batch was made, in Unix milliseconds.
   */
  readonly createdAt: number;
  /**
   * @summary The counters: the sum of the increments in this batch.
   */
  readonly counters: Readonly<Record<string, number>>;
  /**
   * @summary The gauges: the last value in this batch.
   */
  readonly gauges: Readonly<Record<string, number>>;
  /**
   * @summary The histograms: a summary of the values in this batch.
   */
  readonly histograms: Readonly<Record<string, IHistogramSummary>>;
  /**
   * @summary The events, oldest first.
   */
  readonly events: readonly IAnalyticsEvent[];
}

/**
 * @summary Options for {@linkcode createAnalytics}.
 *
 * @example
 * Example 1: An endpoint, a sample of one session in ten
 * ```ts
 * createAnalytics({ endpoint: 'https://t.shop.example/batch', sampleRate: 0.1 });
 * ```
 *
 * @example
 * Example 2: A vendor SDK
 * ```ts
 * createAnalytics({ send: (batch) => vendor.ingest(batch) });
 * ```
 *
 * @public
 */
export interface IAnalyticsOptions {
  /**
   * @summary The URL that receives batches as JSON (`POST`, and `sendBeacon` when the page hides).
   */
  readonly endpoint?: string;
  /**
   * @summary Sends a batch another way. It replaces the `POST` to `endpoint`.
   * @description When the page hides, a batch still goes with `sendBeacon` to `endpoint`, if there is one.
   * @param {IAnalyticsBatch} batch The batch.
   * @returns {Promise<void>} Resolves when the batch is accepted.
   */
  send?(batch: IAnalyticsBatch): Promise<void>;
  /**
   * @summary The number of events that makes a batch go out. The default is 50.
   */
  readonly batchSize?: number;
  /**
   * @summary The time between batches, in milliseconds. The default is 30 000.
   */
  readonly flushIntervalMs?: number;
  /**
   * @summary The part of sessions that collect, from 0 to 1. The default is 1.
   * @description Decided once for each session, so a sampled session is complete.
   */
  readonly sampleRate?: number;
  /**
   * @summary The longest time for one send without Network, in milliseconds. The default is 30 000.
   * @description After it, the batch waits in the outbox and goes out again with the same id. Network has a time limit of its own.
   */
  readonly sendTimeoutMs?: number;
  /**
   * @summary The largest number of batches that wait to be sent. The default is 100. The oldest goes first.
   */
  readonly maxStored?: number;
  /**
   * @summary The largest number of values of one histogram in one batch. The default is 1000.
   */
  readonly maxHistogramValues?: number;
  /**
   * @summary The clock, in Unix milliseconds. The default is the clock of the kernel (`ctx.now()`).
   * @deprecated Give `now` to the kernel (`IKernelOptions.now`). The unit reads it with `ctx.now()`. This option still wins when it is set. A later release removes it.
   */
  readonly now?: () => number;
  /**
   * @summary The random source of sampling. The default is the random source of the kernel (`ctx.random()`).
   * @deprecated Give `random` to the kernel (`IKernelOptions.random`). The unit reads it with `ctx.random()`. This option still wins when it is set. A later release removes it.
   */
  readonly random?: () => number;
  /**
   * @summary Sends a beacon. The default is `navigator.sendBeacon`.
   * @param {string} url The URL.
   * @param {string} body The JSON body.
   * @returns {boolean} `true` when the browser accepted it.
   */
  beacon?(url: string, body: string): boolean;
  /**
   * @summary Extra features of the subsystem.
   * @description A feature brings its own state, processors and features. It
   * cannot replace a built-in feature (`FeatureConflictError`). To switch a
   * built-in feature off, use the kernel option `disabled`.
   */
  readonly features?: readonly IUnitDefinition[];
}

/**
 * @summary The state of Analytics.
 *
 * @example
 * Example 1: Collecting
 * ```ts
 * // { collecting: true, sampled: true, sessionId: 's1…', buffered: 3, outbox: 0, sent: 2, dropped: 0, lastError: null }
 * ```
 *
 * @example
 * Example 2: Showing the state on a privacy page
 * ```ts
 * status.textContent = views.state.getSnapshot().collecting ? 'On' : 'Off';
 * ```
 *
 * @public
 */
export interface IAnalyticsData {
  /**
   * @summary Tells if Analytics collects now: consent is granted, and the session is sampled.
   * @description Derived from the consent for `analytics` and `sampled`. Only
   * the consent watch of Analytics writes it.
   */
  collecting: boolean;
  /**
   * @summary Tells if this session is in the sample.
   */
  sampled: boolean;
  /**
   * @summary The id of the session.
   */
  sessionId: string;
  /**
   * @summary The number of events in the buffer.
   */
  buffered: number;
  /**
   * @summary The number of batches that wait to be sent.
   */
  outbox: number;
  /**
   * @summary The number of batches sent.
   */
  sent: number;
  /**
   * @summary The number of batches dropped: from a full outbox, or refused by the endpoint (a `4xx` other than 408, 425 and 429).
   */
  dropped: number;
  /**
   * @summary The message of the last failed send, or `null`.
   */
  lastError: string | null;
}

/**
 * @summary The control interface of Analytics.
 *
 * @example
 * Example 1: Recording
 * ```ts
 * const { commands } = kernel.unit<IAnalyticsControl>('diagnostics/analytics').control!;
 * commands.increment('page.view');
 * commands.gauge('cart.size', 3);
 * ```
 *
 * @example
 * Example 2: Before a test ends
 * ```ts
 * await commands.flush();
 * ```
 *
 * @public
 */
export interface IAnalyticsControl {
  /**
   * @summary The commands of Analytics. Without consent, recording does nothing.
   */
  readonly commands: {
    /**
     * @summary Adds to a counter.
     * @example
     * A page view
     * ```ts
     * commands.increment('page.view');
     * ```
     * @param {string} name The counter.
     * @param {number} [amount] The amount. The default is 1.
     * @returns {void}
     */
    increment(name: string, amount?: number): void;
    /**
     * @summary Sets a gauge. The batch keeps the last value.
     * @example
     * The memory in use
     * ```ts
     * commands.gauge('memory.mb', usedMb);
     * ```
     * @param {string} name The gauge.
     * @param {number} value The value.
     * @returns {void}
     */
    gauge(name: string, value: number): void;
    /**
     * @summary Adds a value to a histogram. The batch has a summary with percentiles.
     * @example
     * A load time
     * ```ts
     * commands.histogram('route.ms', duration);
     * ```
     * @param {string} name The histogram.
     * @param {number} value The value.
     * @returns {void}
     */
    histogram(name: string, value: number): void;
    /**
     * @summary Records a usage event.
     * @example
     * A sign-up
     * ```ts
     * commands.track('sign-up', { plan: 'free' });
     * ```
     * @param {string} name The event.
     * @param {Readonly<Record<string, unknown>>} [properties] The properties, JSON data.
     * @returns {void}
     */
    track(name: string, properties?: Readonly<Record<string, unknown>>): void;
    /**
     * @summary Makes a batch of the buffer, and sends every waiting batch now.
     * @example
     * After a checkout
     * ```ts
     * await commands.flush();
     * ```
     * @returns {Promise<void>} Resolves when the sends end. A failure stays in the outbox.
     */
    flush(): Promise<void>;
    /**
     * @summary Returns what the buffer would send now, without sending it.
     * @example
     * In a developer panel
     * ```ts
     * console.log(commands.snapshot().counters);
     * ```
     * @returns {IAnalyticsBatch} The batch of the buffer.
     */
    snapshot(): IAnalyticsBatch;
  };
  /**
   * @summary The views of Analytics.
   */
  readonly views: {
    /**
     * @summary The state: collecting, the buffer, the outbox and the counts.
     */
    readonly state: IView<IAnalyticsData>;
  };
}

/**
 * @summary The part of Consent that Analytics uses. Analytics does not import Consent.
 * @internal
 */
export interface IConsentLike extends IControlInterface {
  readonly commands: { isGranted(category: string): boolean };
  readonly views: {
    readonly grants: IView<Readonly<Record<string, boolean>>>;
    /** The categories without an answer of the user. */
    readonly pending?: IView<readonly string[]>;
  };
}
/**
 * @summary The part of Network that Analytics uses.
 * @internal
 */
export interface INetworkLike extends IControlInterface {
  readonly commands: {
    request(config: {
      url: string;
      method: 'POST';
      body: unknown;
      idempotencyKey: string;
      importance: 'LOW';
      background: boolean;
    }): Promise<unknown>;
  };
}
/**
 * @summary The part of Global State that gives the online status.
 * @internal
 */
export interface IOnlineSource extends IControlInterface {
  readonly views: { readonly state: IView<{ readonly online?: boolean }> };
}
/**
 * @summary The part of Settings that gives the data saver.
 * @internal
 */
export interface ISettingsLike extends IControlInterface {
  readonly views: { readonly values: IView<Readonly<Record<string, unknown>>> };
}
/**
 * @summary The Storage collection that keeps the outbox.
 * @internal
 */
export interface IStoredOutbox {
  set(key: string, value: IAnalyticsBatch): Promise<void>;
  delete(key: string): Promise<void>;
  entries(): Promise<Array<{ key: string; value: IAnalyticsBatch }>>;
  clear(): Promise<void>;
}
/**
 * @summary The part of Storage that Analytics uses.
 * @internal
 */
export interface IStorageLike extends IControlInterface {
  readonly commands: {
    collection(definition: { name: string; maxEntries?: number }): IStoredOutbox;
  };
}

/**
 * @summary The result of `Profiler.stop()` in the browser, as far as the profiler reads it.
 * @public
 */
export interface IProfileTrace {
  /**
   * @summary The functions. `resourceId` is a place in `resources`.
   */
  readonly frames: readonly {
    readonly name: string;
    readonly resourceId?: number;
    readonly line?: number;
    readonly column?: number;
  }[];
  /**
   * @summary The URLs of the scripts.
   */
  readonly resources: readonly string[];
  /**
   * @summary The call stacks. `frameId` is the innermost function, and `parentId` is the rest of the stack.
   */
  readonly stacks: readonly { readonly frameId: number; readonly parentId?: number }[];
  /**
   * @summary The samples. A sample without a `stackId` found no JavaScript that ran.
   */
  readonly samples: readonly { readonly timestamp: number; readonly stackId?: number }[];
}

/**
 * @summary A profile that runs now.
 * @public
 */
export interface IProfileRecording {
  /**
   * @summary The real time between two samples, in milliseconds. It can be longer than the one that was asked for.
   */
  readonly sampleInterval: number;
  /**
   * @summary Ends the profile and gives its result.
   * @returns {Promise<IProfileTrace>} The result.
   */
  stop(): Promise<IProfileTrace>;
}

/**
 * @summary Options for {@linkcode createProfiler}.
 *
 * @example
 * Example 1: One call in ten
 * ```ts
 * createProfiler({ sampleRate: 0.1 });
 * ```
 *
 * @example
 * Example 2: Up to one minute, with fewer samples
 * ```ts
 * createProfiler({ sampleIntervalMs: 50, maxSamples: 1200 });
 * ```
 *
 * @public
 */
export interface IProfilerOptions {
  /**
   * @summary The part of the calls that get a profile, from 0 to 1. The default is 1.
   */
  readonly sampleRate?: number;
  /**
   * @summary The time between two samples, in milliseconds. The default is 10.
   * @description The browser can use a longer time.
   */
  readonly sampleIntervalMs?: number;
  /**
   * @summary The most samples of one profile. The default is 1000.
   * @description After this number the browser takes no more samples, and the work goes on.
   */
  readonly maxSamples?: number;
  /**
   * @summary The most functions in the result. The default is 20.
   */
  readonly maxFunctions?: number;
  /**
   * @summary Starts a profile, or returns `null` when this browser has no profiler.
   * @description The default is the `Profiler` of the browser. A test can give another one.
   */
  readonly start?: (options: {
    readonly sampleInterval: number;
    readonly maxBufferSize: number;
  }) => IProfileRecording | null;
}

/**
 * @summary One function in the result of a profile.
 * @public
 */
export interface IProfiledFunction {
  /**
   * @summary The name of the function. A function without a name has an empty text.
   */
  readonly name: string;
  /**
   * @summary The URL of the script without its query, or `null` for a function of the browser.
   */
  readonly url: string | null;
  /**
   * @summary The line where the function starts, or `null`.
   */
  readonly line: number | null;
  /**
   * @summary The column where the function starts, or `null`.
   */
  readonly column: number | null;
  /**
   * @summary The number of samples in which this function ran.
   */
  readonly self: number;
  /**
   * @summary The number of samples in which this function ran, or a function that it called.
   */
  readonly total: number;
}

/**
 * @summary The result of a profile, as the properties of the event `profile`.
 * @public
 */
export interface IProfileSummary {
  /**
   * @summary The number of samples.
   */
  readonly samples: number;
  /**
   * @summary The number of samples in which no JavaScript ran.
   */
  readonly idle: number;
  /**
   * @summary The functions with the most samples, the largest `self` first.
   */
  readonly functions: readonly IProfiledFunction[];
}

/**
 * @summary The state of the profiler.
 * @public
 */
export interface IProfilerData {
  /**
   * @summary Tells if this page can make a profile. It is `null` until the first try.
   */
  available: boolean | null;
  /**
   * @summary Tells if a profile runs now.
   */
  running: boolean;
  /**
   * @summary The number of profiles that went to Analytics since the start.
   */
  taken: number;
}

/**
 * @summary The control interface of the profiler.
 *
 * @example
 * Example 1: Measuring a search
 * ```ts
 * const { commands } = kernel.unit<IProfilerControl>('diagnostics/analytics/profiler').control!;
 * const results = await commands.profile('search', () => search(text));
 * ```
 *
 * @public
 */
export interface IProfilerControl {
  /**
   * @summary The commands of the profiler.
   */
  readonly commands: {
    /**
     * @summary Runs `work`, and measures it when that is permitted now.
     * @description
     * The work always runs, one time. It gets a profile only while Analytics
     * collects, for the part `sampleRate` of the calls, and when no other
     * profile runs. A failure of the profiler does not change the result.
     * @example
     * A calculation that can be slow
     * ```ts
     * const total = await commands.profile('totals', () => calculateTotals(rows));
     * ```
     * @param {string} name The name of the work in the result.
     * @param {() => T | Promise<T>} work The work to run.
     * @returns {Promise<T>} The result of the work, or its error.
     */
    profile<T>(name: string, work: () => T | Promise<T>): Promise<T>;
  };
  /**
   * @summary The views of the profiler.
   */
  readonly views: {
    /**
     * @summary The state of the profiler.
     */
    readonly state: IView<IProfilerData>;
  };
}
