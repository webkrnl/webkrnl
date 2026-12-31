/**
 * @fileoverview OPFS backend domain types.
 *
 * ## Overview
 * This module defines every type that is exclusive to the OPFS backend. Types
 * shared across all backends (envelopes, canonical keys and others) live in
 * `storage.types.ts`. This file has only the types of OPFS. These are the
 * execution context, the format of the manifest on disk, the write-ahead log
 * (WAL), the file adapter, the configuration and the transaction.
 *
 * ## Dependency graph (within the OPFS module)
 * ```
 * opfs.types  <==  opfs.io
 *             <==  opfs.helpers
 *             <==  opfs.transaction
 *             <==  opfs.backend
 * ```
 * `opfs.types` is a leaf. It imports nothing from the OPFS module itself.
 */

import type {
  TBackendKind,
  TCanonicalKey,
  ITransactionOp,
  ITransaction,
  TTransactionStrength,
  TTransactionOpKind,
} from '../../storage.types';

import type { OPFS_EXECUTION_CONTEXTS } from './opfs.const';

/**
 * @summary A `FileSystemSyncAccessHandle` (WebWorker-lib only), narrowed to the members this file calls.
 * @remarks The type is declared here, because JSR does not permit a
 * triple-slash directive such as `/// <reference lib="WebWorker" />`. That
 * directive also puts `WebWorker` in the `lib` of every consumer. JSR does not
 * permit `declare global` either (see {@link IOPFSFileHandleWithSync}).
 * @internal
 */
export interface IOPFSSyncAccessHandle {
  getSize(): number;
  read(buffer: ArrayBufferView, options?: { at?: number }): number;
  write(buffer: ArrayBufferView, options?: { at?: number }): number;
  truncate(newSize: number): void;
  flush(): void;
  close(): void;
}

/**
 * @summary A `FileSystemFileHandle` with the WebWorker-only `createSyncAccessHandle` member.
 * @remarks A local extension of the public type `FileSystemFileHandle`. The one
 * place that needs it uses a cast. It does not change the global type, because
 * JSR refuses that.
 * @internal
 */
export interface IOPFSFileHandleWithSync extends FileSystemFileHandle {
  createSyncAccessHandle(): Promise<IOPFSSyncAccessHandle>;
}

// ─────────────────────────────────────────────────────────────────────────────
// Execution context
// ─────────────────────────────────────────────────────────────────────────────
/**
 * Identifies the JavaScript execution context in which the OPFS backend is
 * running.
 *
 * @remarks
 * The distinction matters because `FileSystemSyncAccessHandle` (the fastest
 * OPFS IO path) is only available inside Worker contexts (SharedWorker,
 * DedicatedWorker, ServiceWorker). On the main UI thread the only available IO
 * path is the fully async `FileSystemWritableFileStream`.
 *
 * The backend detects the context automatically at construction time with
 * {@link detectIOAdapterFactory}, but callers can override it through
 * {@link IOPFSBackendConfig.context} (useful in tests).
 *
 * @see {@link IIOAdapterFactory}
 * @see {@link https://developer.mozilla.org/en-US/docs/Web/API/FileSystemSyncAccessHandle | MDN: FileSystemSyncAccessHandle}
 */
export type TOPFSExecutionContext = (typeof OPFS_EXECUTION_CONTEXTS)[number];

// ─────────────────────────────────────────────────────────────────────────────
// Manifest
// ─────────────────────────────────────────────────────────────────────────────
/**
 * Per-entry metadata record stored in the in-memory manifest index.
 *
 * @remarks
 * The manifest excludes `payload`. Payload bytes live exclusively in individual
 * data files on OPFS. This separation means that `count()`, prefix-filtered
 * `query()`, TTL sweeps, and quota estimates all run against the in-memory
 * `Map<TCanonicalKey, IManifestEntry>` with zero file I/O. Data files are only
 * opened when a caller explicitly needs the payload (that is, `read()` or a
 * full `query()`).
 *
 * @example
 * ```ts
 * const entry: IManifestEntry = {
 *   schema_version: 2,
 *   written_at:     Date.now(),
 *   expires_at:     Date.now() + 60_000,
 *   weight:         5,
 *   backend:        'opfs',
 *   filePath:       'myapp/chrome/130/auth/user-session',
 *   byteLength:     412,
 * }
 * ```
 */
