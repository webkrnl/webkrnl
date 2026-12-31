/**
 * @fileoverview
 * @summary The I/O of the conformance suite of `@webkrnl/security`.
 * @author MathAid
 */
import { RuleSkippedError } from '@webkrnl/core/conformance';

import { KEY_STORE } from '../crypto/crypto.const';
import type { IKeyRecord } from '../crypto/crypto.types';

/**
 * @summary Skips the rule when the runtime has no IndexedDB, so it cannot keep keys.
 * @throws {RuleSkippedError} When the runtime has no IndexedDB.
 * @internal
 */
export function needKeyDatabase(): void {
  if (typeof indexedDB === 'undefined') {
    throw new RuleSkippedError('This runtime has no IndexedDB, so Crypto does not keep its keys.');
  }
}

/**
 * @summary Skips the rule when the runtime has no `BroadcastChannel`.
 * @throws {RuleSkippedError} When the runtime has no `BroadcastChannel`.
 * @internal
 */
export function needBroadcastChannel(): void {
  if (typeof BroadcastChannel !== 'function') {
    throw new RuleSkippedError('This runtime has no BroadcastChannel.');
  }
}

/**
 * @summary Skips the rule when the runtime has no Web Locks.
 * @throws {RuleSkippedError} When the runtime has no Web Locks.
 * @internal
 */
export function needWebLocks(): void {
  if (typeof navigator === 'undefined' || !navigator.locks) {
    throw new RuleSkippedError('This runtime has no Web Locks.');
  }
}

/**
 * @summary Reads the records of a key database.
 * @param {string} name The option `database` of the Crypto that the rule used.
 * @returns {Promise<readonly IKeyRecord[]>} The records.
 * @throws {DOMException} When the database cannot be read.
 * @internal
 */
export function readKeyDatabase(name: string): Promise<readonly IKeyRecord[]> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(name, 1);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const database = open.result;
      const all = database.transaction(KEY_STORE).objectStore(KEY_STORE).getAll();
      all.onerror = () => reject(all.error);
      all.onsuccess = () => {
        database.close();
        resolve(all.result as IKeyRecord[]);
      };
    };
  });
}

/**
 * @summary Deletes the key database of a rule, when the runtime has IndexedDB. It never rejects.
 * @param {string} name The option `database` of the Crypto that the rule used.
 * @returns {Promise<void>} Resolves when the database is gone, or when the browser refuses.
 * @internal
 */
export function deleteKeyDatabase(name: string): Promise<void> {
  if (typeof indexedDB === 'undefined') return Promise.resolve();
  return new Promise((resolve) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    // An open connection blocks the delete. The browser deletes the database when it closes.
    request.onblocked = () => resolve();
  });
}
