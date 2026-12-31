/**
 * @fileoverview
 * @summary The Analytics feature: metrics and events, only with consent, sent in batches.
 * @description
 * Analytics is the sink of the platform:
 * other units report to it, and no unit depends on it. Telemetry never slows
 * the app: it is sampled, batched, and gated on consent.
 *
 * ```text
 *   increment / gauge / histogram / track
 *     consent 'analytics' granted, and this session sampled?  no --> dropped
 *     --> buffer --> batch (counters, gauges, histogram summaries, events, batch id, session id)
 *         when batchSize events wait, every flushIntervalMs, on flush(), or when the page hides
 *     --> outbox (memory, and Storage 'analytics.outbox') --> POST endpoint (Network, Idempotency-Key: batch id)
 *         ok: out of the outbox      failed or offline: stays; sent when the platform is online
 *     page hides --> navigator.sendBeacon for each batch (it cannot wait for a worker or a promise)
 *
 *   consent revoked, sign-out --> the buffer and the outbox are deleted
 *   ```
 *
 * @example
 * Recording a purchase
 * ```ts
 * const analytics = kernel.unit<IAnalyticsControl>('diagnostics/analytics').control!;
 * analytics.commands.track('purchase', { plan: 'pro' });
 * analytics.commands.histogram('checkout.ms', performance.now() - started);
 * ```
 *
 * @author MathAid
 */

import {
  after,
  deepFreeze,
  defineSubsystem,
  watchSignOut,
  type ISubsystemDefinition,
  every,
  withFeatures,
} from '@webkrnl/core';
import { DEPENDENCY_KIND, IMPORTANCE, SCOPE, SUBSYSTEM_KIND } from '@webkrnl/core';

import { sanitize } from '../logger';

import {
  ANALYTICS_ID,
  ANALYTICS_OUTBOX,
  DEFAULT_BATCH_SIZE,
  DEFAULT_FLUSH_INTERVAL_MS,
  DEFAULT_MAX_HISTOGRAM_VALUES,
  DEFAULT_MAX_STORED,
  DEFAULT_SAMPLE_RATE,
  DEFAULT_SEND_TIMEOUT_MS,
  MAX_PROPERTY_DEPTH,
  CONSENT_ID,
  NETWORK_ID,
  STORAGE_ID,
  SETTINGS_ID,
  DEVICE_ID,
  AUTH_ID,
} from './analytics.const';
import { AnalyticsSendTimeoutError, AnalyticsValueError } from './analytics.error';
import { postBatch, sendBeacon, watchPage, browserOnline } from './analytics.io';
import { assertAnalyticsOptions, isRefusal, isSendableBatch } from './analytics.schema';
import type {
  IAnalyticsBatch,
  IAnalyticsControl,
  IAnalyticsData,
  IAnalyticsEvent,
  IAnalyticsOptions,
  IConsentLike,
  INetworkLike,
  IOnlineSource,
  ISettingsLike,
  IStorageLike,
  IStoredOutbox,
} from './analytics.types';
import { createBatch } from './analytics.utils';

/**
 * @summary Creates the Analytics feature.
 *
 * @description
 * Returns the subsystem definition (id {@linkcode ANALYTICS_ID}, featurized,
 * Tab scope). It requires Consent. Network, Storage, Settings, Global State and
 * Auth are optional: Network sends the batches (otherwise `fetch`), and Storage
 * keeps the outbox over a reload. Settings gives the data saver, Global State
 * gives the online status, and Auth gives the sign-out.
 *
 * @example
 * Example 1: Registering
 * ```ts
 * const transport = createTransport();
 * new Kernel(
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
 * Example 2: In a test, with a fake clock and no sampling loss
 * ```ts
 * createAnalytics({ send: async (batch) => void batches.push(batch), now: () => clock, random: () => 0 });
 * ```
 *
 * @param {IAnalyticsOptions} options The endpoint or the send function, the batch rules and the sampling.
 * @returns {ISubsystemDefinition<IAnalyticsData, IAnalyticsControl>} The subsystem.
 * @throws {AnalyticsOptionsError} Without `endpoint` and without `send`, or for a `sampleRate` outside 0 to 1. It extends `RangeError`.
 *
 * @public
 */
export function createAnalytics(
  options: IAnalyticsOptions,
): ISubsystemDefinition<
  IAnalyticsData,
  IAnalyticsControl,
  keyof IAnalyticsData,
  typeof ANALYTICS_ID