export interface IManifestEntry {
  /**
   * @summary Schema version stamped at write time. Used to detect stale entries needing migration.
   */
  schema_version: number;
  /**
   * @summary Unix timestamp (ms) when this entry was written. Used for LRU/FIFO eviction.
   */
  written_at: number;
  /**
   * @summary Unix timestamp (ms) after which this entry is considered expired. `null` = no expiry.
   */
  expires_at: number | null;
  /**
   * @summary User-defined eviction weight. Higher = more important = evicted
   * last. Primary sort key during eviction. Tie-broken by
   * {@link TEvictionPolicy}.
   */
  weight: number;
  /**
   * @summary Which backend wrote this entry. Always `'opfs'` for entries written by this backend.
   */
  backend: TBackendKind;
  /**
   * @summary Relative path within the OPFS root directory where the payload file lives.
   * @description
   * Derived from the canonical key with {@link keyToFilePath}:
   * `"myapp:chrome:130:auth:user-session"` -> `"myapp/chrome/130/auth/user-session"`
   */
  filePath: string;
  /**
   * @summary Byte length of the stored payload. Used for quota estimation without opening the file.
   */
  byteLength: number;
  /**
   * @summary The HMAC tag of the payload, when the collection is encrypted.
   */
  integrity?: string;
}

/**
 * The full in-memory manifest.
 *
 * @remarks
 * Loaded once from `_manifest.json` during {@link OPFSBackend.initialize} and
 * kept in memory for the lifetime of the backend instance. Rewritten to disk
 * after every successful mutation (direct or transactional).
 *
 * On-disk format is {@link TManifestWire} (a plain JSON array, since
 * `JSON.stringify(Map)` produces `{}`).
 */
export type TManifest = Map<TCanonicalKey, IManifestEntry>;

/**
 * Wire format of the manifest file (`_manifest.json`).
 *
 * @remarks
 * `Map` cannot be directly JSON-serialized, so the manifest is written as an
 * array of `[key, entry]` tuples and reconstructed with `new Map(wire)` on
 * read.
 *
 * @example On-disk content
 * ```json
 * [
 *   ["myapp:chrome:130:auth:session", { "schema_version": 1, ... }],
 *   ["myapp:chrome:130:prefs:theme",  { "schema_version": 3, ... }]
 * ]
 * ```
 */
export type TManifestWire = Array<[TCanonicalKey, IManifestEntry]>;

// ─────────────────────────────────────────────────────────────────────────────
// Write-ahead log (WAL)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The set of mutation kinds that can appear in the WAL.
 *
 * @remarks
 * **Reads are intentionally absent.** The WAL records mutations only: things
 * that change stored state and therefore need to be recoverable. A `read`
 * inside a transaction does not change state, so there is nothing to log or
 * replay.
 *
 * Read-your-own-writes semantics (reading an uncommitted write within the
 * same transaction) is a pipeline-layer concern, not a WAL concern.
 */
export type TWALOpKind = TTransactionOpKind;

/**
 * A WAL op that records the intent to write a new entry (or overwrite an
 * existing one).
 *
 * @remarks
 * `payloadB64` is the payload bytes encoded as base64 so the entire WAL can
 * be serialized to JSON without binary escaping issues. Decoded back to
 * `Uint8Array` during `OPFSBackend._applyWALOps`.
 */
export interface IWALWriteOp extends ITransactionOp {
  /**
   * @summary The kind of operation: `write`.
   */
  kind: 'write';
  /**
   * @summary The key to write.
   */
  key: TCanonicalKey;
  /**
   * @summary Relative path within the OPFS root. Stored here so replay does not need to re-derive it.
   */
  filePath: string;
  /**
   * @summary Base64-encoded payload bytes (post-encrypt, pre-decode).
   */
  payloadB64: string;
  /**
   * @summary Manifest metadata to persist alongside the payload.
   */
  meta: IManifestEntry;
}

