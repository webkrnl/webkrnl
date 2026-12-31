/**
 * The points of Realtime that the conformance rules found. These are a connection that is dead
 * without a close event, and an outbox that is on its way at a sign-out.
 */
import {
  createControlInterface,
  createEnvelope,
  defineSubsystem,
  type ISubsystemDefinition,
} from '@webkrnl/core';
import { createTestAuth, createTestPlatform, createTestSubsystem } from '@webkrnl/core/testing';
import { expect, it } from 'vitest';

import { createRealtime, type IRealtimeControl, type ISocketLike } from '../../src/realtime';

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

it('a connection without a pong is replaced at once, also when its close event never comes', async () => {
  const closed: (number | undefined)[] = [];
  let sockets = 0;
  const platform = createTestPlatform([
    createRealtime({
      url: 'ws://rt.test',
      hosts: ['virtual'],
      heartbeatMs: 10,
      heartbeatTimeoutMs: 10,
      retry: { baseMs: 1 },
      socket: () => {
        sockets++;
        const socket = {
          readyState: 0,
          onopen: null,
          onmessage: null,
          onclose: null,
          onerror: null,
          send: () => {},
          close: (code?: number) => void closed.push(code),
        } as ISocketLike & { readyState: number };
        setTimeout(() => {
          socket.readyState = 1;
          socket.onopen?.({});
        }, 1);
        return socket;
      },
    }) as ISubsystemDefinition,
  ]);
  await platform.start();
  await expect.poll(() => sockets).toBeGreaterThan(1);
  expect(closed[0]).toBe(4000);
  await platform.stop();
});

it('a sign-out during a flush ends it: the waiting envelopes of the user do not go out', async () => {
  const posted: unknown[] = [];
  let answer!: () => void;
  const waiting = new Promise<void>((resolve) => (answer = resolve));
  let goOnline!: () => void;
  // A Network that starts offline, so the envelopes wait together.
  const network = defineSubsystem({
    id: 'network',
    scope: 'tab',
    kind: 'featurized',
    state: { initial: { online: false }, policy: { online: { readable: true } } },
    init: (ctx) => void (goOnline = () => ctx.state.update((s) => void (s.online = true))),
    control: (ctx) =>
      createControlInterface(ctx, {
        commands: {
          request: async (config: {
            method?: string;
            body?: { envelope: { payload: unknown } };
          }) => {
            if (config.method !== 'POST') return new Promise(() => {});
            posted.push(config.body!.envelope.payload);
            await waiting;
            return { data: {} };
          },
        },
      }),
  });
  const auth = createTestAuth();
  const platform = createTestPlatform([
    createTestSubsystem({
      id: 'transport',
      features: [
        network as ISubsystemDefinition,
        createRealtime({
          url: 'ws://rt.test',
          hosts: ['virtual'],
          socket: () => ({ readyState: 0, send() {}, close() {} }) as unknown as ISocketLike,
          global: { http: 'https://rt.test' },
        }) as ISubsystemDefinition,
      ],
    }) as ISubsystemDefinition,
    auth.unit,
  ]);
  await platform.start();
  auth.signIn('ada');
  await platform.settle();
  const relay = platform
    .unit<IRealtimeControl>('transport/realtime')
    .control!.commands.windowRelay()!;
  for (const payload of ['Ada 1', 'Ada 2', 'Ada 3'])
    relay.publish(
      'w1',
      createEnvelope({ eventId: 'e', payload }, { source: 's', scope: 'window' }),
    );
  goOnline();
  await expect.poll(() => posted).toEqual(['Ada 1']);
  auth.signOut();
  await platform.settle();
  answer();
  await pause(20);
  expect(posted).toEqual(['Ada 1']);
  await platform.stop();
});
