/**
 * @fileoverview
 * @summary The helpers of the conformance rules of `@webkrnl/branding`: boot Branding with stand-ins for its neighbors.
 * @description
 * The rules check Translation and the Design System, so Settings, Storage, Device, Network, the root element and the
 * media queries are small stand-ins here. They keep the ids and the commands that Branding uses.
 * @author MathAid
 */
import {
  createControlInterface,
  defineSubsystem,
  deriveView,
  type IControlInterface,
  type ISubsystemDefinition,
} from '@webkrnl/core';
import { assertRule } from '@webkrnl/core/conformance';
import { createTestSubsystem, withTestPlatform } from '@webkrnl/core/testing';

import { createBranding } from '../branding';
import { BRANDING_ID } from '../branding.const';
import { DESIGN_SYSTEM_ID } from '../design-system/design-system.const';
import { TRANSLATION_ID } from '../translation/translation.const';

import type {
  IBrandingSetup,
  IRunningBranding,
  ITestCatalogServer,
  ITestMedia,
  ITestRoot,
  ITestState,
} from './conformance.types';

/**
 * @summary Boots Branding with `setup`, runs `body`, and stops the kernel.
 * @returns {Promise<T>} The result of `body`.
 * @internal
 */
export function withBranding<T>(
  setup: IBrandingSetup,
  body: (branding: IRunningBranding) => T | Promise<T>,
): Promise<T> {
  const { translation, designSystem, units = [] } = setup;
  const branding = createBranding({
    translation: translation ? { languages: () => [], ...translation } : false,
    designSystem: designSystem ?? false,
  }) as unknown as ISubsystemDefinition;
  return withTestPlatform([...units, branding], {}, (platform) => {
    const control = <C extends IControlInterface>(id: string): C => {
      const found = platform.unit<C>(`${BRANDING_ID}/${id}`).control;
      assertRule(found !== undefined, `${BRANDING_ID}/${id} has no control.`);
      return found;
    };
    return body({
      platform,
      get translation() {
        return control<IRunningBranding['translation']>(TRANSLATION_ID);
      },
      get designSystem() {
        return control<IRunningBranding['designSystem']>(DESIGN_SYSTEM_ID);
      },
      sent: (eventId) =>
        platform.routed
          .filter((envelope) => envelope.eventId === eventId)
          .map((envelope) => envelope.payload),
    });
  });
}

/**
 * @summary Returns a promise that a rule opens, for work that must wait.
 * @internal
 */
export function gate(): { readonly opened: Promise<void>; open(): void } {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { opened, open: () => open() };
}

/**
 * @summary Returns the subsystem `state` with stand-ins for Settings, Storage and Device.
 * @param {object} [values] The settings and their values. Without them there is no Settings.
 * @param {Map<string, unknown>} [entries] The entries of an earlier page.
 * @internal
 */
export function testState(
  values?: Readonly<Record<string, unknown>>,
  entries = new Map<string, unknown>(),
): ITestState {
  let current = { ...values };
  let show: (() => void) | undefined;
  const set = (changes: Readonly<Record<string, unknown>>) => {
    current = { ...current, ...changes };
    show?.();
  };
  const settings = defineSubsystem({
    id: 'settings',
    scope: 'window',
    kind: 'featurized',
    state: { initial: { changes: 0 }, policy: { changes: { readable: true } } },
    init: (ctx) => void (show = () => ctx.state.update((state) => void state.changes++)),
    control: (ctx) =>
      createControlInterface(ctx, {
        commands: {
          keys: () => Object.keys(current),
          get: (key: string) => current[key],
          set: async (key: string, value: unknown) => {
            set({ [key]: value });
            return true;
          },
          update: async (changes: Readonly<Record<string, unknown>>) => {
            set(changes);
            return true;
          },
        },
        views: { values: deriveView(ctx.state.readable, () => current) },
      }),
  }) as unknown as ISubsystemDefinition;
  const storage = defineSubsystem({
    id: 'storage',
    scope: 'tab',
    kind: 'featurized',
    state: { initial: {} },
    control: (ctx) =>
      createControlInterface(ctx, {
        commands: {
          collection: () => ({
            get: async (key: string) => structuredClone(entries.get(key)),
            set: async (key: string, value: unknown) =>
              void entries.set(key, structuredClone(value)),
          }),
        },
      }),
  }) as unknown as ISubsystemDefinition;
  let online = true;
  let showOnline: (() => void) | undefined;
  const device = defineSubsystem({
    id: 'device',
    scope: 'window',
    kind: 'featurized',
    state: { initial: { online: true }, policy: { online: { readable: true } } },
    init(ctx) {
      showOnline = () => ctx.state.update((state) => void (state.online = online));
      showOnline();
    },
    control: (ctx) =>
      createControlInterface(ctx, { commands: {}, views: { state: ctx.state.readable } }),
  }) as unknown as ISubsystemDefinition;
  return {
    unit: createTestSubsystem({
      id: 'state',
      features: values ? [settings, storage, device] : [storage, device],
    }) as unknown as ISubsystemDefinition,
    entries,
    get: (key) => current[key],
    set,
    setOnline(next) {
      online = next;
      showOnline?.();
    },
  };
}

