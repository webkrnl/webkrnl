/**
 * @fileoverview CacheStorage backend domain types.
 *
 * ## Overview
 * This module defines every type exclusive to the CacheStorage backend. Types
 * shared across all backends (envelopes, canonical keys, eviction policies and
 * others) live in `storage.types.ts`. This file only introduces concepts
 * specific to the CacheStorage implementation:
 *
 * - The URL-keying scheme that adapts canonical keys to the `Request → Response`
 *   model of the Cache API.
 * - Backend configuration.
 * - The transaction interface, which the CacheStorage backend uses for its
 *   best-effort buffered transaction model.
 *
 * ## Why CacheStorage requires an adapter layer
 * The Cache API was designed for intercepting and caching HTTP responses in
 * Service Workers. Its native key type is a `Request` object (or a URL string),
 * and its native value type is a `Response` object. Neither maps naturally to
 * the storage subsystem's `TCanonicalKey → IStorageEnvelope` model, so this
 * backend wraps every entry:
 *
 * - **Key**: canonical key string → synthetic URL (`https://<namespace>/<key>`)
 * - **Value**: `IStorageEnvelope<string>` → JSON body → `Response` object
 *
 * This adapter layer is entirely internal. Callers interact only with the
 * standard `IStorageBackend<string>` interface.
 *
 * ## Dependency graph (within the cache module)
 * ```
 * cache.types  <==  cache.transaction
 *              <==  cache.backend
 * ```
 * `cache.types` is a leaf: it imports nothing from the cache module itself.
 */

import type {
  TBackendKind,
  TCanonicalKey,
  ITransactionOp,
  ITransaction,
  TTransactionStrength,
  TTransactionOpKind,
} from '../../storage.types';

// ─────────────────────────────────────────────────────────────────────────────
// Lightweight in-memory index entry
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Metadata mirror for a single cache entry, held in the in-memory `_index`.
 *
 * Has the fields of `IStorageEnvelope` for the TTL check, the order of eviction
 * and the queries by prefix. It does not have the `payload` field, which is
 * only in the body of the response.
 */
export interface ICacheIndexEntry {
  /**
   * @summary The schema version of the entry.
   */
  schema_version: number;
  /**
   * @summary The time of the write, in Unix milliseconds.
   */
  written_at: number;
  /**
   * @summary The time when the entry expires, in Unix milliseconds, or `null` for never.
   */
  expires_at: number | null;
  /**
   * @summary The eviction weight of the entry.
   */
  weight: number;
  /**
   * @summary The backend that wrote the entry.
   */
  backend: TBackendKind;
}

// ─────────────────────────────────────────────────────────────────────────────
// Backend configuration
// ─────────────────────────────────────────────────────────────────────────────

/**
 * @summary Construction-time configuration for `CacheBackend`.
 *
 * @description
 * `ICacheBackendConfig` controls the two knobs that isolate and tune the
 * CacheStorage backend at construction time. Both fields are optional. Defaults
 * are documented per-field.
 *
 * A `cacheName` is the logical bucket name passed to `caches.open()`. Two
 * `CacheBackend` instances with different `cacheName` values operate on
 * completely separate cache buckets with no shared state. Use this when an
 * application needs separate storage namespaces, for example one for encrypted
 * auth tokens and one for large media manifests.
 *
 * The `maxEntries` limit is not enforced by the Cache API itself. It is an
 * application-level eviction trigger maintained by this backend. When there are
 * more than `maxEntries` entries, the backend removes the expired ones, then
 * the oldest ones. It does this before `write()` resolves.
 *
 * @example Default configuration (single global bucket)
 * ```ts
 * const backend = new CacheBackend()
 * // Uses cacheName: 'storage-cache', no maxEntries limit
 * ```
 *
 * @example Isolated per-feature buckets
 * ```ts
 * const authCache  = new CacheBackend({ cacheName: 'auth-tokens' })
 * const mediaCache = new CacheBackend({ cacheName: 'media-manifests', maxEntries: 200 })
 * ```
 *
 * @see {@link CacheBackend} for the implementation that consumes this config.
 */
export interface ICacheBackendConfig {
  /**
   * @summary Name of the Cache bucket opened with `caches.open(cacheName)`.
   * @description
   * Different names isolate independent stores within the same origin.
   * The name is visible in browser DevTools under Application → Cache Storage.
   * @default `'storage-cache'`
   */
  cacheName?: string;

