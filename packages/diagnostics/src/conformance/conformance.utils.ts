/**
 * @fileoverview
 * @summary The helpers of the conformance rules of `@webkrnl/diagnostics`: boot Diagnostics with stand-ins for its neighbors.
 * @description
 * The rules check the Logger and Analytics, so Consent, Storage, Device, Settings, the Queue and the server are
 * small stand-ins here. They keep the ids and the commands that Diagnostics uses.
 * @author MathAid
 */
import {
  createControlInterface,
  defineSubsystem,
  deriveView,
  Kernel,
  type IControlInterface,
  type ISubsystemDefinition,
} from '@webkrnl/core';
import { assertRule } from '@webkrnl/core/conformance';
import { createTestAuth, createTestSubsystem } from '@webkrnl/core/testing';

import { ANALYTICS_ID } from '../analytics/analytics.const';
import { AnalyticsSendError } from '../analytics/analytics.error';
import type { IAnalyticsBatch } from '../analytics/analytics.types';
import { createDiagnostics } from '../diagnostics';
import { DIAGNOSTICS_ID } from '../diagnostics.const';
import { LOGGER_ID } from '../logger/logger.const';
import type { IObservedPacket } from '../logger/logger.types';

import type {
  IDiagnosticsSetup,
  IRunningDiagnostics,
  ITestEndpoint,
  ITestSecurity,
  ITestSource,
  ITestState,
} from './conformance.types';

/**
 * @summary Boots Diagnostics with `setup`, runs `body`, and stops the kernel.
 * @returns {Promise<T>} The result of `body`.
 * @internal
 */
