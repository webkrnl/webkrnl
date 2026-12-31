# Examples: the profiler of Analytics

The profiler shows which functions use the time on the devices of your users. It needs the grant for `analytics`, a page with the header `Document-Policy: js-profiling`, and Chrome or Edge. In all other cases, the work runs without a profile.

## Find the slow function of a report

<!-- example id="diagnostics/analytics-profiler" runtime="any" -->

The totals of a sales report are slow for some users. The application measures the calculation, and the result goes to the telemetry endpoint as the event `profile`. In an app, leave out `start`: then the profiler of the browser makes the samples.

```ts file=main.ts
import { Kernel } from '@webkrnl/core';
import {
  createDiagnostics,
  createProfiler,
  type IAnalyticsControl,
  type IProfilerControl,
  type IProfileSummary,
} from '@webkrnl/diagnostics';
import { createSecurity, type IConsentControl } from '@webkrnl/security';

const kernel = new Kernel([
  createSecurity({ crypto: false }),
  createDiagnostics({
    analytics: {
      send: async (batch) => {
        for (const { name, properties } of batch.events) {
          const { samples, functions } = properties as unknown as IProfileSummary;
          console.log(name, properties.profile, 'samples:', samples);
          for (const f of functions) console.log(`  ${f.name}: self ${f.self}, total ${f.total}`);
        }
      },
      features: [
        createProfiler({
          // A stand-in for the browser, so the example always has the same samples.
          start: () => ({
            sampleInterval: 10,
            stop: async () => ({
              resources: ['https://shop.example/report.js'],
              frames: [
                { name: 'calculateTotals', resourceId: 0, line: 12, column: 1 },
                { name: 'parsePrice', resourceId: 0, line: 40, column: 1 },
              ],
              stacks: [{ frameId: 0 }, { frameId: 1, parentId: 0 }],
              samples: [0, 1, 1, 1].map((stackId, i) => ({ timestamp: i * 10, stackId })),
            }),
          }),
        }),
      ],
    },
  }),
]);
await kernel.start();
kernel.unit<IConsentControl>('security/consent').control!.commands.grant('analytics');
await new Promise((resolve) => setTimeout(resolve, 0)); // Analytics starts to collect

const profiler = kernel.unit<IProfilerControl>('diagnostics/analytics/profiler').control!;
const calculateTotals = (prices: string[]) => prices.reduce((sum, p) => sum + Number(p), 0);
const total = await profiler.commands.profile('totals', () => calculateTotals(['4', '38']));
console.log('total:', total);

await new Promise((resolve) => setTimeout(resolve, 0)); // the profile ends after the work
await kernel.unit<IAnalyticsControl>('diagnostics/analytics').control!.commands.flush();
await kernel.stop();
```

```text output
total: 42
profile totals samples: 4
  parsePrice: self 3, total 3
  calculateTotals: self 1, total 4
```
