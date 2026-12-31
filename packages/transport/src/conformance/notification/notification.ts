/**
 * @fileoverview
 * @summary The conformance rules of the Notification Center: `TRN-14` to `TRN-19`.
 * @description The text, the source and the procedure of each rule are in `docs/CONFORMANCE.md`.
 * @author MathAid
 */
import type { IPacketEnvelope } from '@webkrnl/core';
import {
  assertSame,
  assertThrows,
  waitUntil,
  type IConformanceRule,
} from '@webkrnl/core/conformance';

import { BroadcastRejectedError } from '../../notification/notification.error';
import { SENDER_ID } from '../conformance.const';
import type { IRunningTransport } from '../conformance.types';
import { handled, remoteBroadcast, testUnit, withTransport } from '../conformance.utils';

/** A unit that subscribes to `news`, and writes down what it gets with its id. */
const reader = (id: string, got: unknown[]) =>
  testUnit(id, {
    subscribes: ['news'],
    receive: (packet) => {
      const payload = packet.take() as { count: number };
      got.push([id, payload.count]);
      payload.count = -1; // the copy of this unit only
    },
  });

/** Broadcasts a count as `news`, or as another event. */
const broadcast = ({ port }: IRunningTransport, count: number, eventId = 'news') =>
  port.send({ eventId, payload: { count } });

/** The outcomes of the deliveries, one list for each broadcast. */
const outcomes = ({ notification }: IRunningTransport) =>
  notification.views.history
    .getSnapshot()
    .map((record) => record.deliveries.map((delivery) => delivery.outcome));

/**
 * @summary Returns the rules of the Notification Center, in the order of `docs/CONFORMANCE.md`.
 * @returns {readonly IConformanceRule[]} The rules.
 * @internal
 */