export async function withDiagnostics<T>(
  setup: IDiagnosticsSetup,
  body: (diagnostics: IRunningDiagnostics) => T | Promise<T>,
): Promise<T> {
  const { logger, analytics, units = [], onError = () => {}, ...options } = setup;
  const diagnostics = createDiagnostics({
    // A report of the browser that runs the suite must not come between the entries of a rule.
    logger: { browserReports: false, ...logger },
    analytics,
  }) as unknown as ISubsystemDefinition;
  const kernel = new Kernel([...units, diagnostics], { ...options, onError });
  const unit = (id: string) => kernel.unit(`${DIAGNOSTICS_ID}/${id}`);
  const control = <C extends IControlInterface>(id: string): C => {
    const found = unit(id).control;
    assertRule(found !== undefined, `${DIAGNOSTICS_ID}/${id} has no control.`);
    return found as C;
  };
  await kernel.start();
  try {
    return await body({
      kernel,
      unit: (id) => kernel.unit(id),
      get logger() {
        return control<IRunningDiagnostics['logger']>(LOGGER_ID);
      },
      get analytics() {
        return control<IRunningDiagnostics['analytics']>(ANALYTICS_ID);
      },
    });
  } finally {
    await kernel.stop();
  }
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
 * @summary Returns the subsystem `security` with the test Auth unit and a stand-in for Consent.
 * @description The answer of the user stays when a unit is off, and two boots can use the same stand-in.
 * @internal
 */
export function testSecurity(granted?: boolean): ITestSecurity {
  let answer = granted;
  let show: (() => void) | undefined;
  const isGranted = (category: string) => category === 'analytics' && answer === true;
  const consent = defineSubsystem({
    id: 'consent',
    scope: 'window',
    kind: 'featurized',
    state: { initial: { answers: 0 }, policy: { answers: { readable: true } } },
    init: (ctx) => void (show = () => ctx.state.update((state) => void state.answers++)),
    control: (ctx) =>
      createControlInterface(ctx, {
        commands: { isGranted },
        views: {
          grants: deriveView(ctx.state.readable, () => ({ analytics: isGranted('analytics') })),
          pending: deriveView(ctx.state.readable, () =>
            answer === undefined ? ['analytics'] : [],
          ),
        },
      }),
  }) as unknown as ISubsystemDefinition;
  return {
    ...createTestAuth({ features: [consent] }),
    answer(value) {
      answer = value;
      show?.();
    },
  };
}

/**
 * @summary Returns the subsystem `state` with stand-ins for Storage, Device and Settings.
 * @internal
 */
export function testState(
  options: {
    readonly online?: boolean;
    /** The entries of an earlier page. */
    readonly entries?: Map<string, unknown>;
    readonly settings?: Readonly<Record<string, unknown>>;
  } = {},
): ITestState {
  const { entries = new Map<string, unknown>(), settings = {} } = options;
  const faults: ITestState['faults'] = { refuse: () => false, hold: Promise.resolve() };
  let cleared = 0;
  let online: ((value: boolean) => void) | undefined;

  const collection = ({ name }: { readonly name: string }) => {
    const prefix = `${name}:`;
    const own = () => [...entries].filter(([key]) => key.startsWith(prefix));
    return {
      /**
       * @summary Stores one value.
       * @throws {RangeError} When the rule refuses this value.
       */
      set: async (key: string, value: unknown) => {
        const copy = structuredClone(value);
        if (faults.refuse(copy)) throw new RangeError('Storage refuses this value.');
        await faults.hold;
        entries.set(prefix + key, copy);
      },
      delete: async (key: string) => void entries.delete(prefix + key),
      entries: async () =>
        own().map(([key, value]) => ({
          key: key.slice(prefix.length),
          value: structuredClone(value),
        })),
      clear: async () => {
        for (const [key] of own()) entries.delete(key);
        cleared += 1;
      },
    };
  };
  const storage = defineSubsystem({
    id: 'storage',
    scope: 'tab',
    kind: 'featurized',
    state: { initial: {} },
    control: (ctx) => createControlInterface(ctx, { commands: { collection } }),
  }) as unknown as ISubsystemDefinition;
  const device = defineSubsystem({
    id: 'device',
    scope: 'tab',
    kind: 'featurized',
    state: {
      initial: { online: options.online ?? true },
      policy: { online: { readable: true } },
    },
    init: (ctx) =>
      void (online = (value) => ctx.state.update((state) => void (state.online = value))),
    control: (ctx) => createControlInterface(ctx, {}),
  }) as unknown as ISubsystemDefinition;
  const values = defineSubsystem({
    id: 'settings',
    scope: 'window',
    kind: 'featurized',
    state: { initial: { settings }, policy: { settings: { readable: true } } },
    control: (ctx) =>
      createControlInterface(ctx, {
        views: { values: deriveView(ctx.state.readable, (state) => state.settings) },
      }),
  }) as unknown as ISubsystemDefinition;
  return {
    unit: createTestSubsystem({
      id: 'state',
      features: [device, values, storage],
    }) as unknown as ISubsystemDefinition,
    entries,
    faults,
    get cleared() {
      return cleared;
    },
    setOnline: (value) => online?.(value),
  };
}

/**
 * @summary Returns a stand-in for the analytics server.
 * @internal
 */
export function testEndpoint(): ITestEndpoint {
  const tried: IAnalyticsBatch[] = [];
  const accepted: string[] = [];
  let running = 0;
  let atOnce = 0;
  const endpoint: ITestEndpoint = {
    answer: 'accept',
    tried,
    accepted,
    get atOnce() {
      return atOnce;
    },
    /**
     * @summary Takes one batch.
     * @throws {AnalyticsSendError} When the rule set a status as the answer.
     */
    send: async (batch) => {
      const { answer } = endpoint;
      running += 1;
      atOnce = Math.max(atOnce, running);
      try {
        tried.push(JSON.parse(JSON.stringify(batch)) as IAnalyticsBatch);
        await Promise.resolve();
        if (answer === 'never') await new Promise(() => {});
        if (typeof answer === 'number') throw new AnalyticsSendError(answer);
        accepted.push(...batch.events.map((event) => event.name));
      } finally {
        running -= 1;
      }
    },
  };
  return endpoint;
}

/**
 * @summary Returns a stand-in for a feature of Transport that shows its packets to observers.
 * @internal
 */
export function testSource(id: 'queue' | 'notification'): ITestSource {
  const observers = new Set<(packet: IObservedPacket) => void>();
  const observe = (observer: (packet: IObservedPacket) => void) => {
    observers.add(observer);
    return () => void observers.delete(observer);
  };
  return {
    feature: defineSubsystem({
      id,
      scope: 'tab',
      kind: 'featurized', // the real ones cannot be off: a rule turns this one off to start it later
      state: { initial: {} },
      control: (ctx) => createControlInterface(ctx, { commands: { observe } }),
    }) as unknown as ISubsystemDefinition,
    get observers() {
      return observers.size;
    },
    emit(packet) {
      const whole = {
        messageId: 'm1',
        traceId: 't1',
        eventId: 'orders:load',
        source: 'app',
        outcome: 'delivered',
        reason: null,
        trail: { entries: [], dropped: 0 },
        ...packet,
      } as unknown as IObservedPacket;
      for (const observer of [...observers]) observer(whole);
    },
  };
}
