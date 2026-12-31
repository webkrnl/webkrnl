/**
 * @fileoverview
 * @summary The types of the Branding subsystem.
 * @author MathAid
 */

import type { IUnitDefinition } from '@webkrnl/core';

import type { IDesignSystemOptions } from './design-system/design-system.types';
import type { ITranslationOptions } from './translation/translation.types';

/**
 * @summary Options of {@linkcode createBranding}: the options of each feature.
 * @description Both features are on by default, and `false` leaves one out.
 * @example
 * Example 1: The defaults
 * ```ts
 * const options: IBrandingOptions = {};
 * ```
 * @example
 * Example 2: Translation only, with the catalogs of the app
 * ```ts
 * const options: IBrandingOptions = { designSystem: false, translation: { url: '/i18n/{locale}/{namespace}.json' } };
 * ```
 * @public
 */
export interface IBrandingOptions {
  /**
   * @summary The options of the Design System, or `false` to leave it out.
   */
  readonly designSystem?: IDesignSystemOptions | false;
  /**
   * @summary The options of Translation, or `false` to leave it out.
   */
  readonly translation?: ITranslationOptions | false;
  /**
   * @summary More features of Branding, from the application.
   * @description A feature with a `scope` and a `kind` is addressable. Its id must not be the id of a built-in feature.
   */
  readonly features?: readonly IUnitDefinition[];
}
