/**
 * @fileoverview
 * @summary The conformance rules of Device: `STA-01` to `STA-14`, and `STA-52`.
 * @description The text, the source and the procedure of each rule are in `docs/CONFORMANCE.md`.
 * @author MathAid
 */
import {
  IMPORTANCE,
  createControlInterface,
  defineSubsystem,
  type IControlInterface,
  type ISubsystemDefinition,
  type TImportance,
} from '@webkrnl/core';
import {
  assertRule,
  assertSame,
  assertThrows,
  waitUntil,
  type IConformanceRule,
} from '@webkrnl/core/conformance';
import { createTestPlatform } from '@webkrnl/core/testing';

import { DEVICE_ID, REACHABILITY_ID } from '../../device/device.const';
import { ProbeUrlError } from '../../device/device.error';
import type {
  IDeviceControl,
  IDeviceOptions,
  IReachabilityControl,
  TPlatformStatus,
  TTabIdStorage,
} from '../../device/device.types';
import { createStaticEnvironment } from '../../device/environment';
import { createReachabilityProbe } from '../../device/reachability';
import { createState } from '../../state';
import { privateChannel } from '../conformance.io';
import type { IRunningState } from '../conformance.types';
import { fullId, smallUnit, withState } from '../conformance.utils';

/** The URL of the probe in the rules. No rule sends a real request to it. */
const PROBE_URL = 'https://health.example.test/health';

/** Each importance level, from the most important. */
const importances = (): TImportance[] => Object.values(IMPORTANCE);

const statusOf = (device: IDeviceControl): TPlatformStatus =>
  device.views.state.getSnapshot().status;

/** The importance levels that Device admits now. */
const admitted = (device: IDeviceControl): TImportance[] =>
  importances().filter((importance) => device.commands.canAccept(importance));

/** A unit that goes to BUSY and back on a command. */
type TWorkerControl = IControlInterface & { readonly commands: { busy(on: boolean): void } };
function busyUnit(): ISubsystemDefinition {
  return defineSubsystem({
    id: 'worker',
    scope: 'tab',
    kind: 'featurized',
    state: { initial: {} },
    control: (ctx) =>
      createControlInterface(ctx, { commands: { busy: (on: boolean) => ctx.busy(on) } }),
  }) as unknown as ISubsystemDefinition;
}
const setBusy = async (state: IRunningState, on: boolean) => {
  state.platform.unit<TWorkerControl>('worker').control!.commands.busy(on);
  await state.platform.settle();
};

/** A tab storage in memory, with a copy for a duplicated tab. */
function tabStorage(entries: Iterable<readonly [string, string]> = []) {
  const map = new Map(entries);
  const storage: TTabIdStorage = {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
  };
  return { storage, copy: () => tabStorage(map).storage };
}

/** Device with the probe, whose requests go to `answer`. */
function withProbe<T>(
  answer: () => Promise<unknown>,
  environment: ReturnType<typeof createStaticEnvironment>,
  body: (state: IRunningState, probe: IReachabilityControl) => Promise<T>,
): Promise<T> {
  const probe = createReachabilityProbe({ url: PROBE_URL, fetch: answer, environment });
  return withState({ device: { environment, features: [probe as never] } }, (state) =>
    body(
      state,
      state.platform.unit<IReachabilityControl>(`${fullId(DEVICE_ID)}/${REACHABILITY_ID}`).control!,
    ),
  );
}

/**
 * @summary Returns the rules of Device, in the order of `docs/CONFORMANCE.md`.
 * @returns {readonly IConformanceRule[]} The rules.
 * @internal
 */
