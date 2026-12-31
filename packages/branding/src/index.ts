/**
 * @fileoverview
 * @summary `@webkrnl/branding`: the Branding subsystem of WebKrnl, with the Design System and Translation as its features.
 * @description
 * One subsystem, `branding`, with two features. Each feature is
 * a module of this package, and the root exports both:
 *
 * ```text
 *   createBranding  the subsystem, with the options of each feature
 *   design-system/  createDesignSystem: the design tokens, the theme, the appearance
 *   translation/    createTranslation: the catalogs, the locale, t and the formats
 *   @webkrnl/branding/translation-worker   the worker entry that compiles the messages
 *   ```
 *
 * @example
 * Branding in a kernel
 * ```ts
 * import { Kernel } from '@webkrnl/core';
 * import { createBranding } from '@webkrnl/branding';
 *
 * const kernel = new Kernel([createBranding()]);
 * await kernel.start();
 * ```
 *
 * @author MathAid
 */

export * from './design-system';
export * from './translation';
export { BRANDING_ID } from './branding.const';
export type { IBrandingOptions } from './branding.types';
export { createBranding } from './branding';
