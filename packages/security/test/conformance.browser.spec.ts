/**
 * The conformance suite of `@webkrnl/security` in real browsers, with Crypto on the
 * main thread and in its workers. The keys are in the real IndexedDB, so no rule is skipped.
 */
import { describe, expect, it } from 'vitest';

import { runSecurityConformance } from '../src/conformance';

describe.each([
  ['the main thread', ['virtual']],
  ['a dedicated worker', ['dedicated', 'virtual']],
  ['a shared worker', ['shared', 'dedicated', 'virtual']],
] as const)('Security with Crypto on %s', (_name, hosts) => {
  it('passes every rule', async () => {
    const report = await runSecurityConformance({ crypto: { hosts }, timeoutMs: 20_000 });
    expect(
      report.results.filter((r) => r.outcome !== 'pass').map((r) => `${r.id}: ${r.detail}`),
    ).toEqual([]);
  }, 60_000);
});
