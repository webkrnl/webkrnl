/**
 * @fileoverview
 * @summary The conformance rules of Sync: `STA-38` to `STA-51`.
 * @description The text, the source and the procedure of each rule are in `docs/CONFORMANCE.md`.
 * @author MathAid
 */
import { sleep } from '@webkrnl/core';
import {
  assertRule,
  assertSame,
  waitUntil,
  type IConformanceRule,
} from '@webkrnl/core/conformance';

import { createStaticEnvironment } from '../../device/environment';
import { STORAGE_ID } from '../../storage/storage.const';
import { SYNC_FAILED, SYNC_ID } from '../../sync/sync.const';
import type {
  IChange,
  IEntityDefinition,
  IRemoteChange,
  ISyncFailed,
  ISyncOptions,
  TConflictStrategy,
} from '../../sync/sync.types';
import { TWO_TABS_WAIT_MS } from '../conformance.const';
import { needWebLocks } from '../conformance.io';
import type { IRunningState, IStateConformanceOptions } from '../conformance.types';
import {
  fullId,
  needPersistence,
  waitForPacket,
  withDatabase,
  withState,
} from '../conformance.utils';

/** The data of the rules. */
interface ITodo {
  readonly title: string;
}

/**
 * Sync for one rule: no interval, and short waits between the retries. The name is new for each rule, because
 * the name is also the Web Lock of the replay. A rule never waits for another rule or for a live application.
 */
const fastSync = (): ISyncOptions & { readonly name: string } => ({
  name: `conformance-${crypto.randomUUID()}`,
  intervalMs: false,
  retry: { baseMs: 1 },
});

/** Declares the entity `todos` with the handlers of a rule. */
const todosOf = (state: IRunningState, handlers: Omit<IEntityDefinition<ITodo>, 'name'>) =>
  state.sync.commands.entity<ITodo>({ name: 'todos', ...handlers });

/** An error of the server with an HTTP status. */
const httpError = (status: number) => Object.assign(new Error(`status ${status}`), { status });

const emptyOutbox = (state: IRunningState, timeoutMs?: number) =>
  waitUntil(() => state.sync.commands.outbox().length === 0, 'The empty outbox', timeoutMs);

/** Sets the connection, and waits until the units saw it. */
const setOnline = async (state: IRunningState, online: boolean) => {
  state.environment.set({ online });
  await state.platform.settle();
};

/**
 * @summary Returns the rules of Sync, in the order of `docs/CONFORMANCE.md`.
 * @param {IStateConformanceOptions} options The host and the backends of Storage.
 * @returns {readonly IConformanceRule[]} The rules.
 * @internal
 */
