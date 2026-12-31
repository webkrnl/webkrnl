/**
 * @fileoverview
 * @summary The I/O of the conformance suite of `@webkrnl/state`: private channels, and the cleanup of its databases.
 * @author MathAid
 */
import { RuleSkippedError } from '@webkrnl/core/conformance';

/**
 * @summary Makes a function that opens a `BroadcastChannel` with a name of its own, so a rule never talks to a live tab.
 * @returns {() => BroadcastChannel} Opens one more channel with the same name.
 * @throws {RuleSkippedError} When the runtime has no `BroadcastChannel`.
 * @internal
 */
export function privateChannel(): () => BroadcastChannel {
  if (typeof BroadcastChannel !== 'function') {
    throw new RuleSkippedError('This runtime has no BroadcastChannel.');
  }
  const name = `webkrnl-conformance:${crypto.randomUUID()}`;
  return () => new BroadcastChannel(name);
}

/**
 * @summary Throws {@linkcode RuleSkippedError} when the runtime has no Web Locks.
 * @returns {void}
 * @throws {RuleSkippedError} When `navigator.locks` is missing.
 * @internal
 */
export function needWebLocks(): void {
  if (typeof navigator === 'undefined' || !navigator.locks) {
    throw new RuleSkippedError('This runtime has no Web Locks.');
  }
}

/**
 * @summary Deletes what Storage kept for one rule: the IndexedDB database, the OPFS folder and the cache.
 * @description It never rejects: what the browser cannot delete now does not change the result of a rule.
 * @param {string} name The option `database` of the Storage that the rule used.
 * @returns {Promise<void>} Resolves when the data is gone, or when the browser refuses.
 * @internal
 */
export async function deleteDatabase(name: string): Promise<void> {
  if (typeof indexedDB !== 'undefined') {
    await new Promise<void>((resolve) => {
      const request = indexedDB.deleteDatabase(name);
      request.onsuccess = () => resolve();
      request.onerror = () => resolve();
      // An open connection blocks the delete. The browser deletes the database when it closes.
      request.onblocked = () => resolve();
    });
  }
  if (typeof caches !== 'undefined') await caches.delete(name).catch(() => false);
  if (typeof navigator !== 'undefined' && navigator.storage?.getDirectory) {
    await navigator.storage
      .getDirectory()
      .then((root) => root.removeEntry(name, { recursive: true }))
      .catch(() => undefined); // no folder
  }
}
