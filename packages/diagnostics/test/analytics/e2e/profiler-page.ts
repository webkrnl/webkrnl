/**
 * The page of `profiler.e2e.spec.ts`: it measures a function that needs about 300 ms.
 */
import { Kernel } from '@webkrnl/core';
import { createSecurity, type IConsentControl } from '@webkrnl/security';

import {
  createDiagnostics,
  createProfiler,
  type IAnalyticsControl,
  type IProfilerControl,
} from '../../../src';

let sum = 0;
function busyWork(until: number) {
  while (performance.now() < until) sum += Math.sqrt(sum + 1);
  return 'the result';
}

const run = async () => {
  const errors: string[] = [];
  const kernel = new Kernel(
    [
      createSecurity({ crypto: false }),
      createDiagnostics({
        logger: { browserReports: false },
        analytics: { send: async () => {}, features: [createProfiler()] },
      }),
    ],
    { onError: (error) => errors.push((error as Error).name) },
  );
  await kernel.start();
  kernel.unit<IConsentControl>('security/consent').control!.commands.grant('analytics');
  const profiler = kernel.unit<IProfilerControl>('diagnostics/analytics/profiler').control!;
  const analytics = kernel.unit<IAnalyticsControl>('diagnostics/analytics').control!;
  while (!analytics.views.state.getSnapshot().collecting)
    await new Promise((r) => setTimeout(r, 5));
  const profile = () => profiler.commands.profile('busy', () => busyWork(performance.now() + 300));
  const results = [await profile()];
  while (profiler.views.state.getSnapshot().running) await new Promise((r) => setTimeout(r, 5));
  const { events } = analytics.commands.snapshot();
  results.push(await profile());
  const { available } = profiler.views.state.getSnapshot();
  return {
    available,
    errors,
    results,
    hasProfiler: 'Profiler' in globalThis,
    events: events.map((event) => event.properties),
  };
};

(globalThis as { __profile?: unknown }).__profile = run();