> {
  assertAnalyticsOptions(options);
  const sampleRate = options.sampleRate ?? DEFAULT_SAMPLE_RATE;
  // The `now` option wins. Otherwise `init` binds the clock of the kernel.
  let now: () => number = options.now ?? Date.now;
  let random: () => number = options.random ?? Math.random;
  const batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE;
  const flushIntervalMs = options.flushIntervalMs ?? DEFAULT_FLUSH_INTERVAL_MS;
  const maxStored = options.maxStored ?? DEFAULT_MAX_STORED;
  const maxHistogramValues = options.maxHistogramValues ?? DEFAULT_MAX_HISTOGRAM_VALUES;
  const sendTimeoutMs = options.sendTimeoutMs ?? DEFAULT_SEND_TIMEOUT_MS;
  const beacon = options.beacon ?? sendBeacon;

  // The buffer of the current batch.
  const counters = new Map<string, number>();
  const gauges = new Map<string, number>();
  const histograms = new Map<string, number[]>();
  const events: IAnalyticsEvent[] = [];
  const clearBuffer = () => {
    counters.clear();
    gauges.clear();
    histograms.clear();
    events.length = 0;
  };
  const empty = () =>
    counters.size === 0 && gauges.size === 0 && histograms.size === 0 && events.length === 0;

  // A wipe that Storage did not do yet. Storage does it before it gives or gets a batch.
  let clearStored = false;

  let api: { record(change: () => void, isEvent: boolean): void; flush(): Promise<void> } | null =
    null;

  return withFeatures(
    defineSubsystem({
      id: ANALYTICS_ID,
      scope: SCOPE.TAB,
      kind: SUBSYSTEM_KIND.FEATURIZED,
      requires: [
        { target: CONSENT_ID },
        { target: NETWORK_ID, kind: DEPENDENCY_KIND.OPTIONAL },
        { target: STORAGE_ID, kind: DEPENDENCY_KIND.OPTIONAL },
        { target: SETTINGS_ID, kind: DEPENDENCY_KIND.OPTIONAL },
        { target: DEVICE_ID, kind: DEPENDENCY_KIND.OPTIONAL },
        { target: AUTH_ID, kind: DEPENDENCY_KIND.OPTIONAL },
      ],
      state: {
        initial: {
          collecting: false,
          sampled: false,
          sessionId: '',
          buffered: 0,
          outbox: 0,
          sent: 0,
          dropped: 0,
          lastError: null,
        } as IAnalyticsData,
        policy: {
          collecting: { readable: true },
          sampled: { readable: true },
          sessionId: { readable: true },
          buffered: { readable: true },
          outbox: { readable: true },
          sent: { readable: true },
          dropped: { readable: true },
          lastError: { readable: true },
        },
      },
      async init(ctx) {
        now = options.now ?? (() => ctx.now());
        random = options.random ?? (() => ctx.random());
        const outbox: IAnalyticsBatch[] = [];
        let stored: IStoredOutbox | null = null;
        let sending: Promise<void> | null = null;
        let endSend: (() => void) | null = null; // ends the send that runs now, without Network
        let generation = 0; // a wipe raises it, so work of the old session is dropped

        const newSession = () => {
          ctx.state.update((s) => {
            s.sessionId = ctx.ids();
            s.sampled = random() < sampleRate;
          });
        };
        newSession();

        const consent = () => ctx.dependency<IConsentLike>(CONSENT_ID);
        const granted = () => consent()?.commands.isGranted('analytics') ?? false;
        const online = () => {
          const fromState = ctx
            .dependency<IOnlineSource>(DEVICE_ID)
            ?.views.state.getSnapshot().online;
          if (typeof fromState === 'boolean') return fromState;
          return browserOnline();
        };
        const saving = () => {
          const values = ctx.dependency<ISettingsLike>(SETTINGS_ID)?.views.values.getSnapshot();
          return values?.dataSaver === true || (values?.bandwidthMode ?? 'FULL') !== 'FULL';
        };
        const showCounts = () =>
          ctx.state.update((s) => {
            s.buffered = events.length;
            s.outbox = outbox.length;
          });
        const updateCollecting = () => {
          const collecting = granted() && ctx.state.get().sampled;
          if (collecting !== ctx.state.get().collecting) {
            ctx.state.update((s) => void (s.collecting = collecting));
          }
        };

        const makeBatch = (): IAnalyticsBatch =>
          createBatch({
            id: ctx.ids(),
            sessionId: ctx.state.get().sessionId,
            createdAt: now(),
            counters,
            gauges,
            histograms,
            events,
          });

        // Writes to Storage that still run. A wipe waits for them, so none lands after it.
        const writing = new Set<Promise<unknown>>();
        const keep = async (batch: IAnalyticsBatch) => {
          if (!stored) return;
          const write = stored.set(batch.id, batch);
          writing.add(write);
          await write.catch((error: unknown) => ctx.report(error));
          writing.delete(write);
        };
        const clearStorage = async () => {
          if (!stored || !clearStored) return;
          await Promise.allSettled(writing);
          await stored.clear();
          clearStored = false;
        };
        const forget = (batch: IAnalyticsBatch) => stored?.delete(batch.id).catch(() => {});
        const trim = () => {
          while (outbox.length > maxStored) {
            void forget(outbox.shift()!);
            ctx.state.update((s) => void s.dropped++);
          }
        };

        /** Moves the buffer into the outbox (and Storage). */
        const seal = () => {
          if (empty()) return;
          const batch = makeBatch();
          clearBuffer();
          outbox.push(batch);
          trim();
          void keep(batch);
          showCounts();
        };

        const sendOne = async (batch: IAnalyticsBatch) => {
          const network = options.send ? null : ctx.dependency<INetworkLike>(NETWORK_ID);
          if (network) {
            await network.commands.request({
              url: options.endpoint!,
              method: 'POST',
              body: batch,
              idempotencyKey: batch.id,
              importance: IMPORTANCE.LOW,
              background: true,
            });
            return;
          }
          // Network has a time limit of its own. The other two ways get one here.
          const timeout = new AbortController();
          const { signal } = timeout;
          const stop = after(
            sendTimeoutMs,
            () => timeout.abort(new AnalyticsSendTimeoutError(sendTimeoutMs)),
            { unref: true },
          );
          endSend = () => timeout.abort();
          try {
            await Promise.race([
              options.send ? options.send(batch) : postBatch(options.endpoint!, batch, signal),
              new Promise<never>((_, reject) =>
                signal.addEventListener('abort', () => reject(signal.reason as Error)),
              ),
            ]);
          } finally {
            stop();
          }
        };

        const canSend = () => outbox.length > 0 && online() && granted();

        /** Sends the outbox in order, until one fails. One run at a time. */
        const drain = (): Promise<void> => {
          if (sending) return sending;
          const started = generation;
          const sendAll = async () => {
            await Promise.resolve(); // `sending` is set before the first send
            try {
              while (started === generation && canSend()) {
                const batch = outbox[0]!;
                let lastError: string | null = null;
                try {
                  await sendOne(batch);
                } catch (error) {
                  if (started !== generation) return;
                  lastError = (error as Error)?.message ?? String(error);
                  ctx.state.update((s) => void (s.lastError = lastError));
                  if (!isRefusal(error)) return;
                  ctx.report(error); // the endpoint never takes this batch, so the next one goes on
                }
                void forget(batch); // also when Analytics stopped in the meantime
                if (started !== generation) return;
                const place = outbox.indexOf(batch);
                if (place < 0) continue; // a beacon sent it, or a full outbox dropped it
                outbox.splice(place, 1);
                ctx.state.update((s) => {
                  if (lastError === null) s.sent++;
                  else s.dropped++;
                  s.lastError = lastError;
                });
                showCounts();
              }
            } finally {
              // In the same step as the last look at the outbox: a batch that comes later starts a new run.
              if (sending === run) sending = null;
            }
          };
          const run = sendAll();
          sending = run;
          return run;
        };

        const flush = async () => {
          seal();
          await drain();
        };

        /** The page hides: the last chance. Seal and beacon every batch. */
        const hide = () => {
          if (!granted()) return;
          seal();
          if (!options.endpoint) return void drain();
          for (const batch of [...outbox]) {
            if (!beacon(options.endpoint, JSON.stringify(batch))) break;
            outbox.splice(outbox.indexOf(batch), 1);
            void forget(batch);
            ctx.state.update((s) => void s.sent++);
          }
          showCounts();
        };

        /** Deletes everything that was collected: consent revoked, or sign-out. */
        const wipe = async () => {
          generation++;
          sending = null; // a send of the old session does not hold up the next one
          endSend?.();
          clearStored = true;
          clearBuffer();
          outbox.length = 0;
          showCounts();
          await clearStorage();
        };

        api = {
          record(change, isEvent) {
            if (!ctx.state.get().collecting) return;
            change();
            if (isEvent) {
              ctx.state.update((s) => void (s.buffered = events.length));
              if (events.length >= batchSize) void flush();
            }
          },
          flush,
        };

        const report = (work: Promise<unknown>) =>
          void work.catch((error: unknown) => ctx.report(error));

        // Consent: collect only with the grant. A revoke deletes what was
        // collected.
        let stopGrants: (() => void) | undefined;
        const stopConsent = ctx.watch<IConsentLike>(CONSENT_ID, (next) => {
          stopGrants?.();
          let wasGranted = granted();
          stopGrants = next?.views.grants.subscribe(() => {
            const isGranted = granted();
            updateCollecting();
            // Only a change of the analytics grant matters: a revoke deletes, a grant sends.
            if (wasGranted && !isGranted) report(wipe());
            else if (!wasGranted && isGranted) report(clearStorage().then(drain));
            wasGranted = isGranted;
          });
          updateCollecting();
          // The user said "no" while Analytics was off. A category without an answer is `pending`.
          if (
            next &&
            !granted() &&
            next.views.pending?.getSnapshot().includes('analytics') === false
          )
            report(wipe());
        });

        // Storage: batches of an earlier page come back, and new ones are kept.
        const stopStorage = ctx.watch<IStorageLike>(STORAGE_ID, (storage) => {
          stored =
            typeof storage?.commands?.collection === 'function'
              ? storage.commands.collection({ name: ANALYTICS_OUTBOX, maxEntries: maxStored })
              : null;
          if (!stored) return;
          const collection = stored;
          const load = async () => {
            const started = generation; // before the first wait, so a wipe of this start counts
            await clearStorage();
            for (const batch of outbox) void keep(batch); // made before Storage came
            const entries = await collection.entries();
            // Batches of an earlier page wait for the grant. A revoke deletes
            // them.
            if (started !== generation || stored !== collection) return;
            const known = new Set(outbox.map((b) => b.id));
            const earlier: IAnalyticsBatch[] = [];
            for (const { key, value } of entries) {
              if (!isSendableBatch(value)) void collection.delete(key).catch(() => {});
              else if (!known.has(value.id)) earlier.push(value);
            }
            outbox.unshift(...earlier.sort((a, b) => a.createdAt - b.createdAt));
            trim();
            showCounts();
            await drain();
          };
          report(load());
        });

        // Online again: send what waits.
        let stopOnline: (() => void) | undefined;
        const stopDevice = ctx.watch<IOnlineSource>(DEVICE_ID, (next) => {
          stopOnline?.();
          let last = next?.views.state.getSnapshot().online;
          stopOnline = next?.views.state.subscribe(() => {
            const value = next.views.state.getSnapshot().online;
            if (value === true && last !== true) void drain();
            last = value;
          });
        });
        const stopPage = watchPage({ onOnline: () => void drain(), onHide: hide });

        // The interval. With the data saver, batches go out only when full or when the page hides.
        const stopTimer = every(flushIntervalMs, () => {
          if (!saving()) void flush();
        });

        // Sign-out: delete what the user did, and start a new session.
        const stopSignOut = watchSignOut(ctx, async () => {
          const wiped = wipe();
          newSession();
          updateCollecting();
          await wiped;
        });

        return async () => {
          // What was collected goes to Storage. Without Storage it ends here, like the outbox.
          seal();
          clearBuffer();
          stopTimer();
          stopSignOut();
          stopConsent();
          stopGrants?.();
          stopStorage();
          stopDevice();
          stopOnline?.();
          stopPage();
          api = null;
          generation++; // a send that runs now ends, and the next batches wait for the next start
          await Promise.allSettled(writing);
        };
      },
      control: (ctx) => {
        const record = (change: () => void, isEvent = false) => api?.record(change, isEvent);
        /** Records a metric. JSON has no NaN and no Infinity, so such a value is left out. */
        const measure = (name: string, value: number, change: () => void) => {
          if (Number.isFinite(value)) record(change);
          else ctx.report(new AnalyticsValueError(name, value));
        };
        return {
          commands: {
            increment: (name: string, amount = 1) =>
              measure(name, amount, () => counters.set(name, (counters.get(name) ?? 0) + amount)),
            gauge: (name: string, value: number) =>
              measure(name, value, () => gauges.set(name, value)),
            histogram: (name: string, value: number) =>
              measure(name, value, () => {
                let values = histograms.get(name);
                if (!values) histograms.set(name, (values = []));
                if (values.length < maxHistogramValues) values.push(value);
              }),
            track: (name: string, properties: Readonly<Record<string, unknown>> = {}) =>
              record(
                () =>
                  events.push(
                    deepFreeze({
                      name,
                      // A copy that JSON can hold. Nothing is redacted: the application chose these values.
                      properties: sanitize(properties, {
                        patterns: [],
                        maxDepth: MAX_PROPERTY_DEPTH,
                      }),
                      timestamp: now(),
                    }),
                  ),
                true,
              ),
            flush: () => api?.flush() ?? Promise.resolve(),
            snapshot: (): IAnalyticsBatch =>
              createBatch({
                id: '',
                sessionId: ctx.state.get().sessionId,
                createdAt: now(),
                counters,
                gauges,
                histograms,
                events,
              }),
          },
          views: { state: ctx.state.readable },
        };
      },
    }),
    options.features,
  );
}