/**
 * A WAL op that records the intent to delete a single entry.
 *
 * @remarks
 * `filePath` is stored so that the replay can find and remove the data file
 * without the manifest in memory. During the recovery after a crash, the
 * manifest is not loaded yet.
 */
export interface IWALDeleteOp extends ITransactionOp {
  /**
   * @summary The kind of operation: `delete`.
   */
  kind: 'delete';
  /**
   * @summary The key to delete.
   */
  key: TCanonicalKey;
  /**
   * @summary The path of the data file, relative to the OPFS root. Replay uses it when the manifest is not loaded.
   */
  filePath: string;
}

/**
 * A WAL op that records the intent to clear all entries matching an optional
 * key prefix, or the entire store if `prefix` is omitted.
 */
export interface IWALClearOp extends ITransactionOp {
  /**
   * @summary The kind of operation: `clear`.
   */
  kind: 'clear';
  /**
   * @summary If present, only entries whose canonical key starts with this string are cleared.
   */
  prefix?: string;
}

/**
 * @summary Discriminated union of all WAL operation types
 *
 * @description
 * The WAL (write-ahead log) is a durability primitive, not a query primitive. It
 * records **mutations only**: the three things that can change stored state:
 * writing a value, deleting a key, and clearing a prefix. The sequence is:
 *
 * 1. Before touching any file, serialize the full list of intended mutations to
 * `_wal.json`
 * 2. Apply each mutation to OPFS files and the in-memory manifest
 * 3. Rewrite `_manifest.json` to reflect the new state
 * 4. Truncate `_wal.json` to signal completion
 *
 * If the process dies at step 2 or 3, the WAL is still on disk. `initialize()`
 * finds it, replays the ops (which are idempotent), rewrites the manifest, then
 * clears the WAL. This is crash recovery. The store always ends up consistent
 * regardless of when power is lost.
 *
 * ---
 *
 * ### No GET in WAL: correct by design
 *
 * Reads have no place in a WAL. The WAL's only job is to make mutations durable and
 * recoverable. A read inside a transaction does not change any state, so there is
 * nothing to log, replay, or roll back. A read in a transaction *does* need
 * **read-your-own-writes**. When you write key `A` in a transaction and read it
 * before the commit, you must get the new value. That is a transaction-scope
 * concern, not a WAL concern, and it is not yet implemented. The current `read()`
 * path ignores `transactionId` entirely and always reads from committed state. This
 * is a known gap that belongs in the pipeline layer (which will maintain a
 * per-transaction read buffer).
 *
 * ---
 *
 * ### What OPFS receives and stores
 *
 * `OPFSBackend` is typed `IStorageBackend<string>`. The `string` is the **already-encrypted,
 * already-serialized payload**. The pipeline will have already run:
 * `zod.parse -> user serializer -> encrypt -> wrap in envelope`. By the time
 * `write(key, envelope)` reaches the backend, `envelope.payload` is an opaque encrypted
 * string. The backend encodes it to UTF-8 bytes (`encodeString(envelope.payload)`) and writes
 * the bytes to the data file. A read decodes them to a string again. The backend never knows
 * what the string contains. Encryption and schema are entirely the pipeline's concern.
 */
export type TWALOp = IWALWriteOp | IWALDeleteOp | IWALClearOp;

/**
 * The complete contents of the `_wal.json` file.
 *
 * @remarks
 * Written atomically (as a single JSON string) before any mutation is applied to OPFS
 * data files. Presence of a non-empty WAL file on {@link OPFSBackend.initialize}
 * indicates a crash occurred mid-commit. The ops are replayed to restore consistency.
 *
 * **Crash recovery guarantee:**
 * ```
 * State at crash          | Recovery action
 * ------------------------|--------------------------------------------------------
 * Before WAL written      | Nothing applied -> no recovery needed
 * WAL written, no ops     | Replay WAL -> reach intended final state
 * Ops partial, no manifest│ Replay WAL (ops are idempotent) -> consistent
 * TManifest written        | Replay WAL -> manifest already up-to-date -> consistent
 * WAL cleared             | Nothing to recover
 * ```
 */
