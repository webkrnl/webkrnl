/**
 * The conformance suite of `@webkrnl/diagnostics` in real browsers: the timers, the
 * copies of the values and the page events are the ones of the browser.
 */
import { expect, it } from 'vitest';

import { runDiagnosticsConformance } from '../src/conformance';

it('Diagnostics passes every rule', async () => {
  const report = await runDiagnosticsConformance({ timeoutMs: 20_000 });
  expect(
    report.results.filter((r) => r.outcome !== 'pass').map((r) => `${r.id}: ${r.detail}`),
  ).toEqual([]);
}, 60_000);
