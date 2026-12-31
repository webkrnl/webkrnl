/**
 * The profiler of Analytics.
 */
import { createTestPlatform } from '@webkrnl/core/testing';
import { createSecurity, type IConsentControl } from '@webkrnl/security';
import { describe, expect, it, vi } from 'vitest';

import {
  AnalyticsOptionsError,
  createDiagnostics,
  createProfiler,
  ProfilerBlockedError,
  summarizeProfile,
  type IAnalyticsControl,
  type IProfilerControl,
  type IProfilerOptions,
  type IProfileTrace,
} from '../../src';

/** `render` calls `sort`, which calls itself. The third sample is idle. */
const TRACE: IProfileTrace = {
  resources: ['https://app.example/app.js?v=3#x'],
  frames: [
    { name: 'render', resourceId: 0, line: 3, column: 9 },
    { name: 'sort', resourceId: 0, line: 20, column: 1 },
    { name: 'Array.map' },
  ],
  stacks: [
    { frameId: 0 },
    { frameId: 1, parentId: 0 },
    { frameId: 1, parentId: 1 },
    { frameId: 2, parentId: 0 },
  ],
  samples: [
    { timestamp: 1, stackId: 2 },
    { timestamp: 2, stackId: 1 },
    { timestamp: 3 },
    { timestamp: 4, stackId: 3 },
    { timestamp: 5, stackId: 0 },
  ],
};

describe('summarizeProfile', () => {
  it('counts each function, one time for each sample, and cleans the URL', () => {
    const url = 'https://app.example/app.js';
    expect(summarizeProfile(TRACE, 20)).toEqual({
      samples: 5,
      idle: 1,
      functions: [
        { name: 'sort', url, line: 20, column: 1, self: 2, total: 2 },
        { name: 'render', url, line: 3, column: 9, self: 1, total: 4 },
        { name: 'Array.map', url: null, line: null, column: null, self: 1, total: 1 },
      ],
    });
    expect(summarizeProfile(TRACE, 1).functions.map((f) => f.name)).toEqual(['sort']);
  });

  it('accepts an empty trace, and a stack that is not there', () => {
    const empty = { frames: [], resources: [], stacks: [], samples: [] };
    expect(summarizeProfile(empty, 5)).toEqual({ samples: 0, idle: 0, functions: [] });
    const broken = { ...empty, samples: [{ timestamp: 1, stackId: 7 }] };
    expect(summarizeProfile(broken, 5).functions).toEqual([]);
  });
});

describe('createProfiler', () => {
  it.each([{ sampleRate: 2 }, { sampleRate: NaN }, { maxSamples: 0 }, { sampleIntervalMs: -1 }])(
    'refuses %j',
    (options) => expect(() => createProfiler(options)).toThrow(AnalyticsOptionsError),
  );

  async function setup(options: IProfilerOptions, granted = true) {
    const platform = createTestPlatform([
      createSecurity({ crypto: false }),
      createDiagnostics({
        logger: { browserReports: false },
        analytics: { send: async () => {}, features: [createProfiler(options)] },
      }),
    ]);
    await platform.start();
    const consent = platform.unit<IConsentControl>('security/consent').control!;
    if (granted) consent.commands.grant('analytics');
    await platform.settle();
    return {
      platform,
      consent,
      profiler: platform.unit<IProfilerControl>('diagnostics/analytics/profiler').control!,
      events: () =>
        platform
          .unit<IAnalyticsControl>('diagnostics/analytics')
          .control!.commands.snapshot()
          .events.filter((event) => event.name === 'profile'),
    };
  }
  const recording = (trace = TRACE) => ({ sampleInterval: 16, stop: vi.fn(async () => trace) });

  it('sends the result to Analytics, with the real interval of the browser', async () => {
    const start = vi.fn(() => recording());
    const { platform, profiler, events } = await setup({ start, maxSamples: 5, maxFunctions: 1 });
    expect(await profiler.commands.profile('totals', () => 42)).toBe(42);
    await platform.settle();
    expect(start).toHaveBeenCalledWith({ sampleInterval: 10, maxBufferSize: 5 });
    expect(events().map((event) => event.properties)).toEqual([
      expect.objectContaining({ profile: 'totals', intervalMs: 16, full: true, samples: 5 }),
    ]);
    expect(profiler.views.state.getSnapshot()).toEqual({
      available: true,
      running: false,
      taken: 1,
    });
    await platform.stop();
  });

  it('starts no profile without the grant, or outside the sample', async () => {
    const start = vi.fn(() => recording());
    const refused = await setup({ start }, false);
    expect(await refused.profiler.commands.profile('a', async () => 'done')).toBe('done');
    await refused.platform.stop();
    const outside = await setup({ start, sampleRate: 0 });
    expect(await outside.profiler.commands.profile('a', async () => 'done')).toBe('done');
    await outside.platform.stop();
    expect(start).not.toHaveBeenCalled();
  });

  it('makes one profile at a time, and gives back the error of the work', async () => {
    const start = vi.fn(() => recording());
    const { platform, profiler, events } = await setup({ start });
    const outer = profiler.commands.profile('outer', async () => {
      await profiler.commands.profile('inner', () => {});
      throw new Error('the work failed');
    });
    await expect(outer).rejects.toThrow('the work failed');
    await platform.settle();
    expect(start).toHaveBeenCalledOnce();
    expect(events().map((event) => event.properties.profile)).toEqual(['outer']);
    await platform.stop();
  });

  it('reports a refusal of the browser one time, and does not try again', async () => {
    const start = vi.fn(() => {
      throw new DOMException('no header', 'NotAllowedError');
    });
    const { platform, profiler } = await setup({ start });
    expect(await profiler.commands.profile('a', () => 1)).toBe(1);
    expect(await profiler.commands.profile('b', () => 2)).toBe(2);
    expect(start).toHaveBeenCalledOnce();
    expect(platform.errors.map((entry) => entry.error)).toEqual([expect.any(ProfilerBlockedError)]);
    expect(profiler.views.state.getSnapshot().available).toBe(false);
    await platform.stop();
  });

  it('is quiet in a browser without a profiler', async () => {
    const { platform, profiler } = await setup({ start: () => null });
    expect(await profiler.commands.profile('a', () => 1)).toBe(1);
    expect(profiler.views.state.getSnapshot().available).toBe(false);
    expect(platform.errors).toEqual([]);
    await platform.stop();
  });

  it.each([false, true])(
    'deletes the result after a revocation during the work, also with a new grant: %s',
    async (again) => {
      const { platform, profiler, consent, events } = await setup({ start: () => recording() });
      await profiler.commands.profile('a', async () => {
        consent.commands.revoke('analytics');
        await platform.settle();
        if (again) consent.commands.grant('analytics');
        await platform.settle();
      });
      await platform.settle();
      expect(events()).toEqual([]);
      expect(profiler.views.state.getSnapshot()).toMatchObject({ running: false, taken: 0 });
      await platform.stop();
    },
  );

  it('ends a profile when the feature stops, and the work goes on', async () => {
    const current = recording();
    const { platform, profiler } = await setup({ start: () => current });
    let finish: (value: string) => void = () => {};
    const work = profiler.commands.profile('a', () => new Promise<string>((r) => (finish = r)));
    await platform.stop();
    expect(current.stop).toHaveBeenCalledOnce();
    finish('done');
    expect(await work).toBe('done');
    expect(platform.errors).toEqual([]);
  });
});
