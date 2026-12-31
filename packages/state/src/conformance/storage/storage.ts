/**
 * @fileoverview
 * @summary The conformance rules of Storage: `STA-24` to `STA-37`.
 * @description The text, the source and the procedure of each rule are in `docs/CONFORMANCE.md`.
 * @author MathAid
 */
import { sleep, type ISubsystemDefinition } from '@webkrnl/core';
import {
  assertRule,
  assertSame,
  assertThrows,
  waitUntil,
  type IConformanceRule,
} from '@webkrnl/core/conformance';
import { createCrypto, toBase64Url, type TKeySource } from '@webkrnl/security';

import {
  BACKEND_KIND,
  KEY_CHECK,
  STORAGE_CHANGED,
  STORAGE_CORRUPT,
  STORAGE_ID,
  STORAGE_QUOTA,
} from '../../storage/storage.const';
import { KeyMismatchError, StorageValidationError } from '../../storage/storage.error';
import type {
  ICorruptEntry,
  IQuotaAlert,
  ISchemaLike,
  IStorageChange,
} from '../../storage/storage.types';
import type { IRunningState, IStateConformanceOptions } from '../conformance.types';
import {
  fullId,
  needPersistence,
  waitForPacket,
  withDatabase,
  withState,
} from '../conformance.utils';

/** Key material for the rules only: 32 equal bytes for each key. Without `hmac`, each unit makes its own. */
const material = (byte: number): TKeySource => ({
  kind: 'material',
  encrypt: toBase64Url(new Uint8Array(32).fill(byte)),
  hmac: toBase64Url(new Uint8Array(32).fill(byte + 1)),
});

/** An order of the rules. */
interface IOrder {
  readonly total: number;
  readonly status: string;
}

/**
 * @summary Returns the rules of Storage, in the order of `docs/CONFORMANCE.md`.
 * @param {IStateConformanceOptions} options The host and the backends of Storage.
 * @returns {readonly IConformanceRule[]} The rules.
 * @internal
 */
