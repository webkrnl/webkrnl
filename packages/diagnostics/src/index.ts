/**
 * @fileoverview
 * @summary `@webkrnl/diagnostics`: the Diagnostics subsystem of WebKrnl, with the Logger and Analytics as its features.
 * @description
 * One subsystem, `diagnostics`, with two features. Each feature
 * is a module of this package, and the root exports both:
 *
 * ```text
 *   createDiagnostics  the subsystem, with the options of each feature
 *   logger/            createLogger: logs, traces, sinks and export
 *   analytics/         createAnalytics: consent-gated, sampled analytics
 *   ```
 *
 * @example
 * Diagnostics in a kernel
 * ```ts
 * import { Kernel } from '@webkrnl/core';
 * import { createDiagnostics } from '@webkrnl/diagnostics';
 *
 * const kernel = new Kernel([createDiagnostics()]);
 * await kernel.start();
 * ```
 *
 * @author MathAid
 */

export * from './analytics';
export * from './logger';
export { DIAGNOSTICS_ID } from './diagnostics.const';
export type { IDiagnosticsOptions } from './diagnostics.types';
export { createDiagnostics } from './diagnostics';
