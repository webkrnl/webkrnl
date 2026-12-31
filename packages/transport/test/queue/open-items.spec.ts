/**
 * The points of the Queue and the Notification Center that the conformance rules found. These
 * are units that never answer, the order of an ordering key, and packets that stay after a
 * sign-out.
 */
import {
  Kernel,
  NO_CONTROL,
  createEnvelope,
  type IPacketPort,
  type ISubsystemDefinition,
} from '@webkrnl/core';
import { createTestAuth, createTestSubsystem } from '@webkrnl/core/testing';
import { afterEach, describe, expect, it } from 'vitest';

import {
  NOTIFICATION_ID,
  createNotificationCenter,
  type INotificationControl,
  type INotificationOptions,
} from '../../src/notification';
import { QUEUE_ID, createQueue, type IQueueControl, type IQueueOptions } from '../../src/queue';

const kernels: Kernel[] = [];
afterEach(async () => {
  for (const kernel of kernels.splice(0)) await kernel.stop();
});

const never = () => new Promise<never>(() => {});
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const unit = (id: string, extra: Partial<ISubsystemDefinition> = {}) =>
  ({
    id,
    scope: 'tab',
    kind: 'featurized',
    state: { initial: {} },
    control: () => NO_CONTROL,
    ...extra,
  }) as ISubsystemDefinition;

async function start(
  units: ISubsystemDefinition[],
  options: IQueueOptions = {},
  notificationOptions: INotificationOptions = {},
) {
  let port: IPacketPort | undefined;
  const notification = createNotificationCenter(notificationOptions);
  const queue = createQueue({ fanOut: notification.fanOut, ...options });
  const app = unit('app', { init: (ctx) => void (port = ctx.port) });
  const kernel = new Kernel(
    [queue.subsystem, notification.subsystem, app, ...units] as ISubsystemDefinition[],
    { router: queue.router, onError: () => {} },
  );
  kernels.push(kernel);
  await kernel.start();
  return {
    kernel,
    port: port!,
    queue: kernel.unit<IQueueControl>(QUEUE_ID).control!,
    notification: kernel.unit<INotificationControl>(NOTIFICATION_ID).control!,
  };
}

describe('a unit that never answers', () => {
  it('does not hold up the other subscribers of a broadcast, or its relay', async () => {
    const got: unknown[] = [];
    const { port, notification } = await start([
      unit('stuck', { subscribes: ['news'], receive: never }),
      unit('good', { subscribes: ['news'], receive: (packet) => void got.push(packet.take()) }),
    ]);
    const relayed: unknown[] = [];
    notification.commands.attachRelay({
      scope: 'tab',
      publish: (envelope) => void relayed.push(envelope.payload),
    });
    void port.send({ eventId: 'news', payload: 1 }).catch(() => undefined);
    await expect.poll(() => got).toEqual([1]);
    expect(relayed).toEqual([1]);
  });

  it('counts as a failed delivery after deliveryTimeoutMs, and opens its circuit', async () => {
    const { port, notification } = await start(
      [unit('stuck', { subscribes: ['news'], receive: never })],
      {},
      { deliveryTimeoutMs: 10, failureThreshold: 1 },
    );
    await port.send({ eventId: 'news', payload: 1 });
    await port.send({ eventId: 'news', payload: 2 });
    const outcomes = notification.views.history
      .getSnapshot()
      .flatMap((record) => record.deliveries.map(({ outcome, reason }) => ({ outcome, reason })));
    expect(outcomes).toEqual([
      { outcome: 'failed', reason: 'no answer within 10 ms' },
      { outcome: 'skipped', reason: 'circuit open' },
    ]);
  });

  it('keeps its place in maxActive only for slotMs', async () => {
    const { port, queue } = await start(
      [unit('stuck', { receive: never }), unit('good', { receive: () => 'ok' })],
      { maxActive: 2, slotMs: 20 },
    );
    for (let i = 0; i < 4; i++)
      void port.send({ eventId: 'work', payload: i, target: 'stuck' }).catch(() => undefined);
    await expect(port.request({ eventId: 'work', payload: 0, target: 'good' })).resolves.toBe('ok');
    expect(queue.views.state.getSnapshot().inFlight).toBe(4);
  });

  it('does not hold up a CRITICAL packet at all', async () => {
    const { port } = await start(
      [unit('stuck', { receive: never }), unit('good', { receive: () => 'ok' })],
      { maxActive: 1, slotMs: 60_000 },
    );
    void port.send({ eventId: 'work', payload: 0, target: 'stuck' }).catch(() => undefined);
    await pause(5);
    await expect(
      port.request({ eventId: 'work', payload: 0, target: 'good', importance: 'CRITICAL' }),
    ).resolves.toBe('ok');
  });
});

it('packets with one ordering key keep the order of arrival, whatever their importance is', async () => {
  const got: unknown[] = [];
  const { port } = await start(
    [unit('target', { receive: (packet) => void got.push(packet.take()) })],
    { maxActive: 1 },
  );
  const send = (payload: string, importance: 'LOW' | 'MEDIUM' | 'HIGH', orderingKey?: string) =>
    port.send({ eventId: 'work', payload, importance, orderingKey, target: 'target' });
  await Promise.all([
    send('a', 'MEDIUM', 'cart'),
    send('b', 'LOW', 'cart'),
    send('other', 'MEDIUM'),
    send('c', 'HIGH', 'cart'),
  ]);
  // `c` is urgent, so `b` goes first with its urgency.
  expect(got).toEqual(['a', 'b', 'c', 'other']);
});

it('a packet that still retries at the sign-out does not become a dead letter', async () => {
  const auth = createTestAuth();
  const broken = unit('broken', {
    init: () => {
      throw new Error('no start');
    },
  });
  const { port, queue } = await start([auth.unit, broken], { retry: { retries: 1, baseMs: 20 } });
  auth.signIn('ada');
  await pause(5);
  const sent = port.send({ eventId: 'pay', payload: 'of Ada', target: 'broken' }).then(
    () => 'sent',
    () => 'refused',
  );
  await pause(5);
  auth.signOut();
  expect(await sent).toBe('refused');
  expect(queue.views.deadLetters.getSnapshot()).toEqual([]);
});

it('dead letters that Storage reads during a sign-out do not come back', async () => {
  const letter = {
    attempts: 1,
    failedAt: 1,
    reason: 'undeliverable',
    envelope: createEnvelope({ eventId: 'pay', payload: 'Ada' }, { source: 'app', scope: 'tab' }),
  };
  let answer!: () => void;
  const reading = new Promise<void>((resolve) => (answer = resolve));
  const collection = {
    set: async () => {},
    delete: async () => {},
    clear: async () => {},
    entries: async () => {
      await reading;
      return [{ key: 'a', value: letter }];
    },
  };
  const storage = createTestSubsystem({
    id: 'state',
    features: [
      unit('storage', {
        control: () => ({ commands: { collection: () => collection }, views: {} }),
      }),
    ],
  }) as ISubsystemDefinition;
  const auth = createTestAuth();
  const { queue } = await start([auth.unit, storage]);
  auth.signIn('ada');
  await pause(5);
  auth.signOut();
  await pause(5);
  answer();
  await pause(5);
  expect(queue.views.deadLetters.getSnapshot()).toEqual([]);
});