export function storageRules(options: IStateConformanceOptions): readonly IConformanceRule[] {
  /** A schema with the one method that Storage calls. */
  const positiveTotal: ISchemaLike<IOrder> = {
    safeParse: (value) =>
      (value as IOrder).total >= 0
        ? { success: true, data: value as IOrder }
        : { success: false, error: 'The total is negative.' },
  };
  /** Boots State one time with a Storage of its own. */
  const once = (body: (state: IRunningState) => void | Promise<void>) =>
    withDatabase(options, (storage) => withState({ storage }, body));

  return [
    {
      id: 'STA-24',
      level: 'must',
      title:
        'A collection gives back the value that it got, and undefined for a key that it does not have.',
      run: () =>
        once(async ({ storage }) => {
          const orders = storage.commands.collection<unknown>({ name: 'orders' });
          const value = { total: 10, lines: [{ name: 'Tea', count: 2 }], note: null };
          await orders.set('a', value);
          assertSame(await orders.get('a'), value, 'The value');
          assertSame(await orders.get('b'), undefined, 'The value of a missing key');
          await orders.set('a', 'second');
          assertSame(await orders.get('a'), 'second', 'The value after a second write');
          assertSame(await orders.count(), 1, 'The number of entries');
          await orders.delete('a');
          assertSame(await orders.get('a'), undefined, 'The value after delete');
        }),
    },
    {
      id: 'STA-25',
      level: 'must',
      title:
        'Two collections never share an entry, and clear removes the entries of one collection.',
      run: () =>
        once(async ({ storage }) => {
          const cart = storage.commands.collection<string>({ name: 'cart' });
          const wishes = storage.commands.collection<string>({ name: 'wishes' });
          await cart.set('item', 'tea');
          await wishes.set('item', 'cup');
          assertSame(await cart.get('item'), 'tea', 'The entry of the first collection');
          await cart.clear();
          assertSame(await cart.count(), 0, 'The number of entries after clear');
          assertSame(await wishes.get('item'), 'cup', 'The entry of the second collection');
        }),
    },
    {
      id: 'STA-26',
      level: 'must',
      title: 'With a persistent backend, the entries come back after a restart.',
      run: () =>
        withDatabase(options, async (storage) => {
          await withState({ storage }, async (state) => {
            needPersistence(state);
            await state.storage.commands.collection<string>({ name: 'notes' }).set('a', 'kept');
          });
          await withState({ storage }, async (state) => {
            const notes = state.storage.commands.collection<string>({ name: 'notes' });
            assertSame(await notes.get('a'), 'kept', 'The entry after the restart');
          });
        }),
    },
    {
      id: 'STA-27',
      level: 'must',
      title:
        'A value that does not match the schema throws StorageValidationError, and is not stored.',
      run: () =>
        once(async ({ storage }) => {
          const orders = storage.commands.collection({ name: 'orders', schema: positiveTotal });
          await assertThrows(
            () => orders.set('a', { total: -1, status: 'open' }),
            StorageValidationError,
            'A wrong value',
          );
          assertSame(await orders.count(), 0, 'The number of entries');
        }),
    },
    {
      id: 'STA-28',
      level: 'must',
      title: 'A batch writes all of its operations or none of them.',
      run: () =>
        once(async ({ storage }) => {
          const good = storage.commands.collection<string>({ name: 'good' });
          const bad = storage.commands.collection<string>({
            name: 'bad',
            serialize: () => {
              throw new Error('not serialized on purpose');
            },
          });
          await good.set('old', 'x');
          await assertThrows(
            () =>
              storage.commands.batch((batch) =>
                batch.set(good, 'new', 'y').delete(good, 'old').set(bad, 'b', 'z'),
              ),
            Error,
            'A batch with a wrong operation',
          );
          assertSame(await good.keys(), ['old'], 'The list of keys after the failed batch');
          await storage.commands.batch((batch) => batch.set(good, 'new', 'y').delete(good, 'old'));
          assertSame(await good.keys(), ['new'], 'The list of keys after the good batch');
        }),
    },
    {
      id: 'STA-29',
      level: 'must',
      title: 'Storage does not give back an entry after its time to live.',
      run: () =>
        once(async ({ storage }) => {
          const codes = storage.commands.collection<string>({ name: 'codes', ttl: 20 });
          await codes.set('short', 'x');
          await codes.set('long', 'y', { ttl: null });
          await sleep(40);
          assertSame(await codes.get('short'), undefined, 'The expired entry');
          assertSame(await codes.get('long'), 'y', 'The entry with no time to live');
          assertSame(
            (await codes.entries()).map((entry) => entry.key),
            ['long'],
            'The list of entries',
          );
        }),
    },
    {
      id: 'STA-30',
      level: 'must',
      title: 'A read of an old entry runs its migrations, and stores the result.',
      run: () =>
        once(async ({ storage }) => {
          await storage.commands.collection<unknown>({ name: 'drafts' }).set('a', { title: 'A' });
          const drafts = storage.commands.collection<unknown>({
            name: 'drafts',
            version: 3,
            migrations: {
              2: (old) => ({ ...(old as object), tags: ['new'] }),
              3: (old) => ({ ...(old as object), done: false }),
            },
          });
          const expected = { title: 'A', tags: ['new'], done: false };
          assertSame(await drafts.get('a'), expected, 'The migrated value');
          assertSame(await drafts.migrate(), 0, 'The number of old entries after the read');
        }),
    },
    {
      id: 'STA-31',
      level: 'must',
      title: 'A collection with maxEntries keeps the newest entries.',
      run: () =>
        once(async ({ storage }) => {
          const recent = storage.commands.collection<number>({ name: 'recent', maxEntries: 2 });
          for (const key of ['c', 'a', 'b']) {
            await recent.set(key, 1);
            await sleep(3); // The time of the write orders the entries.
          }
          assertSame((await recent.keys()).sort(), ['a', 'b'], 'The list of keys');
        }),
    },
    {
      id: 'STA-32',
      level: 'must',
      title: 'Nobody reads an encrypted entry without the keys.',
      run: () =>
        withDatabase(options, async (storage) => {
          const withKeys = { ...storage, keys: { source: material(7) } };
          const vault = (state: IRunningState) =>
            state.storage.commands.collection<string>({ name: 'vault', encrypt: true });
          await withState({ storage: withKeys }, async (state) => {
            needPersistence(state);
            await vault(state).set('pin', '1234');
          });
          await withState({ storage }, (state) =>
            assertThrows(() => vault(state).get('pin'), Error, 'A read without the keys'),
          );
          await withState({ storage: withKeys }, async (state) =>
            assertSame(await vault(state).get('pin'), '1234', 'The value with the keys'),
          );
        }),
    },
    {
      id: 'STA-33',
      level: 'must',
      title:
        'Storage gives no value for a corrupt entry, removes it, reports it and broadcasts storage:corrupt.',
      run: () =>
        once(async (state) => {
          const notes = state.storage.commands.collection<string>({ name: 'notes' });
          const damaged = state.storage.commands.collection<string>({
            name: 'notes',
            deserialize: () => {
              throw new Error('damaged on purpose');
            },
          });
          await notes.set('a', 'x');
          assertSame(await damaged.get('a'), undefined, 'The corrupt value');
          assertSame(await notes.count(), 0, 'The number of entries after the read');
          const [alert] = (await waitForPacket(state, STORAGE_CORRUPT)) as ICorruptEntry[];
          assertSame([alert!.collection, alert!.key], ['notes', 'a'], 'The entry of the broadcast');
          assertRule(state.errorsOf(fullId(STORAGE_ID)).length > 0, 'Storage reported no error.');
        }),
    },
    {
      id: 'STA-34',
      level: 'must',
      title:
        'An index gives the entries with the value now, and not the entries that had it before.',
      run: () =>
        once(async ({ storage }) => {
          const orders = storage.commands.collection<IOrder>({
            name: 'orders',
            indexes: { status: (order) => (order as IOrder).status },
          });
          const find = async (status: string) =>
            (await orders.lookup('status', status)).map((entry) => entry.key).sort();
          await orders.set('a', { total: 1, status: 'open' });
          await orders.set('b', { total: 2, status: 'closed' });
          assertSame(await find('open'), ['a'], 'The list of open orders');
          await orders.set('a', { total: 1, status: 'closed' });
          assertSame(await find('open'), [], 'The list of open orders after the change');
          assertSame(await find('closed'), ['a', 'b'], 'The list of closed orders');
          await orders.delete('b');
          assertSame(await find('closed'), ['a'], 'The list of closed orders after delete');
        }),
    },
    {
      id: 'STA-35',
      level: 'must',
      title:
        'Each write calls the listeners of its collection, and Storage broadcasts storage:changed without the value.',
      run: () =>
        once(async (state) => {
          const notes = state.storage.commands.collection<string>({ name: 'notes' });
          const changes: IStorageChange[] = [];
          const stop = notes.subscribe((change) => void changes.push(change));
          await state.storage.commands.collection<string>({ name: 'other' }).set('a', 'secret');
          await notes.set('a', 'secret');
          await notes.delete('a');
          stop();
          await notes.set('b', 'secret');
          assertSame(
            changes.map(({ key, op, remote }) => [key, op, remote]),
            [
              ['a', 'set', false],
              ['a', 'delete', false],
            ],
            'The list of changes',
          );
          const sent = await waitForPacket(state, STORAGE_CHANGED);
          assertSame(sent.length, 4, 'The number of broadcasts');
          assertRule(!JSON.stringify(sent).includes('secret'), 'A broadcast has the value.');
        }),
    },
    {
      id: 'STA-36',
      level: 'must',
      title:
        'While Storage and Crypto use different keys, Storage refuses encrypted writes and reports KeyMismatchError.',
      run: () =>
        withDatabase(options, async (storage) => {
          const boot = (byte: number, body: (state: IRunningState) => Promise<void>) =>
            withState(
              {
                storage: { ...storage, keys: { source: material(7) } },
                security: [
                  createCrypto({
                    hosts: ['virtual'],
                    keys: material(byte),
                    indexedDB: null,
                  }) as ISubsystemDefinition,
                ],
              },
              body,
            );
          const check = (state: IRunningState) => state.storage.views.state.getSnapshot().keyCheck;
          const write = (state: IRunningState, encrypt: boolean) =>
            state.storage.commands
              .collection<string>({ name: encrypt ? 'vault' : 'notes', encrypt })
              .set('a', 'x');
          await boot(9, async (state) => {
            await waitUntil(() => check(state) === KEY_CHECK.MISMATCH, 'The result mismatch');
            await assertThrows(() => write(state, true), KeyMismatchError, 'An encrypted write');
            await write(state, false);
            assertRule(
              state.errorsOf(fullId(STORAGE_ID)).some((error) => error instanceof KeyMismatchError),
              'Storage did not report KeyMismatchError.',
            );
          });
          await boot(7, async (state) => {
            await waitUntil(() => check(state) === KEY_CHECK.MATCH, 'The result match');
            await write(state, true);
          });
        }),
    },
    {
      id: 'STA-37',
      level: 'must',
      title: 'At the warning level of the quota, Storage broadcasts storage:quota.',
      run: () =>
        withDatabase(options, (storage) =>
          withState(
            {
              storage: {
                ...storage,
                backends: [BACKEND_KIND.MEMORY],
                quota: { warning: 0, critical: 2 },
              },
            },
            async (state) => {
              const [alert] = (await waitForPacket(state, STORAGE_QUOTA)) as IQuotaAlert[];
              assertSame(alert!.level, 'warning', 'The level');
              assertRule(
                state.storage.views.state.getSnapshot().quota !== null,
                'The state has no quota.',
              );
            },
          ),
        ),
    },
  ];
}
