/**
 * @fileoverview
 * @module @webkrnl/state
 * @summary The public API of `@webkrnl/state`.
 * @description
 * Re-exports the Settings feature ({@linkcode createSettings}), the
 * built-in settings, the merge rule between tabs, the optimistic update
 * primitive, and the types.
 *
 * ```text
 *   @webkrnl/state
 *   +-- createSettings        the subsystem: id 'settings', featurized, Window scope, requires Consent
 *   +-- BUILT_IN_SETTINGS     syncInterval, bandwidthMode, dataSaver, locale
 *   +-- optimisticUpdate      apply, commit, roll back on failure
 *   +-- SETTINGS_CHANGED, SETTINGS_SYNC, SETTINGS_STATE, mergeSettingRecords   sharing settings between tabs
 *   +-- types                 ISettingsControl, ISettingsData, ISettingDefinition, ISettingRecord, TSettingValue, ...
 *   ```
 *
 * @example
 * Registering it
 * ```ts
 * import { createSecurity } from '@webkrnl/security';
 * import { createState } from '@webkrnl/state';
 * import { createTransport } from '@webkrnl/transport';
 *
 * const transport = createTransport();
 * const kernel = new Kernel(
 *   [
 *     createState(),
 *     transport.subsystem,
 *     createSecurity(), // Settings needs Consent
 *   ],
 *   { router: transport.router, persistence },
 * );
 * ```
 *
 * @example
 * Reading a value
 * ```ts
 * import type { ISettingsControl } from '@webkrnl/state';
 *
 * kernel.unit<ISettingsControl>('state/settings').control!.commands.get('dataSaver');
 * ```
 *
 * @author MathAid
 */

export { optimisticUpdate } from './optimistic';
export { SETTINGS_CHANGED, SETTINGS_ID, SETTINGS_STATE, SETTINGS_SYNC } from './settings.const';
export { BUILT_IN_SETTINGS, createSettings, mergeSettingRecords } from './settings';
export type {
  TBandwidthMode,
  ISettingDefinition,
  ISettingRecord,
  TSettingValue,
  ISettingsControl,
  ISettingsData,
  ISettingsHandlers,
  ISettingsOptions,
  TSettingKind,
} from './settings.types';
export { SettingValueError } from './settings.error';
export {
  isBandwidthMode,
  isSettingKind,
  isSettingRecord,
  assertSettingRecord,
} from './settings.schema';
export { createSettingRecord } from './settings.utils';
