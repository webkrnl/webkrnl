/**
 * @fileoverview
 * @summary The Logger: sanitized, level-filtered log entries and packet trails, joined by `traceId`.
 * @description
 * The Logger has no required dependency, so it runs from the start of boot. The
 * Queue, the Notification Center and its sink can start and stop later, and the
 * Logger follows them (late binding).
 *
 * ```text
 *   commands.log(level, message, options)
 *     --> level filter (minLevel, or a per-subsystem level)
 *     --> sanitize(context)                       secrets never reach the log
 *     --> entries ring (maxEntries)  --> console mirror (optional)
 *                                    --> sink (LateBinding: buffered until bound, for example to Storage)
 *
 *   Queue.observe        every settled packet  --> traces ring; failures also logged
 *   Notification.observe every broadcast       --> traces ring; failed deliveries also logged
 *
 *   commands.trace(traceId) --> every trail and entry sharing the traceId
 *   ```
 *
 * @example
 * Registering it
 * ```ts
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
 * Logging from a subsystem that declares an optional dependency on `diagnostics/logger`
 * ```ts
 * ctx.dependency<ILoggerControl>('diagnostics/logger')?.commands.log('WARN', 'Quota low', {
 *   subsystemId: ctx.id,
 *   context: { used, available },
 * });
 * ```
 *
 * @author MathAid
 */

import {
  createRingBuffer,
  LateBinding,
  defineSubsystem,
  watchSignOut,
  type ISubsystemDefinition,
  type TLogLevel,
  withFeatures,
} from '@webkrnl/core';
import { DEPENDENCY_KIND, LOG_LEVEL, SCOPE, SUBSYSTEM_KIND } from '@webkrnl/core';

import {
  LOGGER_ID,
  OUTCOME_LEVEL,
  LEVEL_RANK,
  CONSOLE_METHOD,
  LOG_COLLECTION,
  BROWSER_REPORT_TYPES,
  BROWSER_SOURCE,
  DEFAULT_MAX_REPORTS,
  QUEUE_ID,
  NOTIFICATION_ID,
  STORAGE_ID,
  AUTH_ID,
} from './logger.const';
import { createBrowserReports } from './logger.io';
import { isLogEntry } from './logger.schema';
import type {
  ILogEntry,
  ILoggerOptions,
  ILoggerData,
  ILoggerControl,
  ITraceRecord,
  IStoredLog,
  ILogOptions,
  IObservedPacket,
  ITrailSource,
  ILogStorage,
  ILogQuery,
  ITrace,
  TExportFormat,
} from './logger.types';
import { describeReport } from './reports/reports';
import { sanitize } from './sanitize/sanitize';

/**
 * @summary Formats one entry as a line of text.
 *
 * @example
 * Example 1: An entry with a trace
 * ```ts
 * formatEntry(entry); // '2026-10-02T10:00:00.000Z WARN  [storage/idb] Quota low trace=t1 {"used":90}'
 * ```
 *
 * @example
 * Example 2: Printing the whole log
 * ```ts
 * console.log(entries.getSnapshot().map(formatEntry).join('\n'));
 * ```
 *
 * @param {ILogEntry} entry The entry.
 * @returns {string} One line.
 *
 * @public
 */
export function formatEntry(entry: ILogEntry): string {
  const who = entry.componentId ? `${entry.subsystemId}/${entry.componentId}` : entry.subsystemId;
  const trace = entry.traceId ? ` trace=${entry.traceId}` : '';
  const context = entry.context ? ` ${JSON.stringify(entry.context)}` : '';
  return `${new Date(entry.timestamp).toISOString()} ${entry.level.padEnd(5)} [${who}] ${entry.message}${trace}${context}`;
}

/** The last `limit` items, or all of them without a limit. */
const newest = <T>(items: T[], limit = items.length): T[] =>
  items.slice(Math.max(0, items.length - limit));