  /**
   * @summary Optional upper bound on the number of entries stored in this cache bucket.
   * @description
   * When a `write()` goes over this limit, the backend removes entries until
   * the count is below `maxEntries`. It uses the LRU policy (oldest
   * `written_at` first). TTL-expired entries are swept first as a free eviction
   * pass before weight-based sorting is applied.
   *
   * Set to `undefined` (the default) to disable automatic count-based eviction.
   * Quota-pressure eviction with `evict()` is always available regardless of
   * this setting.
   * @default `undefined` (no limit)
   */
  maxEntries?: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// Buffered ops for CacheTransaction
// ─────────────────────────────────────────────────────────────────────────────

/**
 * @summary The discriminated op kind for operations buffered inside a
 * `CacheTransaction`.
 *
 * @description
 * `TCacheOpKind` narrows the set of mutation types that the Cache backend's
 * transaction implementation uses in its internal op buffer. It has the same
 * values as `TTransactionOpKind` from `storage.types`. It is a union of its
 * own, so that TypeScript can check that the code handles each kind of
 * `TCacheBufferedOp`.
 *
 * Read ops do not appear here. Reads are never buffered in a transaction buffer
 * because they do not change state and require no journaling.
 *
 * @see {@link TCacheBufferedOp} for the full per-op shape.
 */
export type TCacheOpKind = TTransactionOpKind;

/**
 * @summary A single buffered operation inside a `CacheTransaction`.
 *
 * @description
 * `TCacheBufferedOp` is the element type of `CacheTransaction`'s internal
 * `_ops` array. Each element represents a single mutation that the caller
 * has staged but not yet committed to the live Cache bucket.
 *
 * The three variants share the shape of `ITransactionOp` (`kind`, and optional
 * `key` and `prefix`). Each one adds only the data that the commit needs:
 *
 * - `write`: carries the serialized envelope JSON string that the backend will
 *   wrap in a synthetic `Response` object and store under the key's synthetic
 *   URL.
 * - `delete`: carries the canonical key, and no additional payload.
 * - `clear`: carries an optional key prefix. If absent, the entire bucket is
 *   cleared on commit.
 *
 * The payload is stored as `envelopeJson` (a pre-serialized JSON string)
 * rather than as a raw `IStorageEnvelope` object. This mirrors the on-disk
 * representation and avoids a second serialization pass at commit time.
 *
 * @template TRaw - Constrained to `string` in the cache backend context.
 *   CacheStorage stores `IStorageEnvelope<string>` because the payload has
 *   already been encrypted and serialized by the pipeline layer before
 *   reaching this backend.
 *
 * @example Snapshot of a write op inside a transaction buffer
 * ```ts
 * const op: TCacheBufferedOp = {
 *   kind:         'write',
 *   key:          'myapp:chrome:130:auth:session' as TCanonicalKey,
 *   envelopeJson: JSON.stringify({
 *     payload:        'AES-GCM-ENCRYPTED',
 *     schema_version: 2,
 *     written_at:     Date.now(),
 *     expires_at:     null,
 *     weight:         5,
 *     backend:        'cache',
 *   }),
 * }
 * ```
 *
 * @see {@link CacheTransaction} for the transaction class that holds these ops.
 * @see {@link ICacheTransaction} for the public interface consumed by the backend.
 */
export type TCacheBufferedOp =
  | ({
      /**
       * @summary The kind of operation: `write`.
       */
      kind: 'write';
      /**
       * @summary The key to write.
       */
      key: TCanonicalKey;
      /**
       * @summary The envelope, as JSON text.
       */
      envelopeJson: string;
    } & ITransactionOp)
  | ({
      /**
       * @summary The kind of operation: `delete`.
       */
      kind: 'delete';
      /**
       * @summary The key to delete.
       */
      key: TCanonicalKey;
    } & ITransactionOp)
  | ({
      /**
       * @summary The kind of operation: `clear`.
       */
      kind: 'clear';
      /**
       * @summary The prefix to clear. Without it, the commit clears every entry.
       */
      prefix?: string;
    } & ITransactionOp);

// ─────────────────────────────────────────────────────────────────────────────
// CacheStorage transaction interface
// ─────────────────────────────────────────────────────────────────────────────

/**
 * @summary The CacheStorage-specific transaction handle, extending the
 * base `ITransaction` with internal op-buffering methods.
 *
 * @description
 * `ICacheTransaction` is the internal contract between `CacheBackend` and
 * `CacheTransaction`. It extends the public `ITransaction` interface with
 * three `buffer*` methods that `CacheBackend` calls when a `transactionId`
 * is present on a mutating operation.
 *
 * A caller that gets a transaction from `CacheBackend.beginTransaction()` sees
 * only the `ITransaction` type. The `buffer*` methods are not part of the
 * public API.
 *
 * **Transaction strength: `'best-effort'`**
 *
 * The Cache API provides no native multi-entry transaction primitive. The
 * `CacheTransaction` implementation buffers ops in memory and applies them
 * sequentially in a single async commit pass. Atomicity within the JS event
 * loop is guaranteed, but there is no crash recovery mechanism (unlike the
 * OPFS backend's WAL). A crash mid-commit leaves the cache in a partially
 * applied state with no automatic recovery. This is the definition of
 * `'best-effort'` strength.
 *
 * @example Internal usage within CacheBackend
 * ```ts
 * // Inside CacheBackend.write() when transactionId is present:
 * const tx = this._getTransaction(options.transactionId)
 * tx.bufferWrite(key, JSON.stringify(envelope))
 *
 * // Inside CacheBackend.delete() when transactionId is present:
 * tx.bufferDelete(key)
 *
 * // Inside CacheBackend.clear() when transactionId is present:
 * tx.bufferClear(prefix)
 * ```
 *
 * @see {@link CacheTransaction} for the concrete implementation.
 * @see {@link ITransaction} for the public interface.
 */
export interface ICacheTransaction extends ITransaction {
  /**
   * @summary Always `'best-effort'`: CacheStorage cannot provide serializable
   * or compensating transactions.
   */
  readonly strength: Extract<TTransactionStrength, 'best-effort'>;

  /**
   * @summary The accumulated op buffer. Exposed for inspection. Do not mutate
   * externally.
   */
  readonly operations: ReadonlyArray<TCacheBufferedOp>;

  /**
   * @summary Buffer a write op.
   * @param key          - The canonical key being written.
   * @param envelopeJson - The pre-serialized JSON string of `IStorageEnvelope<string>`.
   *   Storing the serialized form avoids a redundant `JSON.stringify` at commit time.
   */
  bufferWrite(key: TCanonicalKey, envelopeJson: string): void;

  /**
   * @summary Buffer a delete op.
   * @param key - The canonical key of the entry to delete.
   */
  bufferDelete(key: TCanonicalKey): void;

  /**
   * @summary Buffer a clear op.
   * @param prefix - When present, only entries whose canonical key starts with
   *   this string are cleared. When absent, the entire cache bucket is cleared
   *   on commit.
   */
  bufferClear(prefix?: string): void;
}
