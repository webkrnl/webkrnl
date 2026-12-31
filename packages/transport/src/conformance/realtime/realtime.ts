/**
 * @fileoverview
 * @summary The conformance rules of Realtime and its Global transport: `TRN-35` to `TRN-41`, and `TRN-49`.
 * @description The text, the source and the procedure of each rule are in `docs/CONFORMANCE.md`.
 * @author MathAid
 */
import { assertSame, waitUntil, type IConformanceRule } from '@webkrnl/core/conformance';
import { createTestAuth } from '@webkrnl/core/testing';

import { GLOBAL_TOPIC } from '../../realtime/realtime.const';
import type { IRealtimeOptions } from '../../realtime/realtime.types';
import { CONFORMANCE_ORIGIN, CONFORMANCE_SOCKET } from '../conformance.const';
import type { IRunningTransport, ITestServer, ITransportSetup } from '../conformance.types';
import { testServer, testState, testUnit, withTransport } from '../conformance.utils';

/** The setup of a device: a socket to the server, and a unit that writes down the event `news`. */
function device(server: ITestServer, options: Partial<IRealtimeOptions> = {}) {
  const got: unknown[] = [];
  const inbox = testUnit('inbox', {
    scope: 'global',
    subscribes: ['news'],
    receive: (packet) => void got.push(packet.take()),
  });
  const setup = {
    units: [inbox],
    senderScope: 'global',
    realtime: {
      url: CONFORMANCE_SOCKET,
      hosts: ['virtual'],
      socket: server.connect,
      retry: { baseMs: 1 },
      global: {},
      ...options,
    },
  } satisfies ITransportSetup;
  return { got, setup };
}

const status = ({ realtime }: IRunningTransport) => realtime.views.state.getSnapshot().status;
const isOpen = (transport: IRunningTransport) =>
  waitUntil(() => status(transport) === 'open', 'The open socket');

/** The number of envelopes that the server did not acknowledge yet. */
const outbox = ({ kernel }: IRunningTransport) =>
  (
    kernel.unit('transport/realtime/global').control!.views.state!.getSnapshot() as {
      readonly outbox: number;
    }
  ).outbox;

/** The frames with this type and topic that the server got. */
const frames = (server: ITestServer, type: string, topic: string) =>
  server.received.filter((frame) => frame.type === type && frame.topic === topic);

/** The payloads of the Global broadcasts that the server got. */
const published = (server: ITestServer) =>
  frames(server, 'publish', GLOBAL_TOPIC).map(
    (frame) => (frame.data as { readonly payload: unknown }).payload,
  );

const broadcast = ({ port }: IRunningTransport, payload: string) =>
  port.send({ eventId: 'news', payload });

/**
 * @summary Returns the rules of Realtime, in the order of `docs/CONFORMANCE.md`.
 * @returns {readonly IConformanceRule[]} The rules.
 * @internal
 */
