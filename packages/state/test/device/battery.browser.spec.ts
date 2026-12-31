/**
 * The memory and the battery in Device, with the real browser.
 */
import { createTestPlatform } from '@webkrnl/core/testing';
import { expect, it } from 'vitest';

import { DEVICE_ID, createDevice, type IDeviceControl } from '../../src/device';

it('shows what the browser gives, and null for the rest', async () => {
  const platform = createTestPlatform([
    createDevice({ battery: true, tabIdentity: false, tabCount: false }),
  ]);
  await platform.start();
  const { state } = platform.unit<IDeviceControl>(DEVICE_ID).control!.views;
  const browser = navigator as Navigator & { deviceMemory?: number; getBattery?: unknown };
  expect(state.getSnapshot().memory).toBe(browser.deviceMemory ?? null);
  if (typeof browser.getBattery === 'function') {
    await expect.poll(() => state.getSnapshot().battery).not.toBeNull();
    const { level, charging } = state.getSnapshot().battery!;
    expect(level).toBeGreaterThanOrEqual(0);
    expect(level).toBeLessThanOrEqual(1);
    expect(typeof charging).toBe('boolean');
  } else {
    expect(state.getSnapshot().battery).toBeNull();
  }
  expect(platform.errors).toEqual([]);
  await platform.stop();
});
