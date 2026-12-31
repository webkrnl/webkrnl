/**
 * The memory and the battery in Device.
 */
import { createTestPlatform } from '@webkrnl/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  DEVICE_ID,
  createBrowserEnvironment,
  createDevice,
  type IDeviceControl,
} from '../../src/device';

class FakeBattery extends EventTarget {
  level = 0.5;
  charging = false;
  set(type: 'levelchange' | 'chargingchange', next: { level?: number; charging?: boolean }) {
    Object.assign(this, next);
    this.dispatchEvent(new Event(type));
  }
}

/** A page of Chrome with this `navigator`. */
const page = (navigator: object) =>
  Object.assign(new EventTarget(), { navigator }) as unknown as typeof globalThis;

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => vi.unstubAllGlobals());

describe('createBrowserEnvironment', () => {
  it('gives null in a browser without the two APIs', async () => {
    const environment = createBrowserEnvironment(page({ onLine: true }), { battery: true });
    const listener = vi.fn();
    const stop = environment.subscribe(listener);
    await tick();
    expect([environment.memory!(), environment.battery!()]).toEqual([null, null]);
    expect(listener).not.toHaveBeenCalled();
    expect(stop).not.toThrow();
  });

  it('does not ask for the battery without the option', () => {
    const getBattery = vi.fn();
    const environment = createBrowserEnvironment(page({ deviceMemory: 8, getBattery }));
    environment.subscribe(() => {})();
    expect(environment.memory!()).toBe(8);
    expect(getBattery).not.toHaveBeenCalled();
  });

  it('follows the battery until the last call', async () => {
    const battery = new FakeBattery();
    const environment = createBrowserEnvironment(page({ getBattery: async () => battery }), {
      battery: true,
    });
    const listener = vi.fn();
    const stop = environment.subscribe(listener);
    await tick();
    expect(environment.battery!()).toEqual({ level: 0.5, charging: false });
    battery.set('chargingchange', { charging: true });
    battery.set('levelchange', { level: 0.6 });
    expect(environment.battery!()).toEqual({ level: 0.6, charging: true });
    expect(listener).toHaveBeenCalledTimes(3);
    stop();
    battery.set('levelchange', { level: 0.7 });
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it('stays quiet when a policy blocks the battery, or when the answer comes after the stop', async () => {
    const refused = createBrowserEnvironment(
      page({ getBattery: () => Promise.reject(new DOMException('no', 'NotAllowedError')) }),
      { battery: true },
    );
    refused.subscribe(() => {});
    await tick();
    expect(refused.battery!()).toBeNull();

    const battery = new FakeBattery();
    const late = createBrowserEnvironment(page({ getBattery: async () => battery }), {
      battery: true,
    });
    const listener = vi.fn();
    late.subscribe(listener)();
    await tick();
    battery.set('levelchange', { level: 0.1 });
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('Device', () => {
  it('reads the battery of the browser only with the option battery', async () => {
    const battery = new FakeBattery();
    vi.stubGlobal('addEventListener', () => {});
    vi.stubGlobal('removeEventListener', () => {});
    vi.stubGlobal('navigator', { onLine: true, deviceMemory: 2, getBattery: async () => battery });
    const read = async (options: { battery?: boolean }) => {
      const platform = createTestPlatform([
        createDevice({ tabIdentity: false, tabCount: false, ...options }),
      ]);
      await platform.start();
      await tick();
      const { state } = platform.unit<IDeviceControl>(DEVICE_ID).control!.views;
      const { memory, battery: found } = state.getSnapshot();
      await platform.stop();
      return { memory, battery: found };
    };
    expect(await read({})).toEqual({ memory: 2, battery: null });
    expect(await read({ battery: true })).toEqual({
      memory: 2,
      battery: { level: 0.5, charging: false },
    });
  });
});
