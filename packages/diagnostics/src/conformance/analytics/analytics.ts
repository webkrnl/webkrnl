/**
 * @fileoverview
 * @summary The conformance rules of Analytics: `DGN-11` to `DGN-25`, `DGN-28` and `DGN-29`.
 * @description The text, the source and the procedure of each rule are in `docs/CONFORMANCE.md`.
 * @author MathAid
 */
import {
  createControlInterface,
  defineSubsystem,
  sleep,
  type ISubsystemDefinition,
} from '@webkrnl/core';
import {
  assertRule,
  assertSame,
  waitUntil,
  type IConformanceRule,
} from '@webkrnl/core/conformance';
import { createTestSubsystem } from '@webkrnl/core/testing';

import type {
  IAnalyticsBatch,
  IAnalyticsOptions,
  IProfilerControl,
  IProfilerOptions,
} from '../../analytics/analytics.types';
import { createProfiler } from '../../analytics/profiler/profiler';
import { CONFORMANCE_ENDPOINT, NO_INTERVAL_MS } from '../conformance.const';
import { hidePage } from '../conformance.io';
import type { IDiagnosticsSetup, IRunningDiagnostics, ITestSecurity } from '../conformance.types';
import { testEndpoint, testSecurity, testState, withDiagnostics } from '../conformance.utils';

const ANALYTICS = 'diagnostics/analytics';
const STORAGE = 'state/storage';

const state = ({ analytics }: IRunningDiagnostics) => analytics.views.state.getSnapshot();
const names = (batch: IAnalyticsBatch) => batch.events.map((event) => event.name);
/** The names of the events in memory. */
const buffered = ({ analytics }: IRunningDiagnostics) => names(analytics.commands.snapshot());

/** Gives the answer of the user, and waits until Analytics knows it. */
const answer = async (
  diagnostics: IRunningDiagnostics,
  security: ITestSecurity,
  granted: boolean,
) => {
  security.answer(granted);
  await waitUntil(() => state(diagnostics).collecting === granted, `collecting ${granted}`);
};

/**
 * @summary Returns the stand-ins, and a setup in which nothing goes out by the interval.
 * @param {boolean} [granted] The answer of the user. Without it, the user did not answer.
 * @param {Partial<IAnalyticsOptions>} [options] The options of Analytics that the rule changes.
 * @param {ReturnType<typeof testState>} [neighbors] The stand-in of State.
 */
function prepare(
  granted?: boolean,
  options: Partial<IAnalyticsOptions> = {},
  neighbors = testState(),
) {
  const server = testEndpoint();
  const security = testSecurity(granted);
  const setup: IDiagnosticsSetup = {
    logger: { persist: false },
    analytics: { send: server.send, flushIntervalMs: NO_INTERVAL_MS, ...options },
    units: [security.unit, neighbors.unit],
  };
  return { server, security, neighbors, setup };
}

/** The control of the profiler that the rule added to Analytics. */
const profilerOf = ({ unit }: IRunningDiagnostics) =>
  unit(`${ANALYTICS}/profiler`).control as unknown as IProfilerControl;

/** A profiler that gives one sample of the function `slow`. */
const testProfiler = (options: IProfilerOptions = {}) => {
  const calls = { started: 0, stopped: 0 };
  const feature = createProfiler({
    start: () => {
      calls.started++;
      return {
        sampleInterval: 10,
        stop: async () => {
          calls.stopped++;
          return {
            frames: [{ name: 'slow' }],
            resources: [],
            stacks: [{ frameId: 0 }],
            samples: [{ timestamp: 1, stackId: 0 }],
          };
        },
      };
    },
    ...options,
  });
  return { calls, options: { features: [feature] } };
};

/**
 * @summary Returns the rules of Analytics, in the order of `docs/CONFORMANCE.md`.
 * @returns {readonly IConformanceRule[]} The rules.
 * @internal
 */