/**
 * @summary Creates the Logger feature.
 *
 * @description
 * Returns the subsystem definition (id {@linkcode LOGGER_ID}, featurized, Tab
 * scope). It declares optional dependencies on `transport/queue` and
 * `transport/notification`, and observes them whenever they run, so it also
 * works without them.
 *
 * @example
 * Example 1: With the centralized subsystems
 * ```ts
 * const transport = createTransport(); // the Queue and the Notification Center
 * new Kernel([createState(), transport.subsystem, createSecurity(), createDiagnostics()], {
 *   router: transport.router,
 * });
 * ```
 *
 * @example
 * Example 2: Joining a trace
 * ```ts
 * const logger = kernel.unit<ILoggerControl>('diagnostics/logger').control!;
 * logger.commands.trace(traceId).records.map((r) => r.eventId);
 * ```
 *
 * @param {ILoggerOptions} [options] Threshold, ring sizes, console mirror, sanitizing, session id and clock.
 * @returns {ISubsystemDefinition<ILoggerData, ILoggerControl>} The subsystem.
 *
 * @public
 */
export function createLogger(
  options: ILoggerOptions = {},
): ISubsystemDefinition<ILoggerData, ILoggerControl, keyof ILoggerData, typeof LOGGER_ID> {
  // The `now` option wins. Otherwise `init` binds the clock of the kernel.
  let now: () => number = options.now ?? Date.now;
  const mirror = options.console ?? false;
  const entries = createRingBuffer<ILogEntry>(options.maxEntries ?? 1000);
  const traces = createRingBuffer<ITraceRecord>(options.maxTraces ?? 200);
  const sink = new LateBinding<ILogEntry>({ capacity: options.sinkCapacity ?? 500 });
  const persist = options.persist === false ? null : (options.persist ?? {});
  // The browser reports. The keys stay while the Logger is off.
  const reports = options.browserReports === false ? null : (options.browserReports ?? {});
  const seenReports = new Set<string>();
  // The browser gives the reports from before the start only one time.
  let earlierReports = true;
  // Entries for Storage, buffered until Storage runs.
  const storedSink = new LateBinding<ILogEntry>({ capacity: options.sinkCapacity ?? 500 });
  let stored: IStoredLog | null = null;
  // A wipe that Storage did not do yet. Storage does it before it gets the next entry.
  let clearStored = false;
  // Writes to Storage that still run. A sign-out waits for them, so none lands after the wipe.
  const writing = new Set<Promise<unknown>>();
  let nextId = 0;
  /** The running Logger's internals, shared by `init` and `control`. */
  let api: {
    log(level: TLogLevel, message: string, options?: ILogOptions): ILogEntry | null;
    enabled(level: TLogLevel, subsystemId: string): boolean;
  } | null = null;

  const readable = { readable: true } as const;
  const persisted = { readable: true, persisted: true } as const;

  return withFeatures(
    defineSubsystem({
      id: LOGGER_ID,
      scope: SCOPE.TAB,
      kind: SUBSYSTEM_KIND.FEATURIZED,
      requires: [
        { target: QUEUE_ID, kind: DEPENDENCY_KIND.OPTIONAL },
        { target: NOTIFICATION_ID, kind: DEPENDENCY_KIND.OPTIONAL },
        { target: STORAGE_ID, kind: DEPENDENCY_KIND.OPTIONAL },
        { target: AUTH_ID, kind: DEPENDENCY_KIND.OPTIONAL },
      ],
      state: {
        initial: {
          minLevel: options.minLevel ?? LOG_LEVEL.INFO,
          levels: {},
          sessionId: options.sessionId ?? crypto.randomUUID(),
          entries: 0,
          traces: 0,
          dropped: 0,
          sinkBound: false,
        } as ILoggerData,
        policy: {
          minLevel: persisted,
          levels: persisted,
          sessionId: readable,
          entries: readable,
          traces: readable,
          dropped: readable,
          sinkBound: readable,
        },
        version: 1,
      },
      init(ctx) {
        now = options.now ?? (() => ctx.now());
        // The application can use one session id for many page loads, so an entry id also names this start.
        const start = ctx.ids().slice(-8); // the end: the start of a time-ordered id repeats
        const record = (kind: ITraceRecord['kind'], packet: IObservedPacket) => {
          traces.push({
            kind,
            messageId: packet.messageId,
            traceId: packet.traceId,
            eventId: packet.eventId,
            source: packet.source,
            outcome: packet.outcome,
            reason: packet.reason,
            trail: packet.trail,
            timestamp: now(),
          });
          ctx.state.update((s) => void (s.traces = traces.size));
        };
        const follow = (target: string, kind: ITraceRecord['kind']) => {
          let stop: (() => void) | undefined;
          ctx.watch<ITrailSource>(target, (source) => {
            stop?.();
            stop = source?.commands.observe((packet) => {
              record(kind, packet);
              const level = OUTCOME_LEVEL[packet.outcome];
              if (level) {
                log(level, `${packet.eventId} ${packet.outcome}: ${packet.reason ?? 'no reason'}`, {
                  subsystemId: packet.source,
                  traceId: packet.traceId,
                  context: { messageId: packet.messageId, recordedBy: target },
                });
              }
              for (const delivery of packet.deliveries ?? []) {
                if (delivery.outcome !== 'failed') continue;
                log(
                  LOG_LEVEL.WARN,
                  `${packet.eventId} delivery failed: ${delivery.reason ?? 'no reason'}`,
                  {
                    subsystemId: delivery.subscriber,
                    traceId: packet.traceId,
                    context: { messageId: packet.messageId, source: packet.source },
                  },
                );
              }
            });
          });
          return () => stop?.();
        };

        const enabled = (level: TLogLevel, subsystemId: string) => {
          const { minLevel, levels } = ctx.state.get();
          const least = Object.hasOwn(levels, subsystemId) ? levels[subsystemId]! : minLevel;
          return LEVEL_RANK[level] >= LEVEL_RANK[least];
        };

        function log(level: TLogLevel, message: string, logOptions: ILogOptions = {}) {
          const subsystemId = logOptions.subsystemId ?? 'app';
          if (!enabled(level, subsystemId)) return null;
          const entry: ILogEntry = {
            id: `log-${start}-${++nextId}`,
            level,
            message,
            subsystemId,
            componentId: logOptions.componentId ?? null,
            timestamp: now(),
            sessionId: ctx.state.get().sessionId,
            traceId: logOptions.traceId ?? null,
            context: logOptions.context ? sanitize(logOptions.context, options.sanitize) : null,
          };
          entries.push(entry);
          ctx.state.update((s) => {
            s.entries = entries.size;
            s.dropped = entries.dropped;
          });
          if (mirror !== false && LEVEL_RANK[level] >= LEVEL_RANK[mirror]) {
            console[CONSOLE_METHOD[level]](formatEntry(entry));
          }
          if (persist && LEVEL_RANK[level] >= LEVEL_RANK[persist.minLevel ?? LOG_LEVEL.INFO]) {
            void storedSink.write(entry); // `keep` reports its errors
          }
          try {
            void Promise.resolve(sink.write(entry)).catch((error: unknown) => ctx.report(error));
          } catch (error) {
            ctx.report(error);
          }
          return entry;
        }
        api = { log, enabled };
        const clearStorage = async () => {
          if (!stored || !clearStored) return;
          await Promise.allSettled(writing);
          await stored.clear();
          clearStored = false;
        };
        // The entries and the sink stay while the Logger is off, and the state starts again.
        ctx.state.update((s) => {
          s.entries = entries.size;
          s.traces = traces.size;
          s.dropped = entries.dropped;
          s.sinkBound = sink.bound;
        });

        const stops = [follow(QUEUE_ID, 'packet'), follow(NOTIFICATION_ID, 'broadcast')];
        if (persist) {
          stops.push(
            ctx.watch<ILogStorage>(STORAGE_ID, (storage) => {
              if (!storage) {
                stored = null;
                storedSink.unbind();
                return;
              }
              const collection = storage.commands.collection({
                name: LOG_COLLECTION,
                maxEntries: persist.maxEntries ?? 1000,
              });
              stored = collection;
              // An entry that Storage refuses is reported, and the next ones still go to Storage.
              const keep = async (entry: ILogEntry) => {
                const write = collection.set(`${entry.sessionId}:${entry.id}`, entry);
                writing.add(write);
                await write.catch((error: unknown) => ctx.report(error));
                writing.delete(write);
              };
              clearStorage()
                .catch((error: unknown) => ctx.report(error))
                .then(() => (stored === collection ? storedSink.bind(keep) : undefined));
            }),
          );
        }
        if (reports) {
          const source = reports.source ?? createBrowserReports();
          const maxReports = reports.maxReports ?? DEFAULT_MAX_REPORTS;
          stops.push(
            source(
              (report) => {
                const entry = describeReport(report);
                if (!entry || seenReports.has(entry.key) || seenReports.size >= maxReports) return;
                seenReports.add(entry.key);
                log(entry.level, entry.message, {
                  subsystemId: BROWSER_SOURCE,
                  componentId: report.type,
                  context: entry.context,
                });
              },
              { types: reports.types ?? BROWSER_REPORT_TYPES, buffered: earlierReports },
            ),
          );
          earlierReports = false;
        }
        // Sign-out: log entries and traces carry the context of the user.
        stops.push(
          watchSignOut(ctx, async () => {
            entries.clear();
            traces.clear();
            storedSink.clear();
            sink.clear();
            seenReports.clear();
            ctx.state.update((s) => {
              s.entries = 0;
              s.traces = 0;
            });
            clearStored = true;
            await clearStorage();
          }),
        );
        return () => {
          stored = null;
          for (const stop of stops) stop();
          api = null;
        };
      },
      control: (ctx) => {
        const query = (criteria: ILogQuery = {}): ILogEntry[] => {
          const text = criteria.text?.toLowerCase();
          const found = entries
            .toArray()
            .filter(
              (e) =>
                (!criteria.levels || criteria.levels.includes(e.level)) &&
                (!criteria.subsystems || criteria.subsystems.includes(e.subsystemId)) &&
                (criteria.since === undefined || e.timestamp >= criteria.since) &&
                (criteria.until === undefined || e.timestamp <= criteria.until) &&
                (criteria.traceId === undefined || e.traceId === criteria.traceId) &&
                (text === undefined || e.message.toLowerCase().includes(text)),
            );
          return newest(found, criteria.limit);
        };
        return {
          commands: {
            // A caller can still have the control of a Logger that stopped. Then nothing is logged.
            log: (level: TLogLevel, message: string, logOptions?: ILogOptions) =>
              api?.log(level, message, logOptions) ?? null,
            isEnabled: (level: TLogLevel, subsystemId = 'app') =>
              api?.enabled(level, subsystemId) ?? false,
            setLevel(level: TLogLevel, subsystemId?: string) {
              ctx.state.update((s) => {
                if (subsystemId === undefined) s.minLevel = level;
                else s.levels[subsystemId] = level;
              });
            },
            resetLevel(subsystemId: string) {
              ctx.state.update((s) => void delete s.levels[subsystemId]);
            },
            query,
            trace: (traceId: string): ITrace => ({
              traceId,
              records: traces.toArray().filter((r) => r.traceId === traceId),
              entries: entries.toArray().filter((e) => e.traceId === traceId),
            }),
            export(format: TExportFormat, criteria?: ILogQuery) {
              const found = query(criteria);
              return format === 'json'
                ? JSON.stringify(found, null, 2)
                : found.map(formatEntry).join('\n');
            },
            recordTrail(record: Omit<ITraceRecord, 'timestamp'>) {
              traces.push({ ...record, timestamp: now() });
              ctx.state.update((s) => void (s.traces = traces.size));
            },
            clear() {
              entries.clear();
              traces.clear();
              ctx.state.update((s) => {
                s.entries = 0;
                s.traces = 0;
              });
            },
            async bindSink(entrySink: (entry: ILogEntry) => void | Promise<void>) {
              await sink.bind(entrySink);
              ctx.state.update((s) => void (s.sinkBound = true));
            },
            unbindSink() {
              sink.unbind();
              ctx.state.update((s) => void (s.sinkBound = false));
            },
            async history(limit?: number) {
              const all = stored
                ? (await stored.entries()).map((row) => row.value).filter(isLogEntry)
                : entries.toArray();
              return newest(all, limit);
            },
          },
          views: { state: ctx.state.readable, entries: entries.view, traces: traces.view },
        };
      },
    }),
    options.features,
  );
}