export function deviceRules(): readonly IConformanceRule[] {
  return [
    {
      id: 'STA-01',
      level: 'must',
      title: 'The status is INITIALIZING while a unit starts, and IDLE when all units run.',
      async run() {
        let open = () => {};
        const gate = new Promise<void>((resolve) => (open = resolve));
        const platform = createTestPlatform([
          createState({
            device: {
              environment: createStaticEnvironment(),
              tabIdentity: false,
              tabCount: false,
            },
            settings: false,
            storage: false,
            sync: false,
          }) as unknown as ISubsystemDefinition,
          smallUnit('slow', { init: () => gate }),
        ]);
        const started = platform.start();
        const device = () => platform.unit<IDeviceControl>(fullId(DEVICE_ID)).control;
        try {
          await waitUntil(
            () => platform.status('slow') === 'INITIALIZING' && device() !== undefined,
            'The start of the slow unit',
          );
          await platform.settle();
          assertSame(statusOf(device()!), 'INITIALIZING', 'The status during the start');
          open();
          await started;
          await platform.settle();
          assertSame(statusOf(device()!), 'IDLE', 'The status after the start');
        } finally {
          open();
          await started;
          await platform.stop();
        }
      },
    },
    {
      id: 'STA-02',
      level: 'must',
      title:
        'The status is DEGRADED while a unit is FAILED, is DEGRADED, or waits for a dependency.',
      async run() {
        const fail = () => Promise.reject(new Error('failed on purpose'));
        const cases: Record<string, ISubsystemDefinition> = {
          failed: smallUnit('broken', { init: fail }),
          degraded: smallUnit('partial', { features: [smallUnit('extra', { init: fail })] }),
          waiting: smallUnit('lonely', { requires: [{ target: 'missing' }] }),
        };
        for (const [name, unit] of Object.entries(cases)) {
          await withState({ units: [unit] }, (state) =>
            assertSame(statusOf(state.device), 'DEGRADED', `The status with a ${name} unit`),
          );
        }
      },
    },
    {
      id: 'STA-03',
      level: 'must',
      title:
        'The status is BUSY while a unit is BUSY, and while the pending work is above the threshold.',
      run: () =>
        withState({ device: { busyThreshold: 2 }, units: [busyUnit()] }, async (state) => {
          await setBusy(state, true);
          assertSame(statusOf(state.device), 'BUSY', 'The status with a busy unit');
          await setBusy(state, false);
          assertSame(statusOf(state.device), 'IDLE', 'The status after the busy unit');
          for (const id of ['a', 'b']) begin(state.device, id, 'MEDIUM');
          assertSame(statusOf(state.device), 'IDLE', 'The status at the threshold');
          begin(state.device, 'c', 'MEDIUM');
          assertSame(statusOf(state.device), 'BUSY', 'The status above the threshold');
          state.device.commands.endWork('c');
          assertSame(statusOf(state.device), 'IDLE', 'The status after the end of the work');
        }),
    },
    {
      id: 'STA-04',
      level: 'must',
      title:
        'Device admits everything while IDLE, no LOW work while DEGRADED, and only CRITICAL work while BUSY.',
      async run() {
        await withState({ units: [busyUnit()] }, async (state) => {
          assertSame(admitted(state.device), importances(), 'The admitted work while IDLE');
          await setBusy(state, true);
          assertSame(admitted(state.device), ['CRITICAL'], 'The admitted work while BUSY');
        });
        const lonely = smallUnit('lonely', { requires: [{ target: 'missing' }] });
        await withState({ units: [lonely] }, (state) =>
          assertSame(
            admitted(state.device),
            ['CRITICAL', 'HIGH', 'MEDIUM'],
            'The admitted work while DEGRADED',
          ),
        );
      },
    },
    {
      id: 'STA-05',
      level: 'must',
      title:
        'beginWork records admitted work until endWork, and it records nothing for work that Device refuses.',
      run: () =>
        withState({ units: [busyUnit()] }, async (state) => {
          const { device } = state;
          const pending = () => device.views.state.getSnapshot().pending.map((work) => work.id);
          assertSame(begin(device, 'import', 'HIGH'), true, 'The answer for admitted work');
          assertSame(pending(), ['import'], 'The pending work');
          await setBusy(state, true);
          assertSame(begin(device, 'report', 'HIGH'), false, 'The answer for refused work');
          assertSame(pending(), ['import'], 'The pending work after the refusal');
          device.commands.endWork('import');
          assertSame(pending(), [], 'The pending work after endWork');
        }),
    },
    {
      id: 'STA-06',
      level: 'must',
      title: 'online and visible follow the environment.',
      run: () =>
        withState({}, async ({ device, environment, platform }) => {
          const read = () => {
            const { online, visible } = device.views.state.getSnapshot();
            return { online, visible };
          };
          for (const next of [
            { online: false, visible: true },
            { online: false, visible: false },
            { online: true, visible: true },
          ]) {
            environment.set(next);
            await platform.settle();
            assertSame(read(), next, 'The state of the environment');
          }
        }),
    },
    {
      id: 'STA-07',
      level: 'must',
      title:
        'setReachable(false) makes online false while the environment is online, and setReachable(null) removes it.',
      run: () =>
        withState({}, ({ device }) => {
          const read = () => {
            const { online, reachable } = device.views.state.getSnapshot();
            return { online, reachable };
          };
          device.commands.setReachable(false);
          assertSame(read(), { online: false, reachable: false }, 'The state after false');
          device.commands.setReachable(true);
          assertSame(read(), { online: true, reachable: true }, 'The state after true');
          device.commands.setReachable(false);
          device.commands.setReachable(null);
          assertSame(read(), { online: true, reachable: null }, 'The state after null');
        }),
    },
    {
      id: 'STA-08',
      level: 'must',
      title: 'After the stop the status is STOPPED, and Device admits no work.',
      async run() {
        const device = await withState({}, (state) => state.device);
        assertSame(statusOf(device), 'STOPPED', 'The status after the stop');
        assertSame(admitted(device), [], 'The admitted work after the stop');
      },
    },
    {
      id: 'STA-09',
      level: 'must',
      title: 'A tab keeps its id after a reload.',
      async run() {
        const { storage } = tabStorage();
        const tabIdentity = { storage, locks: null, page: null, channel: () => null };
        const load = () =>
          withState(
            { device: { tabIdentity } },
            ({ device }) => device.views.state.getSnapshot().tabId,
          );
        const first = await load();
        assertRule(first.length > 0, 'The tab has no id.');
        assertSame(await load(), first, 'The id after the reload');
      },
    },
    {
      id: 'STA-10',
      level: 'must',
      title: 'A duplicated tab gets an id of its own.',
      async run() {
        const channel = privateChannel();
        const original = tabStorage();
        // The answer of the live tab ends the probe, so the limit can be long.
        const identity = (storage: TTabIdStorage): IDeviceOptions => ({
          tabIdentity: { storage, channel, locks: null, page: null, probeTimeoutMs: 2_000 },
        });
        const idOf = (state: IRunningState) => state.device.views.state.getSnapshot().tabId;
        await withState({ device: identity(original.storage) }, async (first) => {
          await withState({ device: identity(original.copy()) }, (second) => {
            assertRule(idOf(second) !== '', 'The duplicated tab has no id.');
            assertRule(idOf(second) !== idOf(first), `Both tabs have the id ${idOf(first)}.`);
          });
        });
      },
    },
    {
      id: 'STA-11',
      level: 'must',
      title: 'tabs is the number of open tabs, and it goes down when a tab closes.',
      async run() {
        const channel = privateChannel();
        const tab = (): IDeviceOptions => ({
          tabIdentity: {
            storage: tabStorage().storage,
            locks: null,
            page: null,
            channel: () => null,
          },
          tabCount: { channel, locks: null, page: null },
        });
        const tabs = (state: IRunningState) => state.device.views.state.getSnapshot().tabs;
        await withState({ device: tab() }, async (first) => {
          assertSame(tabs(first), 1, 'The count with one tab');
          await withState({ device: tab() }, async (second) => {
            await waitUntil(
              () => tabs(first) === 2 && tabs(second) === 2,
              'The count of two in both tabs',
            );
          });
          await waitUntil(() => tabs(first) === 1, 'The count of one after the close');
        });
      },
    },
    {
      id: 'STA-12',
      level: 'must',
      title:
        'With the probe, any answer of the server counts as reached, and a failed request makes online false.',
      async run() {
        const environment = createStaticEnvironment();
        let answer: () => Promise<unknown> = async () => ({ status: 500 });
        await withProbe(
          () => answer(),
          environment,
          async ({ device, platform }, probe) => {
            const read = () => {
              const { online, reachable } = device.views.state.getSnapshot();
              return { online, reachable };
            };
            await probe.commands.check();
            assertSame(read(), { online: true, reachable: true }, 'The state after an answer 500');
            answer = () => Promise.reject(new TypeError('no connection'));
            await probe.commands.check();
            assertSame(
              read(),
              { online: false, reachable: false },
              'The state after a failed request',
            );
            await platform.unit(`${fullId(DEVICE_ID)}/${REACHABILITY_ID}`).disable('conformance');
            assertSame(read(), { online: true, reachable: null }, 'The state without the probe');
          },
        );
      },
    },
    {
      id: 'STA-13',
      level: 'must',
      title: 'The probe sends no request on its own while the page is hidden or offline.',
      async run() {
        const environment = createStaticEnvironment({ online: false });
        let requests = 0;
        await withProbe(
          async () => ({ status: 200, count: ++requests }),
          environment,
          async ({ platform }) => {
            await platform.settle();
            assertSame(requests, 0, 'The number of requests while offline');
            environment.set({ online: true, visible: false });
            await platform.settle();
            assertSame(requests, 0, 'The number of requests while hidden');
            environment.set({ visible: true });
            await waitUntil(() => requests === 1, 'The request after the page is shown');
          },
        );
      },
    },
    {
      id: 'STA-14',
      level: 'must',
      title:
        'The probe refuses a local host, a URL with a password, and a URL that is not http: or https:.',
      async run() {
        for (const url of [
          'http://localhost:3000/health',
          'http://api.localhost/health',
          'http://127.0.0.1/health',
          'http://[::1]/health',
          'https://user:secret@api.example.test/health',
          'ftp://api.example.test/health',
          '/health',
        ]) {
          await assertThrows(() => createReachabilityProbe({ url }), ProbeUrlError, url);
        }
      },
    },
    {
      id: 'STA-52',
      level: 'must',
      title:
        'Device shows the memory and the battery of the environment, and null when it does not give them. A low battery does not change the status.',
      run: async () => {
        await withState({}, ({ device, environment }) => {
          const read = () => {
            const { memory, battery, status } = device.views.state.getSnapshot();
            return { memory, battery, status };
          };
          const { status } = read();
          assertSame(read(), { memory: null, battery: null, status }, 'The state at the start');
          const battery = { level: 0.03, charging: false };
          environment.set({ memory: 4, battery });
          assertSame(read(), { memory: 4, battery, status }, 'The state after a change');
        });
        const { online, visible, subscribe } = createStaticEnvironment();
        const device = { environment: { online, visible, subscribe } };
        await withState({ device }, ({ device: { views } }) => {
          const { memory, battery } = views.state.getSnapshot();
          assertSame({ memory, battery }, { memory: null, battery: null }, 'An older source');
        });
      },
    },
  ];
}

/** Starts pending work, as the Queue does. */
function begin(device: IDeviceControl, id: string, importance: TImportance): boolean {
  return device.commands.beginWork({ id, subsystemId: 'conformance', importance });
}