export function realtimeRules(): readonly IConformanceRule[] {
  return [
    {
      id: 'TRN-35',
      level: 'must',
      title:
        'A message goes to the listeners of its topic only. The listeners of one topic share one subscription, which ends with the last of them.',
      run: () => {
        const server = testServer();
        return withTransport(device(server).setup, async (transport) => {
          const { subscribe } = transport.realtime.commands;
          const got: unknown[] = [];
          const stops = [1, 2].map((n) => subscribe('chat', (data) => void got.push([n, data])));
          subscribe('other', (data) => void got.push(['other', data]));
          await waitUntil(() => frames(server, 'subscribe', 'other').length > 0, 'The topics');
          server.send('chat', 'hello');
          await waitUntil(() => got.length > 1, 'The message');
          stops[0]!();
          server.send('chat', 'again');
          await waitUntil(() => got.length > 2, 'The second message');
          assertSame(
            got,
            [
              [1, 'hello'],
              [2, 'hello'],
              [2, 'again'],
            ],
            'The messages',
          );
          assertSame(frames(server, 'subscribe', 'chat').length, 1, 'The subscriptions');
          assertSame(
            frames(server, 'unsubscribe', 'chat').length,
            0,
            'The ends before the last one',
          );
          stops[1]!();
          await waitUntil(
            () => frames(server, 'unsubscribe', 'chat').length === 1,
            'The end of the subscription',
          );
        });
      },
    },
    {
      id: 'TRN-36',
      level: 'must',
      title:
        'After a lost connection the socket opens again by itself, subscribes to every topic again, and sends what waited, in order.',
      run: () => {
        const server = testServer();
        return withTransport(device(server).setup, async (transport) => {
          const { subscribe, publish } = transport.realtime.commands;
          const got: unknown[] = [];
          subscribe('chat', (data) => void got.push(data));
          await isOpen(transport);
          server.faults.accept = false;
          server.drop();
          await waitUntil(() => status(transport) !== 'open', 'The lost connection');
          await publish('orders', 1);
          await publish('orders', 2);
          assertSame(frames(server, 'publish', 'orders'), [], 'The frames without a connection');
          server.faults.accept = true;
          await isOpen(transport);
          await waitUntil(() => frames(server, 'publish', 'orders').length > 1, 'The frames');
          assertSame(
            frames(server, 'publish', 'orders').map((frame) => frame.data),
            [1, 2],
            'The frames that waited',
          );
          server.send('chat', 'back');
          await waitUntil(() => got.length > 0, 'A message after the lost connection');
          assertSame(got, ['back'], 'The messages');
        });
      },
    },
    {
      id: 'TRN-37',
      level: 'must',
      title:
        'When no pong comes within heartbeatTimeoutMs, the socket is replaced at once. It does not wait for a close event.',
      run: () => {
        const server = testServer();
        server.faults.pongs = false;
        // This socket never tells that it is closed, as after a lost network.
        const socket: ITestServer['connect'] = (url) => {
          const real = server.connect(url);
          Object.defineProperty(real, 'onclose', { get: () => null, set: () => {} });
          return real;
        };
        const options = { socket, heartbeatMs: 5, heartbeatTimeoutMs: 25 };
        return withTransport(device(server, options).setup, async (transport) => {
          await waitUntil(() => server.sockets > 1, 'The second socket');
          server.faults.pongs = true;
          await isOpen(transport);
        });
      },
    },
    {
      id: 'TRN-38',
      level: 'must',
      title:
        'A Global broadcast reaches the subscribers of another device one time, also when the server delivers it two times. It waits in the outbox until the server acknowledges it.',
      run: () => {
        const server = testServer();
        server.faults.acks = false;
        server.faults.copies = 2;
        const [one, two] = [device(server, { global: { ackTimeoutMs: 100 } }), device(server)];
        return withTransport(one.setup, (first) =>
          withTransport(two.setup, async (second) => {
            await waitUntil(
              () => frames(server, 'subscribe', GLOBAL_TOPIC).length === 2,
              'The subscriptions of both devices',
            );
            await broadcast(first, 'hello');
            await waitUntil(() => published(server).length > 1, 'The second try');
            assertSame(outbox(first), 1, 'The outbox without an acknowledgement');
            server.faults.acks = true;
            await waitUntil(() => outbox(first) === 0, 'The acknowledgement');
            await broadcast(first, 'last');
            await waitUntil(() => two.got.includes('last'), 'The last broadcast');
            await second.kernel.settled();
            assertSame(two.got, ['hello', 'last'], 'The broadcasts on the other device');
            assertSame(one.got, ['hello', 'last'], 'The broadcasts on the own device');
          }),
        );
      },
    },
    {
      id: 'TRN-39',
      level: 'must',
      title:
        'A Global broadcast without a connection waits in the outbox. With Storage it survives a restart, and goes out later.',
      run: async () => {
        const server = testServer();
        server.faults.accept = false;
        const entries = new Map<string, unknown>();
        const boot = <T>(body: (transport: IRunningTransport) => Promise<T>) => {
          const { setup } = device(server);
          const units = [...setup.units, testState({ entries }).unit];
          return withTransport({ ...setup, units }, body);
        };
        await boot(async (transport) => {
          await broadcast(transport, 'kept');
          await waitUntil(() => entries.size === 1, 'The envelope in Storage');
          assertSame(outbox(transport), 1, 'The outbox');
        });
        assertSame(published(server), [], 'The broadcasts without a connection');
        server.faults.accept = true;
        await boot(async (transport) => {
          await waitUntil(() => published(server).length > 0, 'The broadcast after the restart');
          await waitUntil(() => outbox(transport) === 0 && entries.size === 0, 'The empty outbox');
          assertSame(published(server), ['kept'], 'The broadcasts');
        });
      },
    },
    {
      id: 'TRN-40',
      level: 'must',
      title:
        'A sign-out wipes the outbox, in memory and in Storage, and the publishes that wait. Nothing of the user goes out later.',
      run: () => {
        const server = testServer();
        server.faults.accept = false;
        const auth = createTestAuth();
        const entries = new Map<string, unknown>();
        const { setup } = device(server);
        const units = [...setup.units, auth.unit, testState({ entries }).unit];
        return withTransport({ ...setup, units }, async (transport) => {
          const { publish } = transport.realtime.commands;
          auth.signIn('ada');
          await transport.kernel.settled();
          await broadcast(transport, 'of Ada');
          await publish('orders', 'of Ada');
          await waitUntil(() => entries.size === 1, 'The envelope in Storage');
          auth.signOut();
          await waitUntil(() => outbox(transport) === 0 && entries.size === 0, 'The wipe');
          await transport.kernel.settled();
          server.faults.accept = true;
          await isOpen(transport);
          await broadcast(transport, 'after');
          await publish('orders', 'after');
          await waitUntil(
            () =>
              published(server).includes('after') && frames(server, 'publish', 'orders').length > 0,
            'The packets after the sign-out',
          );
          assertSame(published(server), ['after'], 'The broadcasts');
          assertSame(
            frames(server, 'publish', 'orders').map((frame) => frame.data),
            ['after'],
            'The publishes',
          );
        });
      },
    },
    {
      id: 'TRN-49',
      level: 'must',
      title:
        'A Global broadcast that waits goes out only while its user is signed in, also when the session ended while Realtime was off. A guest does not wait for it, and another user never sends it.',
      run: () => {
        const server = testServer();
        const auth = createTestAuth();
        const entries = new Map<string, unknown>();
        const { setup } = device(server);
        const units = [...setup.units, auth.unit, testState({ entries }).unit];
        return withTransport({ ...setup, units }, async (transport) => {
          const realtime = transport.kernel.unit('transport/realtime');
          /** A user broadcasts without a connection. The session ends while Realtime is off. */
          const visit = async (user: string) => {
            server.faults.accept = false;
            server.drop();
            auth.signIn(user);
            await transport.kernel.settled();
            await waitUntil(() => status(transport) !== 'open', 'The closed socket');
            await broadcast(transport, `of ${user}`);
            await waitUntil(() => entries.size === 1, 'The envelope in Storage');
            await realtime.disable();
            auth.signOut();
            server.faults.accept = true;
            await realtime.enable();
            await isOpen(transport);
          };
          await visit('ada');
          await broadcast(transport, 'of a guest');
          await waitUntil(() => published(server).length > 0, 'The broadcast of a guest');
          assertSame(published(server), ['of a guest'], 'The broadcasts while nobody is signed in');
          auth.signIn('bob');
          await waitUntil(() => outbox(transport) === 0 && entries.size === 0, 'The wipe');
          await visit('bob');
          assertSame(published(server), ['of a guest'], 'The broadcasts after another user');
          auth.signIn('bob');
          await waitUntil(() => published(server).length > 1, 'The broadcast of the user');
          assertSame(published(server), ['of a guest', 'of bob'], 'The broadcasts');
        });
      },
    },
    {
      id: 'TRN-41',
      level: 'must',
      title:
        'When the socket cannot open, Global broadcasts go out and come in over HTTP, and each one arrives one time.',
      run: () => {
        const server = testServer();
        server.faults.accept = false;
        const http = { global: { http: `${CONFORMANCE_ORIGIN}/global` } };
        const [one, two] = [device(server, http), device(server, http)];
        const network = { fetch: server.fetch };
        return withTransport({ ...one.setup, network }, (first) =>
          withTransport({ ...two.setup, network }, async (second) => {
            // A device gets only what comes after its first poll, so repeat until both listen.
            await waitUntil(async () => {
              await broadcast(first, 'start');
              await broadcast(second, 'start');
              return one.got.filter((p) => p === 'start').length > 1 && two.got.length > 1;
            }, 'The polls of both devices');
            await broadcast(first, 'hello');
            await waitUntil(() => two.got.includes('hello'), 'The broadcast on the other device');
            await waitUntil(() => outbox(first) === 0, 'The empty outbox');
            await broadcast(first, 'last');
            await waitUntil(() => two.got.includes('last'), 'The last broadcast');
            for (const { got } of [one, two])
              assertSame(
                got.filter((payload) => payload !== 'start'),
                ['hello', 'last'],
                'The broadcasts of a device',
              );
          }),
        );
      },
    },
  ];
}
