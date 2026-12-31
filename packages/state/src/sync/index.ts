/**
 * @fileoverview
 * @module @webkrnl/state
 * @summary The public API of `@webkrnl/state`.
 * @description
 * Re-exports the Sync feature ({@linkcode createSync}), its outbox and its
 * types.
 *
 * ```text
 *   @webkrnl/state
 *   +-- createSync     the subsystem: id 'sync', featurized, Tab scope, needs Network
 *   +-- Outbox         the changes that wait for the server (Storage: 'sync.outbox.<name>')
 *   +-- mergeOps       how two waiting changes of one entity merge
 *   +-- isPermanent    which push errors stop retries
 *   ```
 *
 * @example
 * Registering Sync
 * ```ts
 * import { createSecurity } from '@webkrnl/security';
 * import { createState } from '@webkrnl/state';
 * import { createTransport } from '@webkrnl/transport';
 *
 * const transport = createTransport(); // Sync needs Network
 * const kernel = new Kernel(
 *   [
 *     createState(), // Sync, with Device and Storage
 *     transport.subsystem,
 *     createSecurity(), // Settings needs Consent
 *   ],
 *   { router: transport.router },
 * );
 * ```
 *
 * @example
 * Declaring an entity from another subsystem
 * ```ts
 * import type { ISyncControl } from '@webkrnl/state';
 *
 * const todos = ctx.dependency<ISyncControl>('state/sync')?.commands.entity<Todo>({ name: 'todos', push });
 * ```
 *
 * @author MathAid
 */

export { Outbox, byOrder, mergeOps } from './outbox';
export { SYNC_COMPLETED, SYNC_FAILED, SYNC_ID } from './sync.const';
export {
  isPermanent,
  isChangeOp,
  isChangeState,
  isConflictStrategy,
  isSyncStatus,
  isRemoteChangeOp,
  isConflictChoice,
  isChange,
  assertChange,
  isRemoteChange,
  assertRemoteChange,
} from './sync.schema';
export { createSync } from './sync';
export type {
  IChange,
  TChangeOp,
  TChangeState,
  TConflictStrategy,
  IEntityDefinition,
  IEntityHandle,
  IOutboxEditor,
  IOutboxStore,
  TPushResult,
  IRemoteChange,
  ISyncControl,
  ISyncData,
  ISyncFailed,
  ISyncNetwork,
  ISyncOptions,
  ISyncReport,
  TSyncStatus,
  ISyncTools,
  TRemoteChangeOp,
  TConflictChoice,
} from './sync.types';
export { SyncNetworkUnavailableError } from './sync.error';
export { createChange, createRemoteChange } from './sync.utils';