export function analyticsRules(): readonly IConformanceRule[] {
  return [
    {
      id: 'DGN-11',
      level: 'must',
      title: 'Analytics collects nothing and sends nothing without the analytics grant of Consent.',
      run: () => {
        const { server, security, neighbors, setup } = prepare();
        return withDiagnostics(setup, async (diagnostics) => {
          const { track, increment, gauge, histogram, flush, snapshot } =
            diagnostics.analytics.commands;
          const collect = (name: string) => {
            track(name);
            increment(name);
            gauge(name, 1);
            histogram(name, 1);
          };
          const metrics = () => {
            const { counters, gauges, histograms, events } = snapshot();
            return [counters, gauges, histograms, events];
          };
          for (const denied of [false, true]) {
            if (denied) await answer(diagnostics, security, false);
            collect('without the grant');
            await flush();
            assertSame(metrics(), [{}, {}, {}, []], 'The buffer without the grant');
          }
          assertSame([server.tried.length, neighbors.entries.size], [0, 0], 'The batches');
          await answer(diagnostics, security, true);
          collect('with the grant');
          await flush();
          assertSame(server.accepted, ['with the grant'], 'The events with the grant');
        });
      },
    },
    {
      id: 'DGN-12',
      level: 'must',
      title:
        'A revoke deletes the buffer and the waiting batches, in memory and in Storage, also when Analytics or Storage is off at that time. A later grant does not send them.',
      run: () => {
        const { server, security, neighbors, setup } = prepare(true);
        return withDiagnostics(setup, async (diagnostics) => {
          const { unit } = diagnostics;
          /** Collects one batch that waits in Storage, and one event in the buffer. */
          const collect = async (name: string) => {
            server.answer = 503;
            const { track, flush } = diagnostics.analytics.commands;
            track(name);
            await flush();
            await waitUntil(() => neighbors.entries.size === 1, `The batch ${name} in Storage`);
            track(name);
          };
          const wiped = async (when: string) => {
            await waitUntil(() => neighbors.entries.size === 0, `The wipe in Storage, ${when}`);
            assertSame(state(diagnostics).outbox, 0, `The waiting batches, ${when}`);
            assertSame(buffered(diagnostics), [], `The buffer, ${when}`);
          };
          await collect('one');
          await answer(diagnostics, security, false);
          await wiped('while Analytics runs');

          await answer(diagnostics, security, true);
          await collect('two');
          await unit(ANALYTICS).disable();
          security.answer(false);
          await unit(ANALYTICS).enable();
          await wiped('after Analytics was off');

          await answer(diagnostics, security, true);
          await collect('three');
          await unit(STORAGE).disable();
          await answer(diagnostics, security, false);
          await answer(diagnostics, security, true);
          await unit(STORAGE).enable();
          await wiped('after Storage was off');

          server.answer = 'accept';
          diagnostics.analytics.commands.track('new');
          await diagnostics.analytics.commands.flush();
          assertSame(server.accepted, ['new'], 'The events that the server got');
        });
      },
    },
    {
      id: 'DGN-13',
      level: 'must',
      title:
        'The sample is decided one time for each session. A session outside the sample collects nothing.',
      run: () => {
        const { security, setup } = prepare(true, { sampleRate: 0.5 });
        let random = 0.49;
        return withDiagnostics({ ...setup, random: () => random }, async (diagnostics) => {
          const { track } = diagnostics.analytics.commands;
          security.signIn('ada');
          await diagnostics.kernel.settled();
          random = 0.5;
          track('one');
          await answer(diagnostics, security, false);
          await answer(diagnostics, security, true);
          track('two');
          assertSame(state(diagnostics).sampled, true, 'sampled in the same session');
          assertSame(buffered(diagnostics), ['two'], 'The events in the sample');
          security.signOut();
          await waitUntil(() => !state(diagnostics).sampled, 'The decision of the next session');
          track('three');
          assertSame(state(diagnostics).collecting, false, 'collecting outside the sample');
          assertSame(buffered(diagnostics), [], 'The events outside the sample');
        });
      },
    },
    {
      id: 'DGN-14',
      level: 'must',
      title:
        'A batch has the sums of the counters, the last gauges, the summaries of the histograms and the events in order, with an id of its own and the id of the session.',
      run: () => {
        const { server, setup } = prepare(true, { maxHistogramValues: 4 });
        return withDiagnostics({ ...setup, now: () => 1_000 }, async (diagnostics) => {
          const { increment, gauge, histogram, track, flush } = diagnostics.analytics.commands;
          increment('clicks');
          increment('clicks', 4);
          gauge('open', 1);
          gauge('open', 3);
          for (const value of [40, 10, 30, 20, 99]) histogram('ms', value);
          track('a', { page: 1 });
          track('b');
          await flush();
          increment('clicks');
          await flush();
          const [first, second] = server.tried;
          assertRule(first && second, 'The server did not get two batches.');
          const { id, sessionId, ...content } = first;
          assertSame(
            content,
            {
              createdAt: 1_000,
              counters: { clicks: 5 },
              gauges: { open: 3 },
              histograms: {
                ms: { count: 4, sum: 100, min: 10, max: 40, p50: 20, p90: 40, p99: 40 },
              },
              events: [
                { name: 'a', properties: { page: 1 }, timestamp: 1_000 },
                { name: 'b', properties: {}, timestamp: 1_000 },
              ],
            },
            'The first batch',
          );
          assertSame([second.counters, second.events], [{ clicks: 1 }, []], 'The second batch');
          assertRule(id !== '' && id !== second.id, 'The two batches have the same id.');
          assertRule(sessionId !== '', 'The batch has no session id.');
          assertSame(
            [sessionId, second.sessionId],
            [state(diagnostics).sessionId, sessionId],
            'The session ids',
          );
        });
      },
    },
    {
      id: 'DGN-15',
      level: 'must',
      title:
        'A batch goes out when batchSize events wait, after each flushIntervalMs, and before a flush ends. An empty batch never goes out.',
      run: async () => {
        const full = prepare(true, { batchSize: 2 });
        await withDiagnostics(full.setup, async (diagnostics) => {
          for (const name of ['a', 'b', 'c']) diagnostics.analytics.commands.track(name);
          await waitUntil(() => full.server.accepted.length > 0, 'The full batch');
          assertSame(full.server.tried.map(names), [['a', 'b']], 'The batches');
          assertSame(state(diagnostics).buffered, 1, 'The events that wait');
        });
        const timed = prepare(true, { flushIntervalMs: 5 });
        await withDiagnostics(timed.setup, async ({ analytics }) => {
          for (const name of ['one', 'two']) {
            analytics.commands.track(name);
            await waitUntil(() => timed.server.accepted.includes(name), `The batch ${name}`);
          }
          await analytics.commands.flush();
          assertSame(timed.server.tried.map(names), [['one'], ['two']], 'The batches of the timer');
        });
        const flushed = prepare(true);
        await withDiagnostics(flushed.setup, async ({ analytics }) => {
          const { track, flush } = analytics.commands;
          for (const steps of [0, 1, 2, 3, 4]) {
            void flush(); // has nothing to send, and ends in one of the next steps
            for (let step = 0; step < steps; step++) await Promise.resolve();
            track(`after ${steps} steps`);
            await flush();
            assertSame(flushed.server.accepted.length, steps + 1, 'The batches after a flush');
          }
        });
      },
    },
    {
      id: 'DGN-16',
      level: 'must',
      title:
        'A batch that fails, or that gets no answer in time, waits and goes out again with the same id. The batches go one after another, in order.',
      run: () => {
        const { server, setup } = prepare(true, { sendTimeoutMs: 20 });
        return withDiagnostics(setup, async (diagnostics) => {
          const { track, flush } = diagnostics.analytics.commands;
          track('a');
          for (const reply of [503, 429, 'never'] as const) {
            server.answer = reply;
            await flush();
            const { outbox, lastError } = state(diagnostics);
            assertSame(outbox, 1, `The waiting batches after the answer ${reply}`);
            assertRule(lastError, `lastError is empty after the answer ${reply}.`);
          }
          server.answer = 'accept';
          track('b');
          await Promise.all([flush(), flush()]);
          assertSame(server.tried.map(names), [['a'], ['a'], ['a'], ['a'], ['b']], 'The sends');
          const ids = new Set(server.tried.map((batch) => batch.id));
          assertSame(ids.size, 2, 'The number of batch ids');
          const { outbox, sent, lastError } = state(diagnostics);
          assertSame([outbox, sent, lastError], [0, 2, null], 'outbox, sent and lastError');
        });
      },
    },
    {
      id: 'DGN-17',
      level: 'must',
      title:
        'A batch that the server refuses for good does not stop the next ones. It is dropped, counted and reported.',
      run: () => {
        const errors: unknown[] = [];
        const { server, neighbors, setup } = prepare(true);
        const onError = (error: unknown) => errors.push(error);
        return withDiagnostics({ ...setup, onError }, async (diagnostics) => {
          const { track, flush } = diagnostics.analytics.commands;
          track('refused');
          server.answer = 413;
          await flush();
          server.answer = 'accept';
          track('next');
          await flush();
          assertSame(server.tried.map(names), [['refused'], ['next']], 'The sends');
          const { outbox, sent, dropped } = state(diagnostics);
          assertSame([outbox, sent, dropped], [0, 1, 1], 'outbox, sent and dropped');
          assertSame(errors.length, 1, 'The number of reported errors');
          await waitUntil(() => neighbors.entries.size === 0, 'The empty Storage');
        });
      },
    },
    {
      id: 'DGN-18',
      level: 'must',
      title:
        'With Network, a batch is a POST in the background with a low importance, and the batch id is its Idempotency-Key.',
      run: () => {
        const requests: Record<string, unknown>[] = [];
        const network = defineSubsystem({
          id: 'network',
          scope: 'tab',
          kind: 'featurized',
          state: { initial: {} },
          control: (ctx) =>
            createControlInterface(ctx, {
              commands: {
                request: async (config: Record<string, unknown>) => void requests.push(config),
              },
            }),
        }) as unknown as ISubsystemDefinition;
        const transport = createTestSubsystem({ id: 'transport', features: [network] });
        const { setup } = prepare(true, { send: undefined, endpoint: CONFORMANCE_ENDPOINT });
        const units = [...setup.units!, transport as unknown as ISubsystemDefinition];
        return withDiagnostics({ ...setup, units }, async ({ analytics }) => {
          analytics.commands.track('a');
          await analytics.commands.flush();
          assertSame(requests.length, 1, 'The number of requests');
          const { url, method, body, idempotencyKey, importance, background } = requests[0]!;
          const batch = body as IAnalyticsBatch;
          assertSame(
            [url, method, idempotencyKey, importance, background],
            [CONFORMANCE_ENDPOINT, 'POST', batch.id, 'LOW', true],
            'The request',
          );
          assertSame(names(batch), ['a'], 'The events of the request');
        });
      },
    },
    {
      id: 'DGN-19',
      level: 'must',
      title:
        'While the platform is offline, the batches wait. They go out when it is online again.',
      run: () => {
        const { server, neighbors, setup } = prepare(true, {}, testState({ online: false }));
        return withDiagnostics(setup, async (diagnostics) => {
          const { track, flush } = diagnostics.analytics.commands;
          for (const name of ['a', 'b']) {
            track(name);
            await flush();
          }
          assertSame(server.tried.length, 0, 'The sends while offline');
          assertSame(state(diagnostics).outbox, 2, 'The waiting batches');
          neighbors.setOnline(true);
          await waitUntil(() => server.accepted.length === 2, 'The batches after the connection');
          assertSame(server.accepted, ['a', 'b'], 'The events');
        });
      },
    },
    {
      id: 'DGN-20',
      level: 'must',
      title:
        'With Storage, the waiting batches stay after a reload, in order. More than maxStored batches do not wait: the oldest go first, and are counted. A damaged one does not stop the others.',
      run: async () => {
        const first = prepare(true, { maxStored: 2 });
        const { entries } = first.neighbors;
        await withDiagnostics(first.setup, async (diagnostics) => {
          first.server.answer = 503;
          for (const name of ['a', 'b', 'c']) {
            diagnostics.analytics.commands.track(name);
            await diagnostics.analytics.commands.flush();
          }
          await waitUntil(() => entries.size === 2, 'The two newest batches in Storage');
          const { outbox, dropped } = state(diagnostics);
          assertSame([outbox, dropped], [2, 1], 'outbox and dropped');
        });
        const [key, batch] = [...entries][0] as [string, IAnalyticsBatch];
        const properties = { amount: 1n };
        const damaged = {
          ...batch,
          id: 'old',
          createdAt: 0,
          events: [{ ...batch.events[0], properties }],
        };
        entries.set(key.replace(batch.id, 'old'), damaged);
        entries.set(key.replace(batch.id, 'odd'), { id: 'odd' });
        const second = prepare(true, {}, testState({ entries }));
        await withDiagnostics(second.setup, async () => {
          await waitUntil(() => entries.size === 0, 'The empty Storage after the reload');
          assertSame(
            second.server.tried.map(names),
            [['b'], ['c']],
            'The batches after the reload',
          );
        });
      },
    },
    {
      id: 'DGN-21',
      level: 'must',
      title:
        'When the page hides, each batch goes out as a beacon, the buffer too. A batch that the browser refuses waits.',
      run: () => {
        const beacons: [string, string[]][] = [];
        const beacon = (url: string, body: string) =>
          beacons.length < 2 && beacons.push([url, names(JSON.parse(body) as IAnalyticsBatch)]) > 0;
        const { server, setup } = prepare(true, { endpoint: CONFORMANCE_ENDPOINT, beacon });
        return withDiagnostics(setup, async (diagnostics) => {
          const { track, flush } = diagnostics.analytics.commands;
          server.answer = 503;
          track('waiting');
          await flush();
          track('buffered');
          hidePage();
          const sent = [
            [CONFORMANCE_ENDPOINT, ['waiting']],
            [CONFORMANCE_ENDPOINT, ['buffered']],
          ];
          assertSame(beacons, sent, 'The beacons');
          assertSame(state(diagnostics).outbox, 0, 'The waiting batches');
          track('refused');
          hidePage();
          assertSame(state(diagnostics).outbox, 1, 'The batches that the browser refused');
          server.answer = 'accept';
          await flush();
          assertSame(server.accepted, ['refused'], 'The events that the server got');
        });
      },
    },
    {
      id: 'DGN-22',
      level: 'should',
      title:
        'With the data saver, or a bandwidth mode that is not FULL, a batch goes out only when it is full, and not after an interval.',
      run: async () => {
        for (const settings of [{ dataSaver: true }, { bandwidthMode: 'MINIMAL' }]) {
          const options = { batchSize: 2, flushIntervalMs: 5 };
          const { server, setup } = prepare(true, options, testState({ settings }));
          await withDiagnostics(setup, async ({ analytics }) => {
            analytics.commands.track('a');
            await sleep(40); // eight intervals
            assertSame(server.tried.length, 0, 'The batches that are not full');
            analytics.commands.track('b');
            await waitUntil(() => server.accepted.length === 2, 'The full batch');
          });
        }
      },
    },
    {
      id: 'DGN-23',
      level: 'must',
      title:
        'The properties of an event are a copy that JSON can hold. No value makes track throw. A metric that is not a finite number is reported and left out.',
      run: () => {
        const errors: unknown[] = [];
        const { server, setup } = prepare(true);
        const onError = (error: unknown) => errors.push(error);
        return withDiagnostics({ ...setup, onError }, async ({ analytics }) => {
          const { track, increment, gauge, histogram, flush } = analytics.commands;
          const circular: Record<string, unknown> = {};
          circular.self = circular;
          const cart = { items: 1 };
          track('odd', {
            cart,
            circular,
            amount: 10n,
            run: () => {},
            /**
             * @summary A property that cannot be read.
             * @returns {never} Nothing.
             * @throws {Error} Always.
             */
            get broken(): never {
              throw new Error('This property cannot be read.');
            },
          });
          cart.items = 2;
          increment('clicks');
          increment('clicks', Number.NaN);
          gauge('ratio', Number.POSITIVE_INFINITY);
          histogram('ms', Number.NaN);
          await flush();
          track('next');
          await flush();
          assertSame(server.accepted, ['odd', 'next'], 'The events');
          const { counters, gauges, histograms, events } = server.tried[0]!;
          assertSame([counters, gauges, histograms], [{ clicks: 1 }, {}, {}], 'The metrics');
          assertSame(events[0]!.properties.cart, { items: 1 }, 'The copy of a property');
          assertSame(errors.length, 3, 'The number of reported errors');
        });
      },
    },
    {
      id: 'DGN-24',
      level: 'must',
      title:
        'A sign-out, or another user after Analytics was off, deletes the buffer and the waiting batches, in memory and in Storage, and starts a new session. A send of the old session does not hold up the new one.',
      run: () => {
        const { server, security, neighbors, setup } = prepare(true);
        return withDiagnostics(setup, async (diagnostics) => {
          const { kernel, unit } = diagnostics;
          /** Collects one batch that waits, and one event in the buffer. */
          const collect = async (name: string, reply: 'never' | 503) => {
            server.answer = reply;
            const { track, flush } = diagnostics.analytics.commands;
            track(name);
            void flush();
            await waitUntil(() => neighbors.entries.size === 1, `The batch ${name} in Storage`);
            track(name);
          };
          security.signIn('ada');
          await kernel.settled();
          const { sessionId } = state(diagnostics);
          await collect('of Ada', 'never');
          security.signOut();
          await waitUntil(() => neighbors.entries.size === 0, 'The wipe in Storage');
          assertSame([state(diagnostics).outbox, buffered(diagnostics)], [0, []], 'The memory');
          server.answer = 'accept';
          diagnostics.analytics.commands.track('of a guest');
          await diagnostics.analytics.commands.flush();
          assertSame(server.accepted, ['of a guest'], 'The events after the sign-out');
          assertRule(server.tried.at(-1)!.sessionId !== sessionId, 'The session is the old one.');

          security.signIn('bob');
          await kernel.settled();
          await collect('of Bob', 503);
          await unit(ANALYTICS).disable();
          security.signOut();
          security.signIn('eve');
          server.answer = 'accept';
          await unit(ANALYTICS).enable();
          await waitUntil(() => neighbors.entries.size === 0, 'The wipe for another user');
          diagnostics.analytics.commands.track('of Eve');
          await diagnostics.analytics.commands.flush();
          assertSame(server.accepted, ['of a guest', 'of Eve'], 'The events at the end');
        });
      },
    },
    {
      id: 'DGN-25',
      level: 'must',
      title:
        'While Analytics is off, its commands do not throw and nothing is collected. The buffer from before goes to Storage, and goes out after the next start.',
      run: () => {
        const { server, neighbors, setup } = prepare(true);
        return withDiagnostics(setup, async (diagnostics) => {
          const { commands } = diagnostics.analytics;
          const { sessionId } = state(diagnostics);
          commands.track('before');
          await diagnostics.unit(ANALYTICS).disable();
          assertSame(neighbors.entries.size, 1, 'The batches in Storage');
          commands.track('while off');
          commands.increment('while off');
          await commands.flush();
          assertSame(names(commands.snapshot()), [], 'The buffer while off');
          assertSame(server.tried.length, 0, 'The sends while off');
          await diagnostics.unit(ANALYTICS).enable();
          await waitUntil(() => server.tried.length > 0, 'The batch from before');
          diagnostics.analytics.commands.track('after');
          await diagnostics.analytics.commands.flush();
          assertSame(server.accepted, ['before', 'after'], 'The events');
          assertSame(server.tried[0]!.sessionId, sessionId, 'The session of the first batch');
        });
      },
    },
    {
      id: 'DGN-28',
      level: 'must',
      title:
        'The profiler measures only while Analytics collects, and one work at a time. When the grant goes away during the work, the result is deleted, also when the grant comes back.',
      run: () => {
        const { calls, options } = testProfiler();
        const { security, setup } = prepare(false, options);
        return withDiagnostics(setup, async (diagnostics) => {
          const { profile } = profilerOf(diagnostics).commands;
          const running = () => profilerOf(diagnostics).views.state.getSnapshot().running;
          assertSame(await profile('no grant', () => 1), 1, 'The result without the grant');
          assertSame(calls.started, 0, 'The profiles without the grant');

          await answer(diagnostics, security, true);
          await profile('outer', () => profile('inner', () => 2));
          await waitUntil(() => !running(), 'The end of the first profile');
          assertSame(calls, { started: 1, stopped: 1 }, 'The profiles of two works in one');
          const [event] = diagnostics.analytics.commands.snapshot().events;
          assertSame(
            [event?.name, event?.properties.profile],
            ['profile', 'outer'],
            'The event in Analytics',
          );

          await profile('revoked', async () => {
            await answer(diagnostics, security, false);
            await answer(diagnostics, security, true);
          });
          await waitUntil(() => !running(), 'The end of the second profile');
          assertSame(calls.stopped, 2, 'The profiles that ended');
          assertSame(buffered(diagnostics), [], 'The events after the revocation');
        });
      },
    },
    {
      id: 'DGN-29',
      level: 'must',
      title:
        'The work under the profiler runs one time and gives its own result or error, also when the profiler fails.',
      run: async () => {
        const broken = () => ({
          sampleInterval: 10,
          stop: () => Promise.reject(new Error('The profile failed at its end.')),
        });
        /** @throws {Error} Always, as a browser does for a page without the header. */
        const refuse = (): never => {
          throw new Error('The browser refused the profile.');
        };
        for (const start of [refuse, broken, () => null]) {
          const { setup } = prepare(true, testProfiler({ start }).options);
          await withDiagnostics(setup, async (diagnostics) => {
            await waitUntil(() => state(diagnostics).collecting, 'collecting');
            const { profile } = profilerOf(diagnostics).commands;
            let runs = 0;
            assertSame(await profile('good', () => ++runs), 1, 'The result of the work');
            const failure = new Error('The work failed.');
            const caught = await profile('bad', () => Promise.reject(failure)).catch(
              (error: unknown) => error,
            );
            assertRule(caught === failure, 'The error is not the one of the work.');
            assertSame(runs, 1, 'The number of runs');
          });
        }
      },
    },
  ];
}
