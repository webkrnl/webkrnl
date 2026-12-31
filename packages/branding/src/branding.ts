/**
 * @fileoverview
 * @summary The Branding subsystem, with the Design System and Translation as its features.
 * @description
 * Each feature is addressable: it has its
 * own scope, and the kernel addresses it by its full id:
 *
 * ```text
 *   branding                     the subsystem (featurized)
 *     branding/design-system     the design tokens and the theme (Page scope)
 *     branding/translation       the catalogs, the locale and t (a worker compiles the messages)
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

import { BRANDING_ID } from './branding.const';
import type { IBrandingOptions } from './branding.types';
import { createDesignSystem } from './design-system/design-system';
import { createTranslation } from './translation/translation';

/**
 * @summary The Branding subsystem, with its features as a tuple of their definitions.
 * @internal
 */
type TBrandingSubsystem = TDefinedSubsystem<
  Record<never, never>,
  IControlInterface,
  typeof BRANDING_ID,
  Record<never, never>,
  readonly [ReturnType<typeof createDesignSystem>, ReturnType<typeof createTranslation>]
>;

/**
 * @summary Creates the Branding subsystem, with the features Design System and Translation.
 *
 * @description
 * Both features are on by default, and `false` leaves one out. No feature is
 * centralized: each one can be disabled, and Branding can be unloaded. The
 * Design System has Page scope of its own, so it renews on a change of the
 * path, and Translation keeps running. `@webkrnl/platform` builds Branding
 * with the options of the platform.
 *
 * @example
 * Example 1: In a kernel
 * ```ts
 * const kernel = new Kernel([createBranding({ translation: { supportedLocales: ['en', 'fr'] } })]);
 * await kernel.start();
 * kernel.controls['branding/translation']; // ITranslationControl | undefined
 * ```
 *
 * @example
 * Example 2: Translation only
 * ```ts
 * createBranding({ designSystem: false });
 * ```
 *
 * @param {IBrandingOptions} [options] The options of each feature, and more features.
 * @returns {TBrandingSubsystem} The definition of the subsystem.
 * @throws {FeatureConflictError} When one of `options.features` has the id of a built-in feature.
 *
 * @public
 */
export function createBranding(options: IBrandingOptions = {}): TBrandingSubsystem {
  const features: IUnitDefinition[] = [];
  if (options.designSystem !== false)
    features.push(createDesignSystem(options.designSystem) as unknown as IUnitDefinition);
  if (options.translation !== false)
    features.push(createTranslation(options.translation) as unknown as IUnitDefinition);
  const subsystem = defineSubsystem({
    id: BRANDING_ID,
    scope: SCOPE.TAB,
    kind: SUBSYSTEM_KIND.FEATURIZED,
    state: { initial: {} },
    features,
    control: () => NO_CONTROL,
  });
  return withFeatures(subsystem, options.features) as unknown as TBrandingSubsystem;
}
