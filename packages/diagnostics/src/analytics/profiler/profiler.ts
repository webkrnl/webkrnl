/**
 * @fileoverview
 * @summary The profiler: a feature of Analytics that shows which functions use the time.
 * @description
 *
 * ```text
 *   profile(name, work)
 *     Analytics does not collect, not in the sample, or a profile runs --> work()
 *     otherwise --> start a profile --> work() --> stop --> summarizeProfile
 *                                                             |
 *         the same session still collects? --- no --> deleted  |
 *                                          \-- yes --> the Analytics event 'profile'
 *   ```
 *
 * The page needs the header `Document-Policy: js-profiling`. Only Chrome and
 * Edge have a profiler. In the other browsers, the work runs without a profile.
 *
 * @example
 * Adding the profiler to Analytics
 * ```ts
 * import { createDiagnostics, createProfiler } from '@webkrnl/diagnostics';
 *
 * createDiagnostics({
 *   analytics: { endpoint: '/telemetry', features: [createProfiler({ sampleRate: 0.1 })] },
 * });
 * ```
 *
 * @author MathAid
 */

import { createControlInterface, defineUnit, type IUnitDefinition } from '@webkrnl/core';

import { cleanUrl } from '../../logger/reports/reports';
import {
  ANALYTICS_ID,
  DEFAULT_PROFILER_OPTIONS,
  PROFILE_EVENT,
  PROFILER_ID,
} from '../analytics.const';
import { AnalyticsOptionsError, ProfilerBlockedError } from '../analytics.error';
import { startBrowserProfile } from '../analytics.io';
import type {
  IAnalyticsControl,
  IProfiledFunction,
  IProfileRecording,
  IProfilerControl,
  IProfilerData,
  IProfilerOptions,
  IProfileSummary,
  IProfileTrace,
} from '../analytics.types';

/**
 * @summary Counts the samples of each function in a trace.
 * @description
 * `self` counts the samples in which the function itself ran. `total` also
 * counts the samples in which a function that it called ran. A recursive
 * function counts one time for each sample.
 *
 * @example
 * Example 1: `sort` ran in 2 of 3 samples, each time called by `render`
 * ```ts
 * summarizeProfile(trace, 20).functions;
 * // [{ name: 'sort', self: 2, total: 2, ... }, { name: 'render', self: 1, total: 3, ... }]
 * ```
 *
 * @example
 * Example 2: Only the first function
 * ```ts
 * summarizeProfile(trace, 1).functions.length; // 1
 * ```
 *
 * @param {IProfileTrace} trace The result of the browser.
 * @param {number} maxFunctions The most functions in the result.
 * @returns {IProfileSummary} The counts, the largest `self` first.
 *
 * @public
 */
export function summarizeProfile(trace: IProfileTrace, maxFunctions: number): IProfileSummary {
  const counts = new Map<number, { self: number; total: number }>();
  let idle = 0;
  for (const { stackId } of trace.samples) {
    if (stackId === undefined) {
      idle++;
      continue;
    }
    const inStack = new Set<number>();
    let place: number | undefined = stackId;
    while (place !== undefined) {
      const stack: IProfileTrace['stacks'][number] | undefined = trace.stacks[place];
      if (!stack) break;
      let count = counts.get(stack.frameId);
      if (!count) counts.set(stack.frameId, (count = { self: 0, total: 0 }));
      if (place === stackId) count.self++;
      if (!inStack.has(stack.frameId)) count.total++;
      inStack.add(stack.frameId);
      place = stack.parentId;
    }
  }
  const functions: IProfiledFunction[] = [...counts]
    .sort(([, a], [, b]) => b.self - a.self || b.total - a.total)
    .slice(0, maxFunctions)
    .map(([frameId, count]) => {
      const frame = trace.frames[frameId];
      const url = frame?.resourceId === undefined ? undefined : trace.resources[frame.resourceId];
      return {
        name: frame?.name ?? '',
        url: url === undefined ? null : cleanUrl(url),
        line: frame?.line ?? null,
        column: frame?.column ?? null,
        ...count,
      };
    });
  return { samples: trace.samples.length, idle, functions };
}

