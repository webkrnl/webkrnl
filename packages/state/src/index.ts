/**
 * @fileoverview
 * @summary `@webkrnl/state`: the State subsystem of WebKrnl, with Device, Settings, Storage and Sync as its features.
 * @description
 * One subsystem, `state`, with four features. Each feature is
 * a module of this package, and the root exports all of them:
 *
 * ```text
 *   createState  the subsystem, with the options of each feature
 *   device/      createDevice: the environment, the tab identity, the platform status
 *   settings/    createSettings: the preferences of the user and of the device
 *   storage/     createStorage: collections, the coordinator, the backends
 *   sync/        createSync: the outbox, the push and the pull
 *   @webkrnl/state/storage-worker   the worker entry of the coordinator of Storage
 *   ```
 *
 * @example
 * State in a kernel
 * ```ts
 * import { Kernel } from '@webkrnl/core';
 * import { createState } from '@webkrnl/state';
 *
 * const kernel = new Kernel([createState({ sync: false })]);
 * await kernel.start();
 * ```
 *
 * @author MathAid
 */

export * from './device';
export * from './settings';
export * from './storage';
export * from './sync';
export { STATE_ID } from './state.const';
export type { IStateOptions } from './state.types';
export { createState } from './state';
