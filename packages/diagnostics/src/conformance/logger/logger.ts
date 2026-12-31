/**
 * @fileoverview
 * @summary The conformance rules of the Logger: `DGN-01` to `DGN-10`, `DGN-26` and `DGN-27`.
 * @description The text, the source and the procedure of each rule are in `docs/CONFORMANCE.md`.
 * @author MathAid
 */
import { type ISubsystemDefinition } from '@webkrnl/core';
import {
  assertRule,
  assertSame,
  waitUntil,
  type IConformanceRule,
} from '@webkrnl/core/conformance';
import { createMemoryPersistence, createTestSubsystem } from '@webkrnl/core/testing';

import type { IBrowserReport, ILogEntry } from '../../logger/logger.types';
import type { IRunningDiagnostics, ITestState } from '../conformance.types';
import { gate, testSecurity, testSource, testState, withDiagnostics } from '../conformance.utils';

const LOGGER = 'diagnostics/logger';
const STORAGE = 'state/storage';

const text = ({ message }: ILogEntry) => message;
/** The messages in memory, the oldest first. */
const kept = ({ logger }: IRunningDiagnostics) => logger.views.entries.getSnapshot().map(text);
/** The messages in Storage, in the order of the writes. */
const stored = ({ entries }: ITestState) => [...entries.values()].map((e) => text(e as ILogEntry));

