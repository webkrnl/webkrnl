/**
 * @fileoverview
 * @summary The types of the Diagnostics subsystem.
 * @author MathAid
 */

import type { IUnitDefinition } from '@webkrnl/core';

import type { IAnalyticsOptions } from './analytics/analytics.types';
import type { ILoggerOptions } from './logger/logger.types';

/**
 * @summary Options of {@linkcode createDiagnostics}: the options of each feature.
 * @description The Logger is on by default, and `false` leaves it out.
 * Analytics needs an endpoint or a `send` function, so it is in Diagnostics
 * only with its options.
 * @example
 * Example 1: The Logger only
 * ```ts
 * const options: IDiagnosticsOptions = {};
 * ```
 * @example
 * Example 2: With Analytics
 * ```ts
 * const options: IDiagnosticsOptions = { analytics: { endpoint: '/collect' } };
 * ```
 * @public
 */
export interface IDiagnosticsOptions {
  /**
   * @summary The options of the Logger, or `false` to leave it out.
   */
  readonly logger?: ILoggerOptions | false;
  /**
   * @summary The options of Analytics. Without them, Diagnostics has no Analytics.
   */
  readonly analytics?: IAnalyticsOptions;
  /**
   * @summary More features of Diagnostics, from the application.
   * @description A feature with a `scope` and a `kind` is addressable. Its id must not be the id of a built-in feature.
   */
  readonly features?: readonly IUnitDefinition[];
}
