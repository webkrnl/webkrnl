/**
 * The conformance suite of `@webkrnl/state` in real browsers, with each persistent
 * backend that the browser has. The runs with OPFS and Cache check that two tabs without a shared
 * coordinator keep the entries of each other.
 */
import type { ISubsystemDefinition } from '@webkrnl/core';
import { createTestPlatform } from '@webkrnl/core/testing';
import { describe, expect, it } from 'vitest';

import { createStorage, type IStorageControl, type TBackendKind } from '../src';
import { runStateConformance } from '../src/conformance';

/** Boots Storage on the main thread with one backend, like a tab of a browser without shared workers. */
async function tab(database: string, backend: TBackendKind) {
  const platform = createTestPlatform([
    createStorage({
      domain: 'test',
      database,
      hosts: ['virtual'],
      backends: [backend, 'memory'],
      keys: null,
      quota: false,
    }) as ISubsystemDefinition,
  ]);
  await platform.start();
  const { commands, views } = platform.unit<IStorageControl>('storage').control!;
  return {
    platform,
    backend: views.state.getSnapshot().backend,
    notes: commands.collection<string>({ name: 'notes' }),
  };
}

describe.each(['indexeddb', 'opfs', 'cache'] as const)('State with %s', (backend) => {
  it('passes every rule', async (context) => {
    const probe = await tab(`probe-${crypto.randomUUID()}`, backend);
    await probe.platform.stop();
    if (probe.backend !== backend) return context.skip(`This browser has no ${backend}.`);
    const report = await runStateConformance({
      storage: { backends: [backend] },
      timeoutMs: 20_000,
    });
    expect(
      report.results.filter((r) => r.outcome === 'fail').map((r) => `${r.id}: ${r.detail}`),
    ).toEqual([]);
  }, 60_000);

  it('keeps the entries of two tabs', async (context) => {
    const database = `two-tabs-${crypto.randomUUID()}`;
    const [first, second] = [await tab(database, backend), await tab(database, backend)];
    if (first.backend !== backend) {
      await Promise.all([first.platform.stop(), second.platform.stop()]);
      return context.skip(`This browser has no ${backend}.`);
    }
    await Promise.all(
      Array.from({ length: 10 }, (_, i) => [
        first.notes.set(`a${i}`, 'first'),
        second.notes.set(`b${i}`, 'second'),
      ]).flat(),
    );
    expect(await first.notes.count()).toBe(20);
    expect(await second.notes.count()).toBe(20);
    await Promise.all([first.platform.stop(), second.platform.stop()]);

    const next = await tab(database, backend);
    expect(await next.notes.count()).toBe(20);
    await next.notes.clear();
    await next.platform.stop();
  });
});