/** A source of browser reports that the rule calls. */
const testReports = () => {
  const listeners = new Set<(report: IBrowserReport) => void>();
  return {
    listeners,
    source: (listener: (report: IBrowserReport) => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    send: (report: IBrowserReport) => listeners.forEach((listener) => listener(report)),
  };
};

/** The report about an image that the CSP blocked. */
const blocked = (image: string, body: Readonly<Record<string, unknown>> = {}): IBrowserReport => ({
  type: 'csp-violation',
  url: 'https://app.example/account?email=ada#top',
  body: {
    effectiveDirective: 'img-src',
    disposition: 'enforce',
    blockedURL: `https://ads.example/${image}`,
    ...body,
  },
});

/**
 * @summary Returns the rules of the Logger, in the order of `docs/CONFORMANCE.md`.
 * @returns {readonly IConformanceRule[]} The rules.
 * @internal
 */
export function loggerRules(): readonly IConformanceRule[] {
  return [
    {
      id: 'DGN-01',
      level: 'must',
      title:
        'The Logger keeps an entry only at or above the level of its subsystem, or the global level. The levels stay after a reload.',
      run: async () => {
        const persistence = createMemoryPersistence();
        await withDiagnostics({ persistence }, (diagnostics) => {
          const { log, setLevel, resetLevel, isEnabled } = diagnostics.logger.commands;
          log('DEBUG', 'below the default');
          log('INFO', 'at the default');
          setLevel('ERROR');
          setLevel('DEBUG', 'sync');
          log('WARN', 'below the global level');
          log('ERROR', 'any name', { subsystemId: 'constructor' });
          log('DEBUG', 'of sync', { subsystemId: 'sync' });
          assertSame([isEnabled('WARN'), isEnabled('DEBUG', 'sync')], [false, true], 'isEnabled');
          setLevel('DEBUG', 'storage');
          resetLevel('sync');
          const refused = log('WARN', 'after the reset', { subsystemId: 'sync' });
          assertSame(refused, null, 'The result of a refused entry');
          assertSame(kept(diagnostics), ['at the default', 'any name', 'of sync'], 'The entries');
        });
        await withDiagnostics({ persistence }, ({ logger }) => {
          const { isEnabled } = logger.commands;
          assertSame(
            [isEnabled('WARN'), isEnabled('DEBUG', 'storage')],
            [false, true],
            'isEnabled after a reload',
          );
        });
      },
    },
    {
      id: 'DGN-02',
      level: 'must',
      title:
        'An entry has its level, message, subsystem, component, time, session, trace and context. No other entry has its id, also not after a reload with the same session id.',
      run: async () => {
        const entries = new Map<string, unknown>();
        const ids = new Set<string>();
        for (const page of [1, 2]) {
          const state = testState({ entries });
          const setup = { logger: { sessionId: 's1' }, units: [state.unit], now: () => 1_000 };
          await withDiagnostics(setup, async ({ logger }) => {
            const { id, ...entry } = logger.commands.log('WARN', 'Quota low', {
              subsystemId: 'storage',
              componentId: 'idb',
              traceId: 't1',
              context: { used: 90 },
            })!;
            ids.add(id).add(logger.commands.log('INFO', 'Ready')!.id);
            assertSame(
              entry,
              {
                level: 'WARN',
                message: 'Quota low',
                subsystemId: 'storage',
                componentId: 'idb',
                timestamp: 1_000,
                sessionId: 's1',
                traceId: 't1',
                context: { used: 90 },
              },
              'The entry',
            );
            await waitUntil(() => entries.size >= page * 2, `The entries of page ${page}`);
          });
        }
        assertSame([ids.size, entries.size], [4, 4], 'The number of ids and of stored entries');
      },
    },
    {
      id: 'DGN-03',
      level: 'must',
      title:
        'The context of an entry is a copy without secrets. No value in it makes log throw, and Storage can hold the copy.',
      run: () =>
        withDiagnostics({}, ({ logger }) => {
          const circular: Record<string, unknown> = {};
          circular.self = circular;
          const list = [{ password: 'hidden-1' }];
          const context = {
            Authorization: 'hidden-2',
            nested: { list, apiKey: { inner: 'hidden-3' } },
            circular,
            amount: 10n,
            run: () => 'hidden-4',
            date: new Date(Number.NaN),
            map: new Map([['a', 1]]),
            error: new TypeError('bad'),
            /**
             * @summary A property that cannot be read.
             * @returns {never} Nothing.
             * @throws {Error} Always.
             */
            get broken(): never {
              throw new Error('This property cannot be read.');
            },
            page: 7,
          };
          const entry = logger.commands.log('INFO', 'A context', { context })!;
          list.push({ password: 'hidden-5' });
          const copy = structuredClone(entry).context as Record<string, unknown>;
          assertSame(Object.keys(copy), Object.keys(context), 'The keys of the copy');
          assertSame(copy.page, 7, 'A plain value');
          assertSame(copy.error, { name: 'TypeError', message: 'bad' }, 'An error');
          assertSame((copy.nested as typeof context.nested).list.length, 1, 'The copied list');
          const written = JSON.stringify(entry);
          assertRule(!written.includes('hidden'), `The entry shows a secret: ${written}`);
          for (const odd of [new Map(), new Proxy({}, { ownKeys: () => [1] as never })]) {
            const other = logger.commands.log('INFO', 'Not a record', { context: odd as never })!;
            assertSame(typeof other.context, 'object', 'The type of the context');
          }
        }),
    },
    {
      id: 'DGN-04',
      level: 'must',
      title:
        'The memory of the Logger has a limit for entries and for traces. The oldest go first, and the state counts them.',
      run: () =>
        withDiagnostics({ logger: { maxEntries: 2, maxTraces: 1 } }, (diagnostics) => {
          const { logger } = diagnostics;
          const { log, recordTrail, clear } = logger.commands;
          for (const message of ['one', 'two', 'three']) log('INFO', message);
          for (const messageId of ['m1', 'm2'])
            recordTrail({
              kind: 'packet',
              messageId,
              traceId: 't1',
              eventId: 'e',
              source: 'app',
              outcome: 'delivered',
              reason: null,
              trail: { entries: [], dropped: 0 },
            });
          const counts = () => {
            const { entries, traces, dropped } = logger.views.state.getSnapshot();
            return [entries, traces, dropped];
          };
          assertSame(kept(diagnostics), ['two', 'three'], 'The entries');
          const messages = logger.views.traces.getSnapshot().map((record) => record.messageId);
          assertSame(messages, ['m2'], 'The traces');
          assertSame(counts(), [2, 1, 1], 'The entries, the traces and the dropped entries');
          clear();
          assertSame(kept(diagnostics), [], 'The entries after clear');
          assertSame(counts().slice(0, 2), [0, 0], 'The counts after clear');
        }),
    },
    {
      id: 'DGN-05',
      level: 'should',
      title:
        'query selects entries by level, subsystem, time, trace and text, and limit keeps the newest. export gives the same entries as JSON or as text.',
      run: () => {
        let time = 0;
        return withDiagnostics({ now: () => time }, ({ logger }) => {
          const { log, query } = logger.commands;
          const add = (message: string, at: number, level: 'INFO' | 'WARN', trace?: string) => {
            time = at;
            log(level, message, { subsystemId: level === 'WARN' ? 'sync' : 'app', traceId: trace });
          };
          add('Alpha', 10, 'INFO');
          add('Beta', 20, 'WARN', 't1');
          add('Gamma', 30, 'INFO', 't1');
          const found = (criteria: Parameters<typeof query>[0]) => query(criteria).map(text);
          assertSame(found({ levels: ['WARN'] }), ['Beta'], 'By level');
          assertSame(found({ subsystems: ['app'] }), ['Alpha', 'Gamma'], 'By subsystem');
          assertSame(found({ since: 20 }), ['Beta', 'Gamma'], 'By start time');
          assertSame(found({ until: 20 }), ['Alpha', 'Beta'], 'By end time');
          assertSame(found({ traceId: 't1' }), ['Beta', 'Gamma'], 'By trace');
          assertSame(found({ text: 'ALPHA' }), ['Alpha'], 'By text');
          assertSame(found({ limit: 2 }), ['Beta', 'Gamma'], 'With a limit');
          assertSame(found({ limit: 0 }), [], 'With the limit 0');
          const criteria = { traceId: 't1' };
          const json = JSON.parse(logger.commands.export('json', criteria)) as ILogEntry[];
          assertSame(json.map(text), ['Beta', 'Gamma'], 'The export as JSON');
          const lines = logger.commands.export('text', criteria).split('\n');
          assertRule(
            lines.length === 2 && lines[0]!.includes('Beta') && lines[1]!.includes('Gamma'),
            `The export as text is ${JSON.stringify(lines)}.`,
          );
        });
      },
    },
    {
      id: 'DGN-06',
      level: 'must',
      title:
        'The Logger records each packet of the Queue and each broadcast of the Notification Center, also when they start later. A failure is also an entry, and one trace id gives both.',
      run: () => {
        const queue = testSource('queue');
        const notification = testSource('notification');
        const transport = createTestSubsystem({
          id: 'transport',
          features: [queue.feature, notification.feature],
        }) as unknown as ISubsystemDefinition;
        return withDiagnostics({ units: [transport] }, async (diagnostics) => {
          const { logger, unit } = diagnostics;
          await unit('transport/notification').disable();
          await unit('transport/notification').enable();
          await unit(LOGGER).disable();
          assertSame([queue.observers, notification.observers], [0, 0], 'The observers while off');
          await unit(LOGGER).enable();
          queue.emit({ messageId: 'm1' });
          queue.emit({ messageId: 'm2', outcome: 'failed', reason: 'No answer' });
          notification.emit({
            messageId: 'm3',
            deliveries: [
              { subscriber: 'cart', outcome: 'delivered' },
              { subscriber: 'badge', outcome: 'failed', reason: 'It threw' },
            ] as never,
          });
          queue.emit({ messageId: 'm4', traceId: 't2' });
          const trace = logger.commands.trace('t1');
          assertSame(
            trace.records.map(({ kind, messageId }) => [kind, messageId]),
            [
              ['packet', 'm1'],
              ['packet', 'm2'],
              ['broadcast', 'm3'],
            ],
            'The records of the trace',
          );
          assertSame(
            trace.entries.map(({ level, subsystemId }) => [level, subsystemId]),
            [
              ['ERROR', 'app'],
              ['WARN', 'badge'],
            ],
            'The entries of the trace',
          );
        });
      },
    },
    {
      id: 'DGN-07',
      level: 'must',
      title:
        'A sink gets each entry one time, in order, also the newest entries from before it came. An entry that it refuses does not stop the next ones.',
      run: () => {
        const errors: unknown[] = [];
        const setup = {
          logger: { sinkCapacity: 2 },
          onError: (error: unknown) => errors.push(error),
        };
        return withDiagnostics(setup, async ({ logger }) => {
          const { log, bindSink, unbindSink } = logger.commands;
          const got: string[] = [];
          /**
           * @summary Takes one entry.
           * @throws {RangeError} For the entry `refused`.
           */
          const sink = (entry: ILogEntry) => {
            if (entry.message === 'refused') throw new RangeError('The sink refuses this entry.');
            got.push(entry.message);
          };
          const bound = () => logger.views.state.getSnapshot().sinkBound;
          for (const message of ['one', 'two', 'three']) log('INFO', message);
          await bindSink(sink);
          assertSame(bound(), true, 'sinkBound');
          for (const message of ['four', 'refused', 'five']) log('INFO', message);
          unbindSink();
          assertSame(bound(), false, 'sinkBound after unbindSink');
          log('INFO', 'six');
          assertSame(got, ['two', 'three', 'four', 'five'], 'The entries before the next sink');
          await bindSink(sink);
          assertSame(got, ['two', 'three', 'four', 'five', 'six'], 'The entries of the sink');
          assertSame(errors.length, 1, 'The number of reported errors');
        });
      },
    },
    {
      id: 'DGN-08',
      level: 'must',
      title:
        'With Storage, the entries stay after a reload, also those from before Storage came. An entry that Storage refuses is reported, and the next ones are stored. With persist false nothing is stored.',
      run: async () => {
        const errors: unknown[] = [];
        const state = testState();
        state.faults.refuse = (value) => text(value as ILogEntry) === 'refused';
        const setup = { units: [state.unit], onError: (error: unknown) => errors.push(error) };
        await withDiagnostics(setup, async ({ logger, unit }) => {
          await unit(STORAGE).disable();
          for (const message of ['early', 'refused', 'late']) logger.commands.log('INFO', message);
          await unit(STORAGE).enable();
          await waitUntil(() => state.entries.size === 2, 'The entries from before Storage');
          logger.commands.log('INFO', 'after');
          await waitUntil(() => state.entries.size === 3, 'The entry after a refused one');
        });
        assertSame(errors.length, 1, 'The number of reported errors');
        const quiet = { logger: { persist: false }, units: [state.unit] } as const;
        await withDiagnostics(quiet, async ({ kernel, logger }) => {
          logger.commands.log('INFO', 'in memory only');
          await kernel.settled();
        });
        await withDiagnostics({ units: [state.unit] }, async ({ logger }) => {
          const { history } = logger.commands;
          assertSame((await history()).map(text), ['early', 'late', 'after'], 'The history');
          assertSame((await history(1)).map(text), ['after'], 'The newest entry of the history');
        });
      },
    },
    {
      id: 'DGN-09',
      level: 'must',
      title:
        'A sign-out wipes the entries and the traces, in memory, in the buffers and in Storage. An entry from before the sign-out does not come back later.',
      run: () => {
        const security = testSecurity();
        const state = testState();
        return withDiagnostics({ units: [security.unit, state.unit] }, async (diagnostics) => {
          const { kernel, logger, unit } = diagnostics;
          const { log, recordTrail, bindSink } = logger.commands;
          security.signIn('ada');
          await kernel.settled();
          log('INFO', 'of Ada', { traceId: 't1' });
          recordTrail({
            kind: 'packet',
            messageId: 'm1',
            traceId: 't1',
            eventId: 'e',
            source: 'app',
            outcome: 'delivered',
            reason: null,
            trail: { entries: [], dropped: 0 },
          });
          await waitUntil(() => state.entries.size === 1, 'The entry in Storage');
          const slow = gate();
          state.faults.hold = slow.opened;
          log('INFO', 'of Ada, on its way');
          security.signOut();
          await waitUntil(() => kept(diagnostics).length === 0, 'The wipe in memory');
          slow.open();
          await waitUntil(() => state.cleared > 0, 'The wipe in Storage');
          log('INFO', 'of a guest');
          await waitUntil(() => stored(state).includes('of a guest'), 'The next entry');
          assertSame(stored(state), ['of a guest'], 'The stored entries');
          assertSame(logger.commands.trace('t1').records, [], 'The traces');

          security.signIn('bob');
          await kernel.settled();
          await unit(STORAGE).disable();
          log('INFO', 'of Bob');
          security.signOut();
          await waitUntil(() => kept(diagnostics).length === 0, 'The second wipe in memory');
          await unit(STORAGE).enable();
          await waitUntil(() => state.entries.size === 0, 'The wipe when Storage comes back');
          log('INFO', 'the last one');
          await waitUntil(() => state.entries.size > 0, 'The last entry');
          assertSame(stored(state), ['the last one'], 'The stored entries at the end');
          const got: string[] = [];
          await bindSink((entry) => void got.push(entry.message));
          assertSame(got, ['the last one'], 'The entries of a sink that comes later');
        });
      },
    },
    {
      id: 'DGN-10',
      level: 'must',
      title:
        'While the Logger is off, its commands do not throw and log keeps nothing. After it starts again, the counts are right.',
      run: () =>
        withDiagnostics({}, async (diagnostics) => {
          const { logger, unit } = diagnostics;
          const { log, isEnabled, query, trace, history } = logger.commands;
          log('INFO', 'before');
          await unit(LOGGER).disable();
          assertSame(log('ERROR', 'while off'), null, 'The result of log while off');
          assertSame(isEnabled('ERROR'), false, 'isEnabled while off');
          query();
          trace('t1');
          logger.commands.export('text');
          await history();
          await unit(LOGGER).enable();
          diagnostics.logger.commands.log('INFO', 'after');
          assertSame(kept(diagnostics), ['before', 'after'], 'The entries');
          const { entries } = diagnostics.logger.views.state.getSnapshot();
          assertSame(entries, 2, 'The count of the entries');
        }),
    },
    {
      id: 'DGN-26',
      level: 'must',
      title:
        'A report of the browser becomes one entry of the subsystem browser. An equal report makes no second entry, and no URL in an entry has a query or a hash.',
      run: () => {
        const { source, send } = testReports();
        return withDiagnostics({ logger: { browserReports: { source } } }, ({ logger }) => {
          send(blocked('a.png?user=ada', { lineNumber: 13 }));
          send(blocked('a.png?user=ada', { lineNumber: null })); // the second source
          send(blocked('a.png', { disposition: 'report' }));
          send({
            type: 'deprecation',
            url: 'https://app.example/',
            body: {
              id: 'OldApi',
              message: 'OldApi goes away.',
              sourceFile: 'https://app.example/a.js?u=ada',
            },
          });
          const entries = logger.views.entries.getSnapshot();
          assertSame(
            entries.map((e) => [e.level, e.subsystemId, e.componentId]),
            [
              ['ERROR', 'browser', 'csp-violation'],
              ['WARN', 'browser', 'csp-violation'],
              ['WARN', 'browser', 'deprecation'],
            ],
            'The entries',
          );
          assertRule(
            !JSON.stringify(entries).includes('ada'),
            'An entry has the query of a URL. It can hold data of the user.',
          );
        });
      },
    },
    {
      id: 'DGN-27',
      level: 'must',
      title:
        'The Logger keeps at most maxReports different browser reports, and starts again after a sign-out. A Logger that is off follows no reports.',
      run: () => {
        const { source, send, listeners } = testReports();
        const security = testSecurity();
        return withDiagnostics(
          { units: [security.unit], logger: { browserReports: { source, maxReports: 2 } } },
          async (diagnostics) => {
            const { kernel, unit } = diagnostics;
            security.signIn('ada');
            await kernel.settled();
            for (const image of ['a.png', 'b.png', 'c.png']) send(blocked(image));
            assertSame(kept(diagnostics).length, 2, 'The entries with maxReports: 2');
            security.signOut();
            await waitUntil(() => kept(diagnostics).length === 0, 'The wipe in memory');
            send(blocked('a.png'));
            assertSame(kept(diagnostics).length, 1, 'The entries after the sign-out');
            await unit(LOGGER).disable();
            assertSame(listeners.size, 0, 'The listeners while the Logger is off');
          },
        );
      },
    },
  ];
}