/**
 * @summary Returns a stand-in for the server of the catalogs.
 * @param {object} catalogs The messages by `<locale>/<namespace>`.
 * @internal
 */
export function testCatalogServer(
  catalogs: Readonly<Record<string, Readonly<Record<string, string>>>>,
): ITestCatalogServer {
  const server: Omit<ITestCatalogServer, 'unit'> = {
    catalogs: new Map(Object.entries(catalogs).map(([id, messages]) => [id, { messages }])),
    requests: [],
    faults: { status: null, hold: Promise.resolve() },
  };
  const request = async (config: {
    readonly url: string;
    readonly headers?: Readonly<Record<string, string>>;
  }) => {
    const id = new URL(config.url).pathname.slice(1).replace('.json', '');
    const known = config.headers?.['If-None-Match'] ?? null;
    server.requests.push([id, known]);
    await server.faults.hold;
    const found = server.catalogs.get(id);
    const etag = found?.etag;
    const changed = etag === undefined || etag !== known;
    const status = server.faults.status ?? (found ? (changed ? 200 : 304) : 404);
    return {
      status,
      data: status === 200 ? { ...found?.messages } : null,
      headers: etag === undefined ? {} : { etag },
    };
  };
  const network = defineSubsystem({
    id: 'network',
    scope: 'tab',
    kind: 'featurized',
    state: { initial: {} },
    control: (ctx) => createControlInterface(ctx, { commands: { request } }),
  }) as unknown as ISubsystemDefinition;
  return {
    ...server,
    unit: createTestSubsystem({
      id: 'transport',
      features: [network],
    }) as unknown as ISubsystemDefinition,
  };
}

/**
 * @summary Returns a stand-in for the root element.
 * @internal
 */
export function testRoot(attributes: Readonly<Record<string, string>> = {}): ITestRoot {
  const own = new Map(Object.entries(attributes));
  const properties = new Map<string, string>();
  return {
    properties,
    attributes: own,
    style: { setProperty: (name, value) => void properties.set(name, value) },
    getAttribute: (name) => own.get(name) ?? null,
    setAttribute: (name, value) => void own.set(name, value),
    removeAttribute: (name) => void own.delete(name),
  };
}

/**
 * @summary Returns a stand-in for the media queries. At the start, none of them matches.
 * @internal
 */
export function testMedia(): ITestMedia {
  const matching = new Set<string>();
  const listeners = new Set<{ readonly query: string; readonly listener: () => void }>();
  return {
    matchMedia: (query) => ({
      get matches() {
        return [...matching].some((part) => query.includes(part));
      },
      addEventListener: (_type, listener) => void listeners.add({ query, listener }),
      removeEventListener(_type, listener) {
        for (const entry of listeners)
          if (entry.query === query && entry.listener === listener) listeners.delete(entry);
      },
    }),
    set(part, matches) {
      if (matches) matching.add(part);
      else matching.delete(part);
      for (const { query, listener } of [...listeners]) if (query.includes(part)) listener();
    },
    get listeners() {
      return listeners.size;
    },
  };
}
