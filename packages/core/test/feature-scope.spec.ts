/**
 * Addressable features. A feature with a scope of its own keeps its kind and
 * its `receive`, and the kernel addresses it by its full id. The centralized
 * rule applies to it and to its subsystem.
 */
import { describe, expect, it } from 'vitest';

import {
  CentralizedDestroyError,
  CentralizedDisableError,
  Kernel,
  NO_CONTROL,
  UnitDefinitionError,
  defineSubsystem,
  defineUnit,
  directRouter,
  isControlInterface,
  type IPacketEnvelope,
  type ISubsystemDefinition,
  type IUnitDefinition,
  type TScope,
} from '../src';
import { createMemoryRouteSource, createTestSubsystem } from '../src/testing';

/** A unit with a scope that answers `<id>:ping`, records what it receives, and can broadcast. */
function addressable<const TId extends string>(
  id: TId,
  scope: TScope,
  kind: 'centralized' | 'featurized' = 'featurized',
) {
  const received: string[] = [];
  let inits = 0;
  let broadcast: () => Promise<void> = async () => {};
  const definition = defineSubsystem({
    id,
    scope,
    kind,
    subscribes: ['news'],
    state: { initial: { starts: 0 }, policy: { starts: { readable: true } } },
    init: (ctx) => {
      inits++;
      ctx.state.update((s) => void s.starts++);
      broadcast = () => ctx.port.send({ eventId: 'news', payload: id });
    },
    receive: (packet) => {
      received.push(`${packet.header.eventId}:${String(packet.take())}`);
      return `pong from ${id}`;
    },
    control: (ctx) => ({
      commands: {
        broadcast: () => broadcast(),
        ask: (target: string) => ctx.port.request<string>({ eventId: 'ping', payload: id, target }),
      },
      views: { state: ctx.state.readable },
    }),
  });
  return { definition, received, inits: () => inits };
}

/** A plain feature that can broadcast. */
function plain<const TId extends string>(id: TId, features: readonly IUnitDefinition[] = []) {
  let inits = 0;
  const definition = defineUnit({
    id,
    state: { initial: {} },
    init: () => void inits++,
    features,
    control: (ctx) => ({
      commands: { broadcast: () => ctx.port.send({ eventId: 'news', payload: id }) },
      views: {},
    }),
  });
  return { definition, inits: () => inits };
}

/** A router that records each envelope and delivers it in the same realm. */
function recording(seen: IPacketEnvelope[]) {
  return (kernel: Kernel) => {
    const direct = directRouter(kernel);
    return {
      route: (envelope: IPacketEnvelope, expectsReply: boolean) => {
        seen.push(envelope);
        return direct.route(envelope, expectsReply);
      },
    };
  };
}

/** Runs the command `broadcast` of a unit. */
async function broadcastFrom(kernel: Kernel, id: string): Promise<void> {
  const control = kernel.unit(id).control;
  if (!isControlInterface(control)) throw new Error(`${id} does not run`);
  await control.commands.broadcast!();
}

