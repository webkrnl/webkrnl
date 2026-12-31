/**
 * @fileoverview
 * @summary The conformance rules of the Queue: `TRN-01` to `TRN-13`.
 * @description The text, the source and the procedure of each rule are in `docs/CONFORMANCE.md`.
 * @author MathAid
 */
import {
  PacketExpiredError,
  UnitUnavailableError,
  sleep,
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
import { createTestAuth } from '@webkrnl/core/testing';

import { QueueRejectedError } from '../../queue/queue.error';
import type { TRejectionReason } from '../../queue/queue.types';
import type { IRunningTransport } from '../conformance.types';
import {
  gate,
  handled,
  remoteBroadcast,
  testState,
  testUnit,
  withTransport,
} from '../conformance.utils';

const TARGET = 'target';

/** A target that writes down what it gets. The packet `first` waits until `opened`. */
function recorder(opened?: Promise<void>) {
  const got: unknown[] = [];
  const unit = testUnit(TARGET, {
    receive: async (packet) => {
      const payload = packet.take();
      got.push(payload);
      if (payload === 'first') await opened;
    },
  });
  return { got, unit };
}

/** Sends a payload to the target. */
const send = (
  { port }: IRunningTransport,
  payload: string,
  extra: { importance?: TImportance; orderingKey?: string; ttl?: number; target?: string } = {},
) => handled(port.send({ eventId: 'work', payload, target: TARGET, ...extra }));

/** Checks that the Queue refuses the work with this reason. */
async function assertRefused(work: Promise<unknown>, reason: TRejectionReason, what: string) {
  const error = await work.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  assertRule(error instanceof QueueRejectedError, `${what} did not end with QueueRejectedError.`);
  assertSame(error.reason, reason, `The reason for ${what}`);
}

/** The payloads of the dead letters. */
const deadLetters = ({ queue }: IRunningTransport) =>
  queue.views.deadLetters.getSnapshot().map((letter) => [letter.envelope.payload, letter.reason]);

/** A unit that cannot start, so a packet to it waits for its retries. */
const broken = (): ISubsystemDefinition =>
  testUnit('broken', {
    init: () => {
      throw new Error('This unit cannot start.');
    },
  });

/**
 * @summary Returns the rules of the Queue, in the order of `docs/CONFORMANCE.md`.
 * @returns {readonly IConformanceRule[]} The rules.
 * @internal
 */
export function queueRules(): readonly IConformanceRule[] {
  return [
    {
      id: 'TRN-01',
      level: 'must',
      title:
        'A request brings back the answer of its target. When the target throws, the sender gets that error, and the Queue does not send the packet again.',
      run: () => {
        let calls = 0;
        const target = testUnit(TARGET, {
          receive: (packet) => {
            calls += 1;
            if (packet.take() === 'bad') throw new RangeError('The target refuses this.');
            return 'done';
          },
        });
        return withTransport({ units: [target] }, async ({ port }) => {
          const request = (payload: string) =>
            port.request({ eventId: 'work', payload, target: TARGET });
          assertSame(await request('good'), 'done', 'The answer');
          await assertThrows(() => request('bad'), RangeError, 'A request that the target refuses');
          assertSame(calls, 2, 'The number of deliveries');
        });
      },
    },
    {
      id: 'TRN-02',
      level: 'must',
      title:
        'A CRITICAL packet goes at once. The others go by importance, and in the order of arrival when it is the same.',
      run: () => {
        const { opened, open } = gate();
        const { got, unit } = recorder(opened);
        return withTransport({ units: [unit], queue: { maxActive: 1 } }, async (transport) => {
          const first = send(transport, 'first');
          await waitUntil(() => got.length === 1, 'The first packet');
          const others = [
            send(transport, 'low', { importance: 'LOW' }),
            send(transport, 'medium', { importance: 'MEDIUM' }),
            send(transport, 'high 1', { importance: 'HIGH' }),
            send(transport, 'high 2', { importance: 'HIGH' }),
          ];
          await send(transport, 'critical', { importance: 'CRITICAL' });
          assertSame(got, ['first', 'critical'], 'The packets while the first one runs');
          open();
          await Promise.all([first, ...others]);
          assertSame(
            got.slice(2),
            ['high 1', 'high 2', 'medium', 'low'],
            'The order of the others',
          );
        });
      },
    },
    {
      id: 'TRN-03',
      level: 'must',
      title:
        'Packets with the same orderingKey arrive one at a time, in the order of arrival, also when their importance is different.',
      run: () => {
        const got: unknown[] = [];
        let running = 0;
        let most = 0;
        const target = testUnit(TARGET, {
          receive: async (packet) => {
            most = Math.max(most, ++running);
            got.push(packet.take());
            await sleep(1);
            running -= 1;
          },
        });
        return withTransport({ units: [target] }, async (transport) => {
          await Promise.all([
            send(transport, 'a', { orderingKey: 'cart', importance: 'MEDIUM' }),
            send(transport, 'b', { orderingKey: 'cart', importance: 'LOW' }),
            send(transport, 'c', { orderingKey: 'cart', importance: 'HIGH' }),
          ]);
          assertSame(got, ['a', 'b', 'c'], 'The order of arrival');
          assertSame(most, 1, 'The most packets of the key at the same time');
        });
      },
    },
    {
      id: 'TRN-04',
      level: 'must',
      title: 'A packet for a unit that does not run waits, and arrives when the unit runs again.',
      run: () => {
        const { got, unit } = recorder();
        const queue = { retry: { retries: 1000, baseMs: 1, strategy: 'linear' } } as const;
        return withTransport({ units: [unit], queue }, async (transport) => {
          const target = transport.kernel.unit(TARGET);
          await target.suspend();
          const sent = send(transport, 'later');
          await waitUntil(
            () => transport.queue.views.state.getSnapshot().retrying === 1,
            'The retry of the packet',
          );
          assertSame(got, [], 'The packets of the suspended unit');
          await target.resume();
          await sent;
          assertSame(got, ['later'], 'The packets after the resume');
        });
      },
    },
    {
      id: 'TRN-05',
      level: 'must',
      title:
        'A packet that runs out of retries is a dead letter, and its sender gets the error. A replay delivers it.',
      run: () => {
        const { got, unit } = recorder();
        const queue = { retry: { retries: 0 } };
        return withTransport({ units: [unit], queue }, async (transport) => {
          const target = transport.kernel.unit(TARGET);
          await target.suspend();
          await assertThrows(
            () => send(transport, 'lost'),
            UnitUnavailableError,
            'A packet for a suspended unit',
          );
          assertSame(deadLetters(transport), [['lost', 'undeliverable']], 'The dead letters');
          await target.resume();
          const [letter] = transport.queue.views.deadLetters.getSnapshot();
          const id = letter!.envelope.metadata.messageId;
          assertSame(transport.queue.commands.replay(id), true, 'The answer of replay');
          await waitUntil(() => got.length === 1, 'The replayed packet');
          assertSame(got, ['lost'], 'The packets of the unit');
          assertSame(deadLetters(transport), [], 'The dead letters after the replay');
        });
      },
    },
    {
      id: 'TRN-06',
      level: 'must',
      title:
        'A packet whose ttl has passed does not arrive. It is a dead letter with the reason expired.',
      run: () => {
        const { opened, open } = gate();
        const { got, unit } = recorder(opened);
        let time = 1_000;
        const setup = { units: [unit], queue: { maxActive: 1 }, now: () => time };
        return withTransport(setup, async (transport) => {
          const first = send(transport, 'first');
          await waitUntil(() => got.length === 1, 'The first packet');
          const late = handled(
            assertThrows(
              () => send(transport, 'late', { ttl: 100 }),
              PacketExpiredError,
              'A packet after its ttl',
            ),
          );
          const inTime = send(transport, 'in time', { ttl: 5_000 });
          time += 1_000;
          open();
          await Promise.all([first, late, inTime]);
          assertSame(got, ['first', 'in time'], 'The packets that arrived');
          assertSame(deadLetters(transport), [['late', 'expired']], 'The dead letters');
        });
      },
    },
    {
      id: 'TRN-07',
      level: 'must',
      title:
        'When maxDepth packets wait, the Queue refuses the next one with the reason overflow, but never a CRITICAL one.',
      run: () => {
        const { opened, open } = gate();
        const { got, unit } = recorder(opened);
        const setup = { units: [unit], queue: { maxActive: 1, maxDepth: 1 } };
        return withTransport(setup, async (transport) => {
          const first = send(transport, 'first');
          await waitUntil(() => got.length === 1, 'The first packet');
          const second = send(transport, 'second');
          await assertRefused(send(transport, 'third'), 'overflow', 'a packet above the limit');
          await send(transport, 'critical', { importance: 'CRITICAL' });
          open();
          await Promise.all([first, second]);
          assertSame(got, ['first', 'critical', 'second'], 'The packets that arrived');
        });
      },
    },
    {
      id: 'TRN-08',
      level: 'must',
      title: 'Targets that never answer do not stop the packets for the other units.',
      run: () => {
        const { got, unit } = recorder();
        const stuck = testUnit('stuck', { receive: () => new Promise<never>(() => {}) });
        const setup = { units: [unit, stuck], queue: { maxActive: 2, slotMs: 20 } };
        return withTransport(setup, async (transport) => {
          for (let i = 0; i < 4; i++) void send(transport, 'stuck', { target: 'stuck' });
          await send(transport, 'fine');
          assertSame(got, ['fine'], 'The packets of the other unit');
        });
      },
    },
    {
      id: 'TRN-09',
      level: 'must',
      title:
        'When Device does not admit the importance, the Queue refuses the packet with the reason admission. An admitted packet is pending work until it settles.',
      run: () => {
        const { opened, open } = gate();
        const { got, unit } = recorder(opened);
        const state = testState({});
        state.refuse('LOW');
        return withTransport({ units: [unit, state.unit] }, async (transport) => {
          await assertRefused(
            send(transport, 'no', { importance: 'LOW' }),
            'admission',
            'a packet that Device does not admit',
          );
          const first = send(transport, 'first');
          await waitUntil(() => got.length === 1, 'The first packet');
          assertSame([state.begun.length, state.ended.length], [1, 0], 'The work before the end');
          open();
          await first;
          assertSame(state.ended, state.begun, 'The work that ended');
          assertSame(got, ['first'], 'The packets that arrived');
        });
      },
    },
    {
      id: 'TRN-10',
      level: 'must',
      title:
        'A sign-out wipes the dead letters, in memory and in Storage. A packet from before the sign-out does not become one later.',
      run: () => {
        const auth = createTestAuth();
        const entries = new Map<string, unknown>();
        const { opened, open } = gate();
        const { got, unit } = recorder(opened);
        let time = 1_000;
        const setup = {
          units: [auth.unit, testState({ entries }).unit, broken(), unit],
          queue: { maxActive: 1, retry: { retries: 0 } },
          now: () => time,
        };
        return withTransport(setup, async (transport) => {
          auth.signIn('ada');
          await transport.kernel.settled();
          await send(transport, 'before', { target: 'broken' }).catch(() => undefined);
          await waitUntil(() => entries.size === 1, 'The dead letter in Storage');
          const first = send(transport, 'first');
          await waitUntil(() => got.length === 1, 'The first packet');
          const late = handled(
            assertThrows(
              () => send(transport, 'late', { ttl: 100 }),
              PacketExpiredError,
              'The packet from before the sign-out',
            ),
          );
          auth.signOut();
          await waitUntil(() => entries.size === 0, 'The end of the wipe in Storage');
          time += 1_000;
          open();
          await Promise.all([first, late]);
          await transport.kernel.settled();
          assertSame(deadLetters(transport), [], 'The dead letters after the sign-out');
          assertSame(entries.size, 0, 'The number of dead letters in Storage');
        });
      },
    },
    {
      id: 'TRN-11',
      level: 'must',
      title: 'The view trails has each settled packet, with its outcome and every step of its way.',
      run: () => {
        const { unit } = recorder();
        return withTransport({ units: [unit] }, async (transport) => {
          await send(transport, 'one');
          const settled = transport.queue.views.trails.getSnapshot();
          assertSame(
            settled.map(({ target, outcome }) => [target, outcome]),
            [[TARGET, 'completed']],
            'The settled packets',
          );
          assertSame(
            settled[0]!.trail.entries.map((entry) => entry.actionName),
            ['sent', 'enqueued', 'dispatched', 'delivered', 'completed'],
            'The steps of the packet',
          );
        });
      },
    },
    {
      id: 'TRN-12',
      level: 'must',
      title:
        'When the Queue stops, a packet that waits ends with the reason stopped. No sender waits for ever.',
      run: () => {
        const { opened, open } = gate();
        const { got, unit } = recorder(opened);
        return withTransport({ units: [unit], queue: { maxActive: 1 } }, async (transport) => {
          const first = send(transport, 'first').catch(() => undefined);
          await waitUntil(() => got.length === 1, 'The first packet');
          const waiting = handled(
            assertRefused(send(transport, 'second'), 'stopped', 'a packet that waits'),
          );
          const stopping = transport.kernel.stop();
          await waiting;
          open();
          await Promise.all([first, stopping]);
        });
      },
    },
    {
      id: 'TRN-13',
      level: 'must',
      title:
        'A broadcast that arrives two times from another tab is delivered one time. A request and a Tab broadcast from another tab are refused.',
      run: () => {
        const got: unknown[] = [];
        const inbox = testUnit(TARGET, {
          subscribes: ['news'],
          receive: (packet) => void got.push(packet.take()),
        });
        return withTransport({ units: [inbox] }, async ({ queue: { commands } }) => {
          const news = remoteBroadcast('news', 1);
          assertSame(
            [await commands.ingest(news), await commands.ingest(structuredClone(news))],
            [true, false],
            'The answers of ingest',
          );
          assertSame(got, [1], 'The deliveries');
          await assertRefused(
            commands.ingest(remoteBroadcast('news', 2, 'tab')),
            'scope',
            'a Tab broadcast of another tab',
          );
          const { metadata } = news;
          const request = {
            ...news,
            metadata: { ...metadata, messageId: crypto.randomUUID(), target: TARGET },
          };
          await assertRefused(commands.ingest(request), 'scope', 'a request of another tab');
          assertSame(got, [1], 'The deliveries at the end');
        });
      },
    },
  ];
}
