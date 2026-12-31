import { afterEach, describe, expect, it, vi } from 'vitest';

import { after, every, sleep } from '../src';

afterEach(() => {
  vi.useRealTimers();
});

describe('timer helpers', () => {
  it('after calls once, and its cleanup cancels the call', () => {
    vi.useFakeTimers();
    const run = vi.fn();
    after(100, run);
    const cancel = after(100, run);
    cancel();
    vi.advanceTimersByTime(100);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('every calls at each interval until its cleanup runs', () => {
    vi.useFakeTimers();
    const tick = vi.fn();
    const stop = every(50, tick, { unref: true });
    vi.advanceTimersByTime(150);
    stop();
    vi.advanceTimersByTime(150);
    expect(tick).toHaveBeenCalledTimes(3);
  });

  it('a delay above the limit of setTimeout (24.8 days) does not run at once', async () => {
    vi.useFakeTimers();
    const day = 86_400_000;
    const run = vi.fn();
    const tick = vi.fn();
    const awake = vi.fn();
    after(30 * day, run);
    const cancel = after(60 * day, run);
    const never = after(Infinity, run);
    const stop = every(30 * day, tick);
    void sleep(30 * day).then(awake);
    await vi.advanceTimersByTimeAsync(24 * day);
    expect([run, tick, awake].map((f) => f.mock.calls.length)).toEqual([0, 0, 0]);
    await vi.advanceTimersByTimeAsync(6 * day);
    expect([run, tick, awake].map((f) => f.mock.calls.length)).toEqual([1, 1, 1]);
    cancel(); // in its second part
    await vi.advanceTimersByTimeAsync(60 * day);
    expect(run).toHaveBeenCalledTimes(1);
    never();
    stop();
  });

  it('after settles the waitUntil promise when the call runs, and when it is cancelled', async () => {
    vi.useFakeTimers();
    const kept: Promise<unknown>[] = [];
    const waitUntil = (promise: Promise<unknown>) => void kept.push(promise);
    const settled = vi.fn();
    after(100, () => undefined, { waitUntil });
    const cancel = after(100, () => undefined, { waitUntil });
    kept.forEach((promise) => void promise.then(settled));
    await Promise.resolve();
    expect(settled).not.toHaveBeenCalled();
    cancel();
    await Promise.resolve();
    expect(settled).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(100);
    await Promise.resolve();
    expect(settled).toHaveBeenCalledTimes(2);
  });

  it('after settles the waitUntil promise when the call throws', async () => {
    vi.useFakeTimers();
    let kept: Promise<unknown> | undefined;
    after(
      10,
      () => {
        throw new Error('run failed');
      },
      { waitUntil: (promise) => (kept = promise) },
    );
    expect(() => vi.advanceTimersByTime(10)).toThrow('run failed');
    await expect(kept).resolves.toBeUndefined();
  });

  it('every settles the waitUntil promise only when it stops', async () => {
    vi.useFakeTimers();
    const settled = vi.fn();
    const stop = every(50, () => undefined, {
      waitUntil: (promise) => void promise.then(settled),
    });
    vi.advanceTimersByTime(500);
    await Promise.resolve();
    expect(settled).not.toHaveBeenCalled();
    stop();
    await Promise.resolve();
    expect(settled).toHaveBeenCalledTimes(1);
  });

  it('sleep resolves after the delay', async () => {
    vi.useFakeTimers();
    const done = vi.fn();
    const wait = sleep(200).then(done);
    vi.advanceTimersByTime(199);
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    await wait;
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('sleep rejects with the reason of the signal', async () => {
    const controller = new AbortController();
    const wait = sleep(10_000, controller.signal);
    controller.abort(new Error('stopped'));
    await expect(wait).rejects.toThrow('stopped');
    const aborted = AbortSignal.abort(new Error('early'));
    await expect(sleep(10, aborted)).rejects.toThrow('early');
  });
});