export function notificationRules(): readonly IConformanceRule[] {
  return [
    {
      id: 'TRN-14',
      level: 'must',
      title:
        'Each subscriber of a broadcast gets a copy of its own, one time. The sender does not get its own broadcast.',
      run: () => {
        const got: unknown[] = [];
        const both = testUnit('both', {
          subscribes: ['news'],
          receive: () => void got.push('own broadcast'),
          init: (ctx) =>
            void ctx.port.send({ eventId: 'news', payload: { count: 0 } }).catch(() => undefined),
        });
        const units = [reader('a', got), reader('b', got)];
        return withTransport({ units: [...units, both] }, async ({ kernel }) => {
          await waitUntil(() => got.length >= 2, 'The two deliveries');
          await kernel.settled();
          assertSame(
            got,
            [
              ['a', 0],
              ['b', 0],
            ],
            'The deliveries',
          );
        });
      },
    },
    {
      id: 'TRN-15',
      level: 'must',
      title:
        'A subscriber that throws, or that never answers, does not hold up the others. Its delivery is failed.',
      run: async () => {
        const got: unknown[] = [];
        const units = [
          testUnit('stuck', { subscribes: ['news'], receive: () => new Promise(() => {}) }),
          testUnit('throws', {
            subscribes: ['news'],
            receive: () => {
              throw new Error('This subscriber fails.');
            },
          }),
          reader('fine', got),
        ];
        // The default limit is longer than the time of a rule, so this broadcast does not end here.
        await withTransport({ units }, async (transport) => {
          void handled(broadcast(transport, 1));
          await waitUntil(() => got.length > 0, 'The delivery to the other subscriber');
        });
        const setup = { units, notification: { deliveryTimeoutMs: 10 } };
        await withTransport(setup, async (transport) => {
          await broadcast(transport, 2);
          assertSame(outcomes(transport), [['failed', 'failed', 'delivered']], 'The outcomes');
        });
        assertSame(
          got,
          [
            ['fine', 1],
            ['fine', 2],
          ],
          'The deliveries',
        );
      },
    },
    {
      id: 'TRN-16',
      level: 'must',
      title:
        'Only the publishers of an event can send it, and only its subscribers get it. In strict mode an unknown event is refused.',
      run: () => {
        const got: unknown[] = [];
        const notification = {
          strict: true,
          events: [
            { eventId: 'secret', publishers: ['another'] },
            { eventId: 'news', publishers: [SENDER_ID], subscribers: ['a'] },
          ],
        };
        const units = [reader('a', got), reader('b', got)];
        return withTransport({ units, notification }, async (transport) => {
          for (const eventId of ['secret', 'unknown'])
            await assertThrows(
              () => broadcast(transport, 1, eventId),
              BroadcastRejectedError,
              `The broadcast of the event ${eventId}`,
            );
          await broadcast(transport, 2);
          assertSame(got, [['a', 2]], 'The deliveries');
        });
      },
    },
    {
      id: 'TRN-17',
      level: 'must',
      title:
        'A subscription in code gets the broadcasts by priority, only those that its filter accepts, and not more than maxExecutions. After its end it gets none.',
      run: () =>
        withTransport({}, async (transport) => {
          const got: string[] = [];
          const { subscribe } = transport.notification.commands;
          const listen = (name: string) => (payload: unknown) =>
            void got.push(`${name} ${(payload as { count: number }).count}`);
          subscribe('news', listen('low'), { priority: -1 });
          subscribe('news', listen('once'), { maxExecutions: 1 });
          subscribe('news', listen('high'), {
            priority: 1,
            filter: (payload) => (payload as { count: number }).count > 1,
          });
          const stop = subscribe('news', listen('stopped'), { priority: 2 });
          await broadcast(transport, 1);
          stop();
          await broadcast(transport, 2);
          assertSame(got, ['stopped 1', 'once 1', 'low 1', 'high 2', 'low 2'], 'The deliveries');
        }),
    },
    {
      id: 'TRN-18',
      level: 'must',
      title:
        'After failureThreshold failures in a row a subscriber gets no broadcast. After resetTimeoutMs it gets one, and a success closes the circuit.',
      run: () => {
        let time = 1_000;
        let calls = 0;
        let works = false;
        const subscriber = testUnit('subscriber', {
          subscribes: ['news'],
          receive: () => {
            calls += 1;
            if (!works) throw new Error('This subscriber fails.');
          },
        });
        const setup = {
          units: [subscriber],
          notification: { failureThreshold: 2, resetTimeoutMs: 500 },
          now: () => time,
        };
        return withTransport(setup, async (transport) => {
          for (let i = 0; i < 4; i++) await broadcast(transport, i);
          assertSame(calls, 2, 'The deliveries before the circuit opened');
          time += 1_000;
          works = true;
          for (let i = 0; i < 2; i++) await broadcast(transport, i);
          assertSame(calls, 4, 'The deliveries after the time of the circuit');
          assertSame(
            outcomes(transport).flat(),
            ['failed', 'failed', 'skipped', 'skipped', 'delivered', 'delivered'],
            'The outcomes',
          );
        });
      },
    },
    {
      id: 'TRN-19',
      level: 'must',
      title:
        'A broadcast goes to the relay of its scope, one time, and not to the relay of another scope. A broadcast from another tab does not go back.',
      run: () => {
        const got: unknown[] = [];
        const setup = { units: [reader('a', got)], senderScope: 'window' } as const;
        return withTransport(setup, async (transport) => {
          const relayed: IPacketEnvelope[] = [];
          const wrong: IPacketEnvelope[] = [];
          const { attachRelay } = transport.notification.commands;
          attachRelay({ scope: 'window', publish: (envelope) => void relayed.push(envelope) });
          attachRelay({ scope: 'global', publish: (envelope) => void wrong.push(envelope) });
          await broadcast(transport, 1);
          await transport.queue.commands.ingest(remoteBroadcast('news', { count: 2 }));
          assertSame(
            relayed.map((envelope) => envelope.payload),
            [{ count: 1 }],
            'The broadcasts of the Window relay',
          );
          assertSame(wrong.length, 0, 'The broadcasts of the Global relay');
          assertSame(
            got,
            [
              ['a', 1],
              ['a', 2],
            ],
            'The deliveries in this tab',
          );
        });
      },
    },
  ];
}