/**
 * @summary Creates the profiler, a feature of Analytics.
 *
 * @description
 * Give the result to the `features` option of {@linkcode createAnalytics}. The
 * kernel knows it as `diagnostics/analytics/profiler`. It makes a profile only
 * while Analytics collects. The result is the Analytics event `profile`.
 *
 * @example
 * Example 1: One call in ten
 * ```ts
 * createAnalytics({ endpoint: '/telemetry', features: [createProfiler({ sampleRate: 0.1 })] });
 * ```
 *
 * @example
 * Example 2: Measuring the first render
 * ```ts
 * const profiler = kernel.unit<IProfilerControl>('diagnostics/analytics/profiler').control!;
 * await profiler.commands.profile('first render', () => app.mount('#app'));
 * ```
 *
 * @param {IProfilerOptions} [options] The sample rate and the limits.
 * @returns {IUnitDefinition<IProfilerData, IProfilerControl>} The feature.
 * @throws {AnalyticsOptionsError} For a `sampleRate` outside 0 to 1, or a limit that is not above 0. It extends `RangeError`.
 *
 * @public
 */
export function createProfiler(
  options: IProfilerOptions = {},
): IUnitDefinition<IProfilerData, IProfilerControl, keyof IProfilerData, typeof PROFILER_ID> {
  const { sampleRate, sampleIntervalMs, maxSamples, maxFunctions } = {
    ...DEFAULT_PROFILER_OPTIONS,
    ...options,
  };
  if (!(sampleRate >= 0 && sampleRate <= 1)) {
    throw new AnalyticsOptionsError('sampleRate must be from 0 to 1.');
  }
  for (const [name, value] of Object.entries({ sampleIntervalMs, maxSamples, maxFunctions })) {
    if (!(value > 0 && Number.isFinite(value))) {
      throw new AnalyticsOptionsError(`${name} must be above 0.`);
    }
  }
  const start = options.start ?? startBrowserProfile;
  const readable = { readable: true } as const;
  // `init` binds it for this run. Without it, the work runs without a profile.
  let begin: ((name: string) => (() => Promise<void>) | null) | null = null;

  return defineUnit({
    id: PROFILER_ID,
    requires: [{ target: ANALYTICS_ID, kind: 'optional' }],
    state: {
      initial: { available: null, running: false, taken: 0 } as IProfilerData,
      policy: { available: readable, running: readable, taken: readable },
    },
    init(ctx) {
      let analytics: IAnalyticsControl | undefined;
      let recording: IProfileRecording | null = null;
      let stopped = false;
      /** The session that collects now, or `null`. */
      const session = (): string | null => {
        const state = analytics?.views.state.getSnapshot();
        return state?.collecting ? state.sessionId : null;
      };
      // A grant that goes away and comes back has the same session, so count the changes.
      let last: string | null = null;
      let changes = 0;
      const follow = () => {
        const next = session();
        if (next === last) return;
        last = next;
        changes++;
      };
      let stopState: (() => void) | undefined;
      const stopAnalytics = ctx.watch<IAnalyticsControl>(ANALYTICS_ID, (control) => {
        analytics = control;
        stopState?.();
        stopState = control?.views.state.subscribe(follow);
        follow();
      });

      begin = (name) => {
        follow();
        const from = changes;
        const { available, running } = ctx.state.get();
        if (last === null || available === false || running) return null;
        if (sampleRate < 1 && ctx.random() >= sampleRate) return null;
        try {
          recording = start({ sampleInterval: sampleIntervalMs, maxBufferSize: maxSamples });
        } catch (error) {
          ctx.report(new ProfilerBlockedError(error));
        }
        const current = recording;
        ctx.state.update((s) => {
          s.available = current !== null;
          s.running = current !== null;
        });
        if (!current) return null;
        const startedAt = ctx.now();
        return async () => {
          const durationMs = ctx.now() - startedAt;
          recording = null;
          try {
            const trace = await current.stop();
            // The user can revoke the grant or sign out while the work runs.
            follow();
            if (stopped || changes !== from) return;
            analytics?.commands.track(PROFILE_EVENT, {
              profile: name,
              durationMs,
              intervalMs: current.sampleInterval,
              full: trace.samples.length >= maxSamples,
              ...summarizeProfile(trace, maxFunctions),
            });
            ctx.state.update((s) => void s.taken++);
          } catch (error) {
            if (!stopped) ctx.report(error);
          } finally {
            if (!stopped) ctx.state.update((s) => void (s.running = false));
          }
        };
      };
      return () => {
        stopped = true;
        begin = null;
        stopAnalytics();
        stopState?.();
        // The browser takes samples until the profile ends, so end it with the feature.
        recording?.stop().catch(() => {});
      };
    },
    control: (ctx) =>
      createControlInterface(ctx, {
        commands: {
          async profile<T>(name: string, work: () => T | Promise<T>): Promise<T> {
            const end = begin?.(name);
            try {
              return await work();
            } finally {
              void end?.(); // it reports its own errors, and the caller does not wait for it
            }
          },
        },
      }),
  });
}
