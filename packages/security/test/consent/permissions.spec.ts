/**
 * The browser permissions in Consent.
 */
import { createTestPlatform } from '@webkrnl/core/testing';
import { describe, expect, it, vi } from 'vitest';

import {
  CONSENT_ID,
  createConsent,
  type IConsentControl,
  type IConsentOptions,
  type IPermissionQuery,
} from '../../src/consent';
import { createBrowserPermissions } from '../../src/consent/consent.io';

/** A `PermissionStatus` that the test changes. */
class FakeStatus extends EventTarget {
  listeners = 0;
  constructor(public state: string) {
    super();
  }
  override addEventListener(type: string, listener: () => void) {
    this.listeners++;
    super.addEventListener(type, listener);
  }
  override removeEventListener(type: string, listener: () => void) {
    this.listeners--;
    super.removeEventListener(type, listener);
  }
  set(state: string) {
    this.state = state;
    this.dispatchEvent(new Event('change'));
  }
}

async function setup(options: IConsentOptions) {
  const platform = createTestPlatform([createConsent(options)]);
  await platform.start();
  await platform.settle();
  return { platform, ...platform.unit<IConsentControl>(CONSENT_ID).control! };
}

describe('Consent and the browser permissions', () => {
  it('follows nothing without the option, and does not touch the browser', async () => {
    const query = vi.fn();
    const { platform, commands, views } = await setup({ permissionSource: { query } });
    expect(query).not.toHaveBeenCalled();
    expect(views.permissions.getSnapshot()).toEqual({});
    expect(commands.permission('camera')).toBe('unknown');
    expect(commands.permission('toString')).toBe('unknown');
    await platform.stop();
  });

  it('gives the descriptor to the browser as it is', async () => {
    const query = vi.fn(async (_: IPermissionQuery) => ({ state: 'granted' }));
    const { platform, views } = await setup({
      permissions: ['camera', { name: 'push', userVisibleOnly: true }],
      permissionSource: { query },
    });
    expect(query.mock.calls.map(([q]) => q)).toEqual([
      { name: 'camera' },
      { name: 'push', userVisibleOnly: true },
    ]);
    expect(views.permissions.getSnapshot()).toEqual({ camera: 'granted', push: 'granted' });
    await platform.stop();
  });

  it('starts while the browser did not answer yet', async () => {
    let answer!: (status: { state: string }) => void;
    const { platform, commands } = await setup({
      permissions: ['camera'],
      permissionSource: { query: () => new Promise((resolve) => (answer = resolve)) },
    });
    expect(platform.status(CONSENT_ID)).toBe('READY');
    expect(commands.permission('camera')).toBe('unknown');
    await platform.stop();
    answer({ state: 'granted' }); // the answer comes after the stop
    await Promise.resolve();
    expect(platform.errors).toEqual([]);
  });

  it('reads again when the page is shown, and keeps one listener', async () => {
    const statuses: FakeStatus[] = [];
    let state = 'prompt';
    let shown: () => void = () => {};
    const stopShow = vi.fn();
    const { platform, commands } = await setup({
      permissions: ['camera'],
      permissionSource: {
        query: async () => {
          statuses.push(new FakeStatus(state));
          return statuses.at(-1)!;
        },
        onShow: (listener) => {
          shown = listener;
          return stopShow;
        },
      },
    });
    expect(commands.permission('camera')).toBe('prompt');
    state = 'denied'; // the user changed it in the settings of the browser
    shown();
    await platform.settle();
    expect(commands.permission('camera')).toBe('denied');
    expect(statuses.map((s) => s.listeners)).toEqual([0, 1]);
    statuses[1]!.set('granted');
    expect(commands.permission('camera')).toBe('granted');
    await platform.stop();
    expect(statuses.map((s) => s.listeners)).toEqual([0, 0]);
    expect(stopShow).toHaveBeenCalledOnce();
  });

  it('does not store the permissions', async () => {
    const saved: unknown[] = [];
    const platform = createTestPlatform(
      [
        createConsent({
          permissions: ['camera'],
          permissionSource: { query: async () => ({ state: 'granted' }) },
        }),
      ],
      {
        persistence: {
          load: async () => undefined,
          save: async (_id: string, value: unknown) => void saved.push(value),
        } as never,
      },
    );
    await platform.start();
    platform.unit<IConsentControl>(CONSENT_ID).control!.commands.grantAll();
    await platform.settle();
    await platform.stop();
    expect(JSON.stringify(saved)).toContain('analytics');
    expect(JSON.stringify(saved)).not.toContain('camera');
  });
});

describe('createBrowserPermissions', () => {
  it('rejects without the Permissions API, and has no page in a worker', async () => {
    const source = createBrowserPermissions({} as typeof globalThis);
    await expect(source.query({ name: 'camera' })).rejects.toThrow(TypeError);
    expect(() => source.onShow!(() => {})()).not.toThrow();
  });

  it('calls the listener only when the page is shown', () => {
    const page = Object.assign(new EventTarget(), { visibilityState: 'hidden' });
    const source = createBrowserPermissions({ document: page } as unknown as typeof globalThis);
    const listener = vi.fn();
    const stop = source.onShow!(listener);
    page.dispatchEvent(new Event('visibilitychange'));
    expect(listener).not.toHaveBeenCalled();
    page.visibilityState = 'visible';
    page.dispatchEvent(new Event('visibilitychange'));
    stop();
    page.dispatchEvent(new Event('visibilitychange'));
    expect(listener).toHaveBeenCalledOnce();
  });
});
