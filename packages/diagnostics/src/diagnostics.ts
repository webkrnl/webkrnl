/**
 * @fileoverview
 * @summary The Diagnostics subsystem, with the Logger and Analytics as its features.
 * @description
 * Each feature is addressable: it has its
 * own scope, and the kernel addresses it by its full id:
 *
 * ```text
 *   diagnostics              the subsystem (featurized)
 *     diagnostics/logger     logs and traces, buffered from the first moment of boot
 *     diagnostics/analytics  consent-gated, sampled analytics (with its options only)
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

import { createAnalytics } from './analytics/analytics';
import { DIAGNOSTICS_ID } from './diagnostics.const';
import type { IDiagnosticsOptions } from './diagnostics.types';
import { createLogger } from './logger/logger';

/**
 * @summary The Diagnostics subsystem, with its features as a tuple of their definitions.
 * @internal
 */
type TDiagnosticsSubsystem = TDefinedSubsystem<
  Record<never, never>,
  IControlInterface,
  typeof DIAGNOSTICS_ID,
  Record<never, never>,
  readonly [ReturnType<typeof createLogger>, ReturnType<typeof createAnalytics>]
>;

/**
 * @summary Creates the Diagnostics subsystem, with the features Logger and Analytics.
 *
 * @description
 * The Logger is on by default, and `false` leaves it out. Analytics needs an
 * endpoint or a `send` function, so it is in Diagnostics only with its
 * options. No feature is centralized: each one can be disabled, and
 * Diagnostics can be unloaded. `@webkrnl/platform` builds Diagnostics with
 * the options of the platform.
 *
 * @example
 * Example 1: In a kernel
 * ```ts
 * const kernel = new Kernel([createDiagnostics({ logger: { sessionId: 's1' } })]);
 * await kernel.start();
 * kernel.controls['diagnostics/logger']?.commands.log('INFO', 'Started');
 * ```
 *
 * @example
 * Example 2: With Analytics
 * ```ts
 * createDiagnostics({ analytics: { send: async (batch) => upload(batch) } });
 * ```
 *
 * @param {IDiagnosticsOptions} [options] The options of each feature, and more features.
 * @returns {TDiagnosticsSubsystem} The definition of the subsystem.
 * @throws {FeatureConflictError} When one of `options.features` has the id of a built-in feature.
 *
 * @public
 */
export function createDiagnostics(options: IDiagnosticsOptions = {}): TDiagnosticsSubsystem {
  const features: IUnitDefinition[] = [];
  if (options.logger !== false)
    features.push(createLogger(options.logger) as unknown as IUnitDefinition);
  if (options.analytics)
    features.push(createAnalytics(options.analytics) as unknown as IUnitDefinition);
  const subsystem = defineSubsystem({
    id: DIAGNOSTICS_ID,
    scope: SCOPE.TAB,
    kind: SUBSYSTEM_KIND.FEATURIZED,
    state: { initial: {} },
    features,
    control: () => NO_CONTROL,
  });
  return withFeatures(subsystem, options.features) as unknown as TDiagnosticsSubsystem;
}