export interface IWALFile {
  /**
   * @summary ID of the transaction that generated these ops. Used for diagnostics/logging.
   */
  transactionId: string;
  /**
   * @summary The operations to replay, in order.
   */
  ops: TWALOp[];
}

// ─────────────────────────────────────────────────────────────────────────────
// File I/O adapter
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Minimal read/write contract for a single OPFS file.
 *
 * @remarks
 * Implementations differ by execution context:
 * - `SyncFileIOAdapter`: uses `FileSystemSyncAccessHandle` (Worker only).
 *   Synchronous kernel-level reads and writes, with the lowest latency.
 * - `AsyncFileIOAdapter`: uses `FileSystemWritableFileStream` (any context).
 *   Fully async, with slightly higher overhead per operation.
 *
 * Both implementations expose the same async interface to the backend so
 * {@link OPFSBackend} is context-agnostic.
 *
 * @example
 * ```ts
 * const factory = detectIOAdapterFactory()
 * const handle  = await dir.getFileHandle('my-file', { create: true })
 * const io      = await factory.open(handle)
 *
 * await io.writeAll(encodeString('hello'))
 * const bytes = await io.readAll()   // Uint8Array
 * await io.close()
 * ```
 *
 * @see {@link https://developer.mozilla.org/en-US/docs/Web/API/FileSystemSyncAccessHandle | MDN: FileSystemSyncAccessHandle}
 * @see {@link https://developer.mozilla.org/en-US/docs/Web/API/FileSystemWritableFileStream | MDN: FileSystemWritableFileStream}
 */
export interface IFileIOAdapter {
  /**
   * @summary Reads all the bytes of the file.
   * @example
   * Reading
   * ```ts
   * const bytes = await io.readAll();
   * ```
   * @returns {Promise<Uint8Array>} The contents of the file.
   */
  readAll(): Promise<Uint8Array>;
  /**
   * @summary Replaces the contents of the file with `data`.
   * @description After the call, the length of the file is `data.byteLength`.
   * @example
   * Writing
   * ```ts
   * await io.writeAll(new TextEncoder().encode('hello'));
   * ```
   * @param {Uint8Array} data The new contents.
   * @returns {Promise<void>} Resolves when the bytes are written.
   */
  writeAll(data: Uint8Array): Promise<void>;
  /**
   * @summary Truncate the file to zero bytes. Used to clear the WAL and manifest.
   */
  truncate(): Promise<void>;
  /**
   * @summary Flush OS write buffers and release any lock held on the file.
   * @remarks
   * For the sync adapter this closes the `FileSystemSyncAccessHandle`, which
   * releases the exclusive lock. **Always call `close()` after each operation
   * sequence**. Failing to do so will prevent other tabs or contexts from
   * opening a sync handle on the same file.
   *
   * For the async adapter this is a no-op (no persistent handle is held).
   */
  close(): Promise<void>;
}

/**
 * Factory that creates {@link IFileIOAdapter} instances for a given
 * `FileSystemFileHandle`.
 *
 * @remarks
 * The factory is selected once at backend construction time based on the
 * detected (or configured) execution context. All later IO operations go
 * through adapters created by this factory, so all of them have consistent IO semantics
 * across the lifetime of the backend.
 */
export interface IIOAdapterFactory {
  /**
   * @summary The execution context this factory targets.
   */
  readonly context: TOPFSExecutionContext;
  /**
   * @summary Opens an adapter on a file.
   * @example
   * Opening
   * ```ts
   * const io = await factory.open(await dir.getFileHandle('data', { create: true }));
   * ```
   * @param {FileSystemFileHandle} handle The file.
   * @returns {Promise<IFileIOAdapter>} The adapter. Close it after use.
   */
  open(handle: FileSystemFileHandle): Promise<IFileIOAdapter>;
}

// ─────────────────────────────────────────────────────────────────────────────
// Backend configuration
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Construction-time configuration for {@link OPFSBackend}.
 *
 * All fields are optional. Defaults are documented per field.
 *
 * @example
 * ```ts
 * // SharedWorker - use sync IO, isolate under 'app-cache' directory
 * const backend = new OPFSBackend({
 *   rootDirName:   'app-cache',
 *   context:       'worker',
 *   lockTimeoutMs: 3_000,
 * })
 *
 * // Main thread - auto-detect, default directory
 * const backend = new OPFSBackend()
 * ```
 */
export interface IOPFSBackendConfig {
  /**
   * @summary Name of the root directory created inside the OPFS origin root.
   * @description
   * Different `rootDirName` values isolate independent stores within the same
   * origin. Useful when running multiple logical storage domains from a single
   * app without key-space collisions.
   * @defaultValue `'storage'`
   */
  rootDirName?: string;

  /**
   * @summary Override the automatic execution context detection.
   * @remarks
   * Primarily useful in unit tests where the detection heuristic
   * (`typeof window === 'undefined'`) may not reflect the intended test
   * environment. In production, leave this unset and let
   * {@link detectIOAdapterFactory} decide.
   *
   * @defaultValue auto-found with {@link detectIOAdapterFactory}
   */
  context?: TOPFSExecutionContext;

  /**
   * @summary Maximum time in milliseconds to wait for a `FileSystemSyncAccessHandle` lock before aborting the operation.
   * @remarks
   * Relevant only in Worker context. A sync handle holds an exclusive lock on
   * the file. If another handle for the same file is already open (for example
   * a bug left a handle unclosed), later open attempts will queue. This timeout
   * prevents indefinite blocking.
   *
   * @defaultValue `5000`
   */
  lockTimeoutMs?: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// OPFS transaction interface
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The OPFS-specific transaction handle.
 *
 * @remarks
 * Extends {@link ITransaction} with the op-buffering methods that
 * {@link OPFSBackend} calls internally when a `transactionId` is present on
 * a write/delete/clear call.
 *
 * A caller that gets a transaction from {@link OPFSBackend.beginTransaction}
 * receive this typed as the narrower {@link ITransaction}. The buffer methods
 * are an internal contract between the backend and its transaction objects, not
 * part of the public API.
 *
 * Transaction strength is permanently fixed at `'compensating'`:
 * - Ops are buffered in memory until `commit()`.
 * - `commit()` writes the WAL then applies ops, which is recoverable on crash.
 * - `rollback()` discards the buffer, with zero filesystem changes.
 *
 * @see {@link OPFSTransaction} for the concrete implementation.
 */
export interface IOPFSTransaction extends ITransaction {
  /**
   * @summary Always `'compensating'`. OPFS cannot provide serializable
   * transactions.
   */
  readonly strength: Extract<TTransactionStrength, 'compensating'>;
  /**
   * @summary The accumulated op buffer. Exposed for inspection. Do not mutate
   * externally.
   */
  readonly operations: readonly TWALOp[];
  /**
   * @summary Buffer a write op. Called by {@link OPFSBackend.write} when a `transactionId` is present in `IWriteOptions`.
   * @param {TCanonicalKey} key The key.
   * @param {string} filePath The path of the data file.
   * @param {string} payloadB64 The payload bytes, in base64.
   * @param {IManifestEntry} meta The manifest metadata of the entry.
   * @returns {void}
   */
  bufferWrite(key: TCanonicalKey, filePath: string, payloadB64: string, meta: IManifestEntry): void;
  /**
   * @summary Buffer a delete op. Called by {@link OPFSBackend.delete} when a `transactionId` is present.
   * @param {TCanonicalKey} key The key.
   * @param {string} filePath The path of the data file.
   * @returns {void}
   */
  bufferDelete(key: TCanonicalKey, filePath: string): void;
  /**
   * @summary Buffer a clear op. Called by {@link OPFSBackend.clear} when a `transactionId` is present.
   * @param {string} [prefix] The prefix. Without it, the commit clears every entry.
   * @returns {void}
   */
  bufferClear(prefix?: string): void;
}
