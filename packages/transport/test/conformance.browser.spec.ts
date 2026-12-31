/**
 * The conformance suite of `@webkrnl/transport` in real browsers: the timers, the
 * copies of the payloads and the streams are the ones of the browser.
 */
import { expect, it } from 'vitest';

import { runTransportConformance } from '../src/conformance';

it('Transport passes every rule', async () => {
  const report = await runTransportConformance({ timeoutMs: 20_000 });
  expect(
    report.results.filter((r) => r.outcome !== 'pass').map((r) => `${r.id}: ${r.detail}`),
  ).toEqual([]);
}, 60_000);
