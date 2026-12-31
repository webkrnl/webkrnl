/**
 * The conformance suite of `@webkrnl/branding` in real browsers: the catalogs are
 * compiled in the worker, and the formats are the ones of the browser.
 */
import { expect, it } from 'vitest';

import { runBrandingConformance } from '../src/conformance';

it('Branding passes every rule', async () => {
  const report = await runBrandingConformance({ timeoutMs: 20_000 });
  expect(
    report.results.filter((r) => r.outcome !== 'pass').map((r) => `${r.id}: ${r.detail}`),
  ).toEqual([]);
}, 60_000);