describe('addressable features', () => {
  it('keeps the scope and the identity of each feature, and addresses it by its full id', async () => {
    const settings = addressable('settings', 'window');
    const device = addressable('device', 'tab');
    const outside = addressable('outside', 'tab');
    const seen: IPacketEnvelope[] = [];
    const kernel = new Kernel(
      [
        createTestSubsystem({ id: 'state', features: [settings.definition, device.definition] }),
        outside.definition,
      ],
      { router: recording(seen), routes: null },
    );
    await kernel.start();
    expect(kernel.statuses.getSnapshot().state?.status).toBe('READY');
    expect(kernel.scopeOf('state/settings')).toBe('window');
    expect(kernel.scopeOf('state/device')).toBe('tab');

    const control = kernel.controls['state/settings'];
    if (!isControlInterface(control)) throw new Error('state/settings does not run');
    await control.commands.broadcast();
    const news = seen.find((envelope) => envelope.eventId === 'news')!;
    expect([news.metadata.source, news.metadata.scope]).toEqual(['state/settings', 'window']);
    // Every other subscriber gets it, the feature next to it too, the sender does not.
    expect(device.received).toEqual(['news:settings']);
    expect(outside.received).toEqual(['news:settings']);
    expect(settings.received).toEqual([]);

    const asker = kernel.controls.outside;
    if (!isControlInterface(asker)) throw new Error('outside does not run');
    expect(await asker.commands.ask('state/device')).toBe('pong from device');
    expect(kernel.subscribers('news')).toEqual(['state/settings', 'state/device', 'outside']);
    await kernel.stop();
  });

  it('holds plain and addressable features next to each other, and a plain one sends as the unit above it', async () => {
    const settings = addressable('settings', 'window');
    const theme = plain('theme');
    const history = plain('history');
    const listener = addressable('listener', 'tab');
    const seen: IPacketEnvelope[] = [];
    const kernel = new Kernel(
      [
        defineSubsystem({
          id: 'state',
          scope: 'tab',
          kind: 'featurized',
          state: { initial: {} },
          features: [
            { ...settings.definition, features: [theme.definition] } as ISubsystemDefinition,
            history.definition,
          ],
          control: () => NO_CONTROL,
        }),
        listener.definition,
      ],
      { router: recording(seen), routes: null },
    );
    await kernel.start();
    expect(kernel.scopeOf('state/history')).toBeUndefined();
    expect(kernel.scopeOf('state/settings/theme')).toBeUndefined();

    await broadcastFrom(kernel, 'state/history');
    await broadcastFrom(kernel, 'state/settings/theme');
    expect(seen.map((e) => [e.metadata.source, e.metadata.scope])).toEqual([
      ['state', 'tab'],
      ['state/settings', 'window'],
    ]);
    // The addressable feature hears the broadcast of the subsystem, and not the one of its own feature.
    expect(settings.received).toEqual(['news:history']);
    expect(listener.received).toEqual(['news:history', 'news:theme']);

    const asker = kernel.unit('listener').control!;
    await expect(asker.commands.ask!('state/history')).rejects.toThrow(
      'a plain feature is not addressable',
    );
    await kernel.stop();
  });

  it('addresses a feature at any depth', async () => {
    const deep = addressable('deep', 'tab');
    const asker = addressable('asker', 'tab');
    const kernel = new Kernel(
      [
        createTestSubsystem({
          id: 'top',
          features: [plain('middle', [deep.definition as unknown as IUnitDefinition]).definition],
        }),
        asker.definition,
      ],
      { routes: null },
    );
    await kernel.start();
    expect(await kernel.unit('asker').control!.commands.ask!('top/middle/deep')).toBe(
      'pong from deep',
    );
    await broadcastFrom(kernel, 'asker');
    expect(deep.received).toEqual(['ping:asker', 'news:asker']);
    await kernel.stop();
  });

  it('keeps the centralized rule for a centralized feature and for its subsystem', async () => {
    const queue = addressable('queue', 'tab', 'centralized');
    const network = addressable('network', 'tab');
    const transport = createTestSubsystem({
      id: 'transport',
      features: [queue.definition, network.definition],
    });
    const kernel = new Kernel([transport], { routes: null });
    await kernel.start();

    await expect(kernel.unit('transport/queue').disable()).rejects.toThrow(CentralizedDisableError);
    await expect(kernel.unit('transport').disable()).rejects.toThrow(CentralizedDisableError);
    await expect(kernel.unload('transport')).rejects.toThrow(CentralizedDestroyError);
    await expect(kernel.unload('transport/network')).rejects.toThrow(
      'is a feature: only a subsystem can be unloaded.',
    );
    // A featurized feature can be switched off and on.
    await kernel.unit('transport/network').disable();
    expect(kernel.statuses.getSnapshot()['transport/network']?.status).toBe('DISABLED');
    await kernel.unit('transport/network').enable();
    expect(kernel.statuses.getSnapshot()['transport/network']?.status).toBe('READY');
    await kernel.stop();

    for (const id of ['transport', 'transport/queue']) {
      expect(() => new Kernel([transport], { disabled: [id] })).toThrow(CentralizedDisableError);
    }
  });

  it('starts a subsystem with a centralized feature first, and unloads a subsystem with its features', async () => {
    const log: string[] = [];
    const watch = (id: string, kind: 'centralized' | 'featurized'): ISubsystemDefinition => ({
      id,
      scope: 'tab',
      kind,
      state: { initial: {} },
      init: () => void log.push(id),
      control: () => ({ commands: {}, views: {} }),
    });
    const diagnostics = createTestSubsystem({
      id: 'diagnostics',
      features: [watch('logger', 'featurized')],
    });
    const state = createTestSubsystem({ id: 'state', features: [watch('device', 'centralized')] });
    const kernel = new Kernel([diagnostics, state], { routes: null });
    await kernel.start();
    expect(log).toEqual(['device', 'logger']);
    await kernel.unload('diagnostics');
    expect(kernel.unitIds).toEqual(['state', 'state/device']);
    await kernel.stop();
  });

  it('refuses a centralized feature that requires a featurized unit', () => {
    const settings = addressable('settings', 'window');
    const device = defineSubsystem({
      ...addressable('device', 'tab', 'centralized').definition,
      requires: [{ target: 'state/settings' }],
    });
    expect(
      () =>
        new Kernel([createTestSubsystem({ id: 'state', features: [device, settings.definition] })]),
    ).toThrow('cannot require "state/settings": it is not centralized.');
  });

  it('refuses a feature with only a part of what makes it addressable', () => {
    const base = { id: 'half', state: { initial: {} }, control: () => NO_CONTROL };
    for (const part of [
      { scope: 'tab' },
      { kind: 'featurized' },
      { receive: () => null },
      { subscribes: ['news'] },
    ]) {
      const half = { ...base, ...part } as unknown as IUnitDefinition;
      expect(
        () => new Kernel([createTestSubsystem({ id: 'top', features: [half] })]),
        Object.keys(part)[0],
      ).toThrow(UnitDefinitionError);
    }
  });

  it('resolves a target in a feature to an addressable feature of the same subsystem first', async () => {
    const seen: string[] = [];
    const settings = addressable('settings', 'window');
    const reader = defineSubsystem({
      id: 'device',
      scope: 'tab',
      kind: 'featurized',
      requires: [{ target: 'settings', kind: 'optional' }],
      state: { initial: {} },
      init: (ctx) =>
        void ctx.watch('settings', (control) => seen.push(String(control !== undefined))),
      control: () => ({ commands: {}, views: {} }),
    });
    // A subsystem with the same short id does not take the place of the feature.
    const outsider = addressable('settings', 'tab');
    const kernel = new Kernel(
      [
        createTestSubsystem({ id: 'state', features: [reader, settings.definition] }),
        outsider.definition,
      ],
      { routes: null },
    );
    await kernel.start();
    expect(kernel.unit('state/device').lifecycle.getSnapshot().status).toBe('READY');
    expect(seen.at(-1)).toBe('true');
    await kernel.unit('state/settings').disable();
    expect(seen.at(-1)).toBe('false');
    await kernel.stop();
  });

  it('keeps a target that names a subsystem when only a plain feature has the same id', async () => {
    const clock = addressable('clock', 'tab');
    const reader = defineUnit({
      id: 'reader',
      requires: [{ target: 'clock' }],
      state: { initial: {} },
      control: () => NO_CONTROL,
    });
    const kernel = new Kernel(
      [
        createTestSubsystem({ id: 'top', features: [reader, plain('clock').definition] }),
        clock.definition,
      ],
      { routes: null, disabled: ['top/clock'] },
    );
    await kernel.start();
    expect(kernel.statuses.getSnapshot()['top/reader']?.status).toBe('READY');
    await kernel.stop();
  });

  it('renews a Page-scope feature on a change of the path, and leaves a Tab-scope feature', async () => {
    const routes = createMemoryRouteSource('/a');
    const page = addressable('design-system', 'page');
    const tab = addressable('translation', 'tab');
    const kernel = new Kernel(
      [createTestSubsystem({ id: 'branding', features: [page.definition, tab.definition] })],
      { routes },
    );
    await kernel.start();
    expect([page.inits(), tab.inits()]).toEqual([1, 1]);
    routes.navigate('/b');
    await kernel.changePage('/b');
    // The page feature starts again as a new page. The tab feature keeps
    // running.
    expect([page.inits(), tab.inits()]).toEqual([2, 1]);
    expect(kernel.statuses.getSnapshot()['branding/design-system']?.status).toBe('READY');
    await kernel.stop();
  });

  it('starts a Page-scope feature again one time when its Page-scope subsystem starts again', async () => {
    const page = addressable('banner', 'page');
    const nested = plain('strip', [page.definition as unknown as IUnitDefinition]);
    const kernel = new Kernel(
      [
        defineSubsystem({
          id: 'layout',
          scope: 'page',
          kind: 'featurized',
          state: { initial: {} },
          features: [nested.definition],
          control: () => NO_CONTROL,
        }),
      ],
      { routes: createMemoryRouteSource('/a') },
    );
    await kernel.start();
    await kernel.changePage('/b');
    expect([page.inits(), nested.inits()]).toEqual([2, 2]);
    await kernel.stop();
  });
});