export function syncRules(options: IStateConformanceOptions): readonly IConformanceRule[] {
  return [
    {
      id: 'STA-38',
      level: 'must',
      title: 'A change leaves the outbox only after its push handler confirms it.',
      run: () =>
        withState({ sync: fastSync() }, async (state) => {
          let confirm = () => {};
          const answer = new Promise<void>((resolve) => (confirm = resolve));
          const pushed: IChange<ITodo>[] = [];
          const todos = todosOf(state, {
            push: (change) => {
              pushed.push(change);
              return answer;
            },
          });
          const change = await todos.create('t1', { title: 'Tea' });
          try {
            await waitUntil(() => pushed.length === 1, 'The push');
            assertSame(
              state.sync.commands.outbox().map((c) => c.id),
              [change!.id],
              'The outbox before the answer',
            );
            assertSame(state.sync.views.state.getSnapshot().pending, 1, 'The pending count');
          } finally {
            confirm(); // The stop of Sync waits for the push.
          }
          await emptyOutbox(state);
          assertSame(
            pushed.map((c) => [c.id, c.op, c.entityId, c.data]),
            [[change!.id, 'create', 't1', { title: 'Tea' }]],
            'The pushed change',
          );
        }),
    },
    {
      id: 'STA-39',
      level: 'must',
      title: 'After a transient failure Sync pushes the change again with the same id.',
      run: () =>
        withState({ sync: fastSync() }, async (state) => {
          const failures = [new TypeError('no connection'), httpError(503), httpError(429)];
          const ids: string[] = [];
          const todos = todosOf(state, {
            push: async (change) => {
              ids.push(change.id);
              const failure = failures.shift();
              if (failure) throw failure;
            },
          });
          const change = await todos.update('t1', { title: 'Tea' });
          await emptyOutbox(state);
          assertSame(ids, Array(4).fill(change!.id), 'The list of the pushed ids');
          assertSame(state.sync.views.state.getSnapshot().failed, 0, 'The failed count');
        }),
    },
    {
      id: 'STA-40',
      level: 'must',
      title: 'Changes to one entity that were never sent become one change.',
      run: () =>
        withState({ sync: fastSync() }, async (state) => {
          await setOnline(state, false);
          const todos = todosOf(state, { push: async () => {} });
          await todos.create('created', { title: 'A' });
          await todos.update('created', { title: 'B' });
          await todos.update('updated', { title: 'A' });
          await todos.remove('updated');
          await todos.create('dropped', { title: 'A' });
          await todos.remove('dropped');
          assertSame(
            state.sync.commands.outbox().map((c) => [c.entityId, c.op, c.data]),
            [
              ['created', 'create', { title: 'B' }],
              ['updated', 'delete', null],
            ],
            'The outbox',
          );
        }),
    },
    {
      id: 'STA-41',
      level: 'must',
      title:
        'A change that was sent keeps its id and its data, and a later change to the same entity waits for it.',
      run: () =>
        withState({ sync: fastSync() }, async (state) => {
          const pushed: [string, string | undefined][] = [];
          const todos = todosOf(state, {
            push: async (change) => {
              pushed.push([change.id, change.data?.title]);
              if (pushed.length > 1) return;
              state.environment.set({ online: false });
              throw new TypeError('no answer');
            },
          });
          const first = await todos.update('t1', { title: 'A' });
          await waitUntil(() => todos.pending()[0]?.error != null, 'The failed push');
          const second = await todos.update('t1', { title: 'B' });
          assertRule(first!.id !== second!.id, 'The later change has the id of the sent change.');
          await setOnline(state, true);
          await emptyOutbox(state);
          assertSame(
            pushed,
            [
              [first!.id, 'A'],
              [first!.id, 'A'],
              [second!.id, 'B'],
            ],
            'The list of pushes',
          );
        }),
    },
    {
      id: 'STA-42',
      level: 'must',
      title:
        'After a permanent failure Sync keeps the change as failed, reports it and broadcasts sync:failed. retryFailed sends it again.',
      run: () =>
        withState({ sync: fastSync() }, async (state) => {
          const refused = httpError(422);
          const ids: string[] = [];
          const todos = todosOf(state, {
            push: async (change) => {
              if (ids.push(change.id) === 1) throw refused;
            },
          });
          const change = await todos.update('t1', { title: 'Tea' });
          const failed = () => state.sync.views.state.getSnapshot().failed;
          await waitUntil(() => failed() === 1, 'The failed change');
          const [notice] = (await waitForPacket(state, SYNC_FAILED)) as ISyncFailed[];
          assertSame(notice!.changeId, change!.id, 'The change of the broadcast');
          assertRule(
            state.errorsOf(fullId(SYNC_ID)).includes(refused),
            'Sync did not report the error.',
          );
          await state.sync.commands.syncNow();
          assertSame(ids.length, 1, 'The number of pushes before retryFailed');
          assertSame(await state.sync.commands.retryFailed(), 1, 'The answer of retryFailed');
          await emptyOutbox(state);
          assertSame(ids, [change!.id, change!.id], 'The list of the pushed ids');
        }),
    },
    {
      id: 'STA-43',
      level: 'must',
      title:
        'Sync resolves a conflict with the strategy of the entity: server-wins, client-wins or merge.',
      async run() {
        const expected: Record<Exclude<TConflictStrategy, 'manual'>, unknown> = {
          'server-wins': { pushed: [['local', false]], applied: ['remote'] },
          'client-wins': {
            pushed: [
              ['local', false],
              ['local', true],
            ],
            applied: [],
          },
          merge: {
            pushed: [
              ['local', false],
              ['local+remote', true],
            ],
            applied: [],
          },
        };
        for (const [conflict, result] of Object.entries(expected)) {
          await withState({ sync: fastSync() }, async (state) => {
            const pushed: [string | undefined, boolean][] = [];
            const applied: (string | undefined)[] = [];
            const todos = todosOf(state, {
              conflict: conflict as TConflictStrategy,
              push: async (change) => {
                pushed.push([change.data?.title, change.force]);
                return change.force ? undefined : { conflict: { title: 'remote' } };
              },
              apply: (change) => void applied.push(change.data?.title),
              merge: (local, remote) => ({ title: `${local.title}+${remote.title}` }),
            });
            await todos.update('t1', { title: 'local' });
            await waitUntil(() => pushed.length > 0, 'The push');
            await emptyOutbox(state);
            assertSame({ pushed, applied }, result, `The result of ${conflict}`);
          });
        }
      },
    },
    {
      id: 'STA-44',
      level: 'must',
      title: 'With the strategy manual, Sync keeps a conflict until resolve.',
      run: () =>
        withState({ sync: fastSync() }, async (state) => {
          const pushed: [string, string | undefined, boolean][] = [];
          const applied: [string, string | undefined][] = [];
          const todos = todosOf(state, {
            conflict: 'manual',
            push: async (change) => {
              pushed.push([change.entityId, change.data?.title, change.force]);
              return change.force ? undefined : { conflict: { title: 'remote' } };
            },
            apply: (change) => void applied.push([change.entityId, change.data?.title]),
          });
          const mine = await todos.update('mine', { title: 'local' });
          const theirs = await todos.update('theirs', { title: 'local' });
          const conflicts = () => state.sync.views.state.getSnapshot().conflicts;
          await waitUntil(() => conflicts() === 2, 'The two conflicts');
          await state.sync.commands.syncNow();
          assertSame(pushed.length, 2, 'The number of pushes before resolve');
          await state.sync.commands.resolve(mine!.id, 'local');
          await state.sync.commands.resolve(theirs!.id, 'remote');
          await emptyOutbox(state);
          assertSame(pushed.slice(2), [['mine', 'local', true]], 'The pushes after resolve');
          assertSame(applied, [['theirs', 'remote']], 'The applied changes');
        }),
    },
    {
      id: 'STA-45',
      level: 'must',
      title:
        'Sync applies the pulled changes and pulls the next ones from the new cursor. A local change that waits wins over a pulled one.',
      run: () =>
        withState({ sync: { ...fastSync(), retry: { retries: 0 } } }, async (state) => {
          const cursors: (string | null)[] = [];
          const applied: string[] = [];
          const feed: IRemoteChange<ITodo>[] = [
            { entityId: 'local', op: 'upsert', data: { title: 'remote' } },
            { entityId: 'other', op: 'upsert', data: { title: 'remote' } },
          ];
          const todos = todosOf(state, {
            push: () => Promise.reject(new TypeError('no connection')),
            pull: async (cursor) => {
              cursors.push(cursor);
              return { changes: cursor === null ? feed : [], cursor: 'c1' };
            },
            apply: (change) => void applied.push(change.entityId),
          });
          await todos.update('local', { title: 'local' });
          await state.sync.commands.syncNow();
          await state.sync.commands.syncNow();
          assertSame(cursors, [null, 'c1'], 'The list of cursors');
          assertSame(applied, ['other'], 'The list of applied changes');
        }),
    },
    {
      id: 'STA-46',
      level: 'must',
      title:
        'Sync pushes nothing while the platform is offline or Sync is paused, and sends the outbox after that.',
      run: () =>
        withState({ sync: fastSync() }, async (state) => {
          const pushed: string[] = [];
          const todos = todosOf(state, {
            push: async (change) => void pushed.push(change.entityId),
          });
          const status = () => state.sync.views.state.getSnapshot().status;
          await setOnline(state, false);
          await todos.update('t1', { title: 'Tea' });
          // A run that started online ends first, then the status changes.
          await waitUntil(() => status() === 'OFFLINE', 'The status OFFLINE');
          await state.sync.commands.syncNow();
          assertSame(pushed, [], 'The pushes offline');
          await setOnline(state, true);
          await emptyOutbox(state);
          state.sync.commands.pause();
          await todos.update('t2', { title: 'Cups' });
          await waitUntil(() => status() === 'PAUSED', 'The status PAUSED');
          await state.sync.commands.syncNow();
          assertSame(pushed, ['t1'], 'The pushes while Sync is paused');
          state.sync.commands.resume();
          await emptyOutbox(state);
          assertSame(pushed, ['t1', 't2'], 'The list of pushes');
        }),
    },
    {
      id: 'STA-47',
      level: 'must',
      title: 'With a persistent Storage, the outbox comes back after a restart.',
      run: () =>
        withDatabase(options, async (storage) => {
          const sync = fastSync();
          const device = { environment: createStaticEnvironment({ online: false }) };
          const id = await withState({ storage, sync, device }, async (state) => {
            needPersistence(state);
            await boundOutbox(state);
            const todos = todosOf(state, { push: async () => {} });
            return (await todos.create('t1', { title: 'Tea' }))!.id;
          });
          await withState({ storage, sync }, async (state) => {
            const pushed: string[] = [];
            todosOf(state, { push: async (change) => void pushed.push(change.id) });
            await waitUntil(() => pushed.length > 0, 'The push after the restart');
            await emptyOutbox(state);
            assertSame(pushed, [id], 'The list of the pushed ids');
          });
        }),
    },
    {
      id: 'STA-48',
      level: 'must',
      title: 'Two tabs with one outbox push each change one time.',
      run: () =>
        withDatabase(options, async (storage) => {
          needWebLocks();
          const pushed: string[] = [];
          const count = 5;
          const sync = fastSync();
          const tab = <T>(body: (state: IRunningState) => Promise<T>) =>
            withState({ storage, sync }, async (state) => {
              needPersistence(state);
              await setOnline(state, false);
              await boundOutbox(state);
              return body(state);
            });
          await tab((first) =>
            tab(async (second) => {
              const handlers = {
                push: async (change: IChange<ITodo>) => void pushed.push(change.id),
              };
              const todos = todosOf(first, handlers);
              todosOf(second, handlers);
              const ids: string[] = [];
              for (let i = 0; i < count; i++) {
                ids.push((await todos.create(`t${i}`, { title: 'Tea' }))!.id);
              }
              await waitUntil(
                () => second.sync.commands.outbox().length === count,
                'The outbox in the second tab',
                TWO_TABS_WAIT_MS,
              );
              await Promise.all([setOnline(first, true), setOnline(second, true)]);
              await Promise.all([
                emptyOutbox(first, TWO_TABS_WAIT_MS),
                emptyOutbox(second, TWO_TABS_WAIT_MS),
              ]);
              assertSame([...pushed].sort(), [...ids].sort(), 'The list of the pushed ids');
            }),
          );
        }),
    },
    {
      id: 'STA-49',
      level: 'must',
      title:
        'On sign-out Sync wipes the outbox and the cursors, so the next user never sends them.',
      run: () =>
        withDatabase(options, (storage) => {
          const sync = fastSync();
          return withState({ storage, sync }, async (state) => {
            await boundOutbox(state);
            const pushed: string[] = [];
            const cursors: (string | null)[] = [];
            const todos = todosOf(state, {
              push: async (change) => void pushed.push(change.entityId),
              pull: async (cursor) => {
                cursors.push(cursor);
                return { changes: [], cursor: 'c1' };
              },
            });
            state.auth.signIn('conformance-user-1');
            await state.platform.settle();
            await state.sync.commands.syncNow();
            await setOnline(state, false);
            await todos.update('private', { title: 'Private' });
            state.auth.signOut();
            await emptyOutbox(state);
            const stored = state.storage.commands.collection({ name: `sync.outbox.${sync.name}` });
            await waitUntil(async () => (await stored.count()) === 0, 'The empty collection');
            const before = cursors.length;
            state.auth.signIn('conformance-user-2');
            await setOnline(state, true);
            await state.sync.commands.syncNow();
            assertSame(pushed, [], 'The list of pushes');
            assertSame(cursors[before], null, 'The cursor of the next user');
          });
        }),
    },
    {
      id: 'STA-51',
      level: 'must',
      title:
        'A change goes out only while the user who made it is signed in, also when the session ended while Sync was off. A guest does not wait for it, and another user never sends it.',
      run: () =>
        withDatabase(options, (storage) =>
          withState({ storage, sync: fastSync() }, async (state) => {
            const pushed: string[] = [];
            const todos = todosOf(state, {
              push: async (change) => void pushed.push(change.entityId),
            });
            /** A user makes a change without a connection. The session ends while Sync is off. */
            const visit = async (user: string, entityId: string) => {
              await boundOutbox(state);
              state.auth.signIn(user);
              await state.platform.settle();
              await setOnline(state, false);
              await todos.update(entityId, { title: 'Private' });
              await state.platform.unit(fullId(SYNC_ID)).disable();
              state.auth.signOut();
              await setOnline(state, true);
              await state.platform.unit(fullId(SYNC_ID)).enable();
              await boundOutbox(state);
              await state.sync.commands.syncNow();
            };
            await visit('conformance-user-1', 'first');
            await todos.update('guest', { title: 'Public' });
            await state.sync.commands.syncNow();
            assertSame(pushed, ['guest'], 'The pushes while nobody is signed in');
            state.auth.signIn('conformance-user-2');
            await emptyOutbox(state);
            await visit('conformance-user-2', 'second');
            assertSame(pushed, ['guest'], 'The pushes after another user signed in');
            await sleep(5); // the run that Sync planned at its start ends before the user comes back
            await state.sync.commands.syncNow();
            state.auth.signIn('conformance-user-2');
            await waitUntil(() => pushed.length > 1, 'The push for the user who came back');
            assertSame(pushed, ['guest', 'second'], 'The list of pushes');
          }),
        ),
    },
    {
      id: 'STA-50',
      level: 'must',
      title:
        'The outbox is pending work in Device until the server confirms it: one entry for each entity type.',
      run: () =>
        withState({ sync: fastSync() }, async (state) => {
          await setOnline(state, false);
          const todos = todosOf(state, { push: async () => {} });
          const notes = state.sync.commands.entity<ITodo>({ name: 'notes', push: async () => {} });
          await todos.update('t1', { title: 'Tea' });
          await todos.update('t2', { title: 'Cups' });
          await notes.update('n1', { title: 'Buy tea' });
          const pending = () =>
            state.device.views.state.getSnapshot().pending.map((work) => work.label);
          assertSame(
            pending(),
            ['2 changes to todos waiting', '1 change to notes waiting'],
            'The pending work',
          );
          await setOnline(state, true);
          await emptyOutbox(state);
          assertSame(pending(), [], 'The pending work after the push');
        }),
    },
  ];
}

/** Waits until the outbox uses the collection of Storage. */
function boundOutbox(state: IRunningState): Promise<void> {
  return waitUntil(
    () => state.sync.views.state.getSnapshot().persistent,
    `The outbox in ${fullId(STORAGE_ID)}`,
  );
}
