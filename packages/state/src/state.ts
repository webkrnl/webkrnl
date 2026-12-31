/**
 * @fileoverview
 * @summary The State subsystem, with Device, Settings, Storage and Sync as its features.
 * @description
 * Each feature is addressable: it has its
 * own scope and kind, and the kernel addresses it by its full id:
 *
 * ```text
 *   state                 the subsystem (centralized, because Device is)
 *     state/device        the environment, the tab identity, the platform status (centralized)
 *     state/settings      the preferences of the user and of the device (Window scope)
 *     state/storage       collections over IndexedDB, OPFS, Cache, Web Storage and memory
 *     state/sync          the outbox of the changes, sent when the device is online
 *   ```
 *
 * @author MathAid
 */

import {
  NO_CONTROL,
  SCOPE,
  SUBSYSTEM_KIND,
  defineSubsystem,
  withFeatures,
  type IControlInterface,
  type IUnitDefinition,
  type TDefinedSubsystem,
} from '@webkrnl/core';

import { createDevice } from './device/device';
import { createSettings } from './settings/settings';
import { STATE_ID } from './state.const';
import type { IStateOptions } from './state.types';
import { createStorage } from './storage/storage';
import { createSync } from './sync/sync';

/**
 * @summary The State subsystem, with its features as a tuple of their definitions.
 * @internal
 */
type TStateSubsystem = TDefinedSubsystem<
  Record<never, never>,
  IControlInterface,
  typeof STATE_ID,
  Record<never, never>,
  readonly [
    ReturnType<typeof createDevice>,
    ReturnType<typeof createSettings>,
    ReturnType<typeof createStorage>,
    ReturnType<typeof createSync>,
  ]
>;

/**
 * @summary Creates the State subsystem, with the features Device, Settings, Storage and Sync.
 *
 * @description
 * Device is centralized, so State is centralized: it starts with the
 * centralized subsystems, and it cannot be disabled or unloaded. `false`
 * leaves out one of the other features, and `kernel.unit('state/sync').disable()`
 * switches one off at run time. `@webkrnl/platform` builds State with the
 * options of the platform.
 *
 * @example
 * Example 1: In a kernel
 * ```ts
 * const kernel = new Kernel([createState({ sync: false })]);
 * await kernel.start();
 * kernel.controls['state/device']; // IDeviceControl | undefined
 * ```
 *
 * @example
 * Example 2: Device and Storage only, in a Node test
 * ```ts
 * createState({ settings: false, sync: false, storage: { hosts: ['virtual'], keys: null } });
 * ```
 *
 * @param {IStateOptions} [options] The options of each feature, and more features.
 * @returns {TStateSubsystem} The definition of the subsystem.
 * @throws {FeatureConflictError} When one of `options.features` has the id of a built-in feature.
 *
 * @public
 */
export function createState(options: IStateOptions = {}): TStateSubsystem {
  const features: IUnitDefinition[] = [createDevice(options.device) as unknown as IUnitDefinition];
  if (options.settings !== false)
    features.push(createSettings(options.settings) as unknown as IUnitDefinition);
  if (options.storage !== false)
    features.push(createStorage(options.storage) as unknown as IUnitDefinition);
  if (options.sync !== false) features.push(createSync(options.sync) as unknown as IUnitDefinition);
  const subsystem = defineSubsystem({
    id: STATE_ID,
    scope: SCOPE.TAB,
    kind: SUBSYSTEM_KIND.CENTRALIZED,
    state: { initial: {} },
    features,
    control: () => NO_CONTROL,
  });
  return withFeatures(subsystem, options.features) as unknown as TStateSubsystem;
}
