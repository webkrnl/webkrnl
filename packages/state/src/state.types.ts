/**
 * @fileoverview
 * @summary The types of the State subsystem.
 * @author MathAid
 */

import type { IUnitDefinition } from '@webkrnl/core';

import type { IDeviceOptions } from './device/device.types';
import type { ISettingsOptions } from './settings/settings.types';
import type { IStorageOptions } from './storage/storage.types';
import type { ISyncOptions } from './sync/sync.types';

/**
 * @summary Options of {@linkcode createState}: the options of each feature.
 * @description Device is centralized, so it is always in State. `false`
 * leaves out one of the other features.
 * @example
 * Example 1: The defaults
 * ```ts
 * const options: IStateOptions = {};
 * ```
 * @example
 * Example 2: Device and Storage only, in a test
 * ```ts
 * const options: IStateOptions = { settings: false, sync: false, storage: { hosts: ['virtual'], keys: null } };
 * ```
 * @public
 */
export interface IStateOptions {
  /**
   * @summary The options of Device: the environment, the tab identity, the features.
   */
  readonly device?: IDeviceOptions;
  /**
   * @summary The options of Settings, or `false` to leave it out.
   */
  readonly settings?: ISettingsOptions | false;
  /**
   * @summary The options of Storage, or `false` to leave it out.
   */
  readonly storage?: IStorageOptions | false;
  /**
   * @summary The options of Sync, or `false` to leave it out.
   */
  readonly sync?: ISyncOptions | false;
  /**
   * @summary More features of State, from the application.
   * @description A feature with a `scope` and a `kind` is addressable. Its id must not be the id of a built-in feature.
   */
  readonly features?: readonly IUnitDefinition[];
}
