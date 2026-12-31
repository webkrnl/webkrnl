/**
 * @fileoverview
 * @summary The types of the conformance suite of `@webkrnl/state`.
 * @author MathAid
 */
import type { IPacketEnvelope, IStatePersistence, ISubsystemDefinition } from '@webkrnl/core';
import type { IConformanceRunOptions } from '@webkrnl/core/conformance';
import type { ITestAuth, ITestPlatform } from '@webkrnl/core/testing';

import type { IDeviceControl, IDeviceOptions, IStaticEnvironment } from '../device/device.types';
import type { ISettingsControl, ISettingsOptions } from '../settings/settings.types';
import type { IStorageControl, IStorageOptions } from '../storage/storage.types';
import type { ISyncControl, ISyncOptions } from '../sync/sync.types';

/**
 * @summary The options of {@linkcode runStateConformance}.
 *
 * @description
 * `storage` selects the host and the backends that the rules of Storage and Sync use. Without it the suite
 * runs Storage on the main thread with the default chain of backends. A rule that needs values to survive a
 * restart reports `skip` when the backend is not persistent.
 *
 * @example
 * Example 1: The rules on the Cache backend
 * ```ts
 * await runStateConformance({ storage: { backends: ['cache'] } });
 * ```
 *
 * @example
 * Example 2: Two rules only
 * ```ts
 * await runStateConformance({ only: ['STA-01', 'STA-02'] });
 * ```
 *
 * @public
 */
export interface IStateConformanceOptions extends IConformanceRunOptions {
  /**
   * @summary The host and the backends of Storage in the rules.
   */
  readonly storage?: Pick<IStorageOptions, 'hosts' | 'backends'>;
}

/**
 * @summary What a rule starts: the features of State with their options, and the units next to them.
 * @internal
 */
export interface IStateSetup {
  /** The options of Device. The default has a static environment and no tab identity or tab count. */
  readonly device?: IDeviceOptions;
  /** The options of Settings. Settings is off without them. */
  readonly settings?: ISettingsOptions;
  /** The options of Storage. Storage is off without them. */
  readonly storage?: IStorageOptions;
  /** The options of Sync. Sync is off without them. */
  readonly sync?: ISyncOptions;
  /** More features of the Security subsystem, for example Crypto. */
  readonly security?: readonly ISubsystemDefinition[];
  /** More subsystems. */
  readonly units?: readonly ISubsystemDefinition[];
  /** Where the kernel keeps the persisted state. */
  readonly persistence?: IStatePersistence;
}

/**
 * @summary A running platform with State, for the body of a rule.
 * @internal
 */
export interface IRunningState {
  /** The test platform. */
  readonly platform: ITestPlatform;
  /** The test Auth unit. */
  readonly auth: ITestAuth;
  /** The connection and the visibility that the default Device reads. */
  readonly environment: IStaticEnvironment;
  /** The control of Device. */
  readonly device: IDeviceControl;
  /** The control of Settings. It throws when the setup has no Settings. */
  readonly settings: ISettingsControl;
  /** The control of Storage. It throws when the setup has no Storage. */
  readonly storage: IStorageControl;
  /** The control of Sync. It throws when the setup has no Sync. */
  readonly sync: ISyncControl;
  /** The packets with this event id, in order. */
  sent(eventId: string): readonly IPacketEnvelope[];
  /** The errors that the unit with this full id reported. */
  errorsOf(unitId: string): readonly unknown[];
}
