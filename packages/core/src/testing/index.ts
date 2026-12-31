/**
 * @fileoverview
 * @module @webkrnl/core/testing
 * @summary `@webkrnl/core/testing`: boot real units in tests, without browser APIs.
 * @description
 * The entry point for tests. {@linkcode createTestPlatform} wraps a real
 * `Kernel` with the direct router, and records every envelope. It has fixed ids
 * (`id-1`, `id-2`, ...), a clock that the test controls, a list of the errors,
 * and optional persistence in memory. `createMemoryRouteSource` is re-exported
 * for Page-scope tests.
 *
 * ```text
 *   createTestPlatform(subsystems)
 *   +-- kernel     a real Kernel
 *   +-- routed     every envelope, in order
 *   +-- errors     every reported error, with its unit id
 *   +-- clock      now() / advance(ms), starting at 1000
 *   +-- settle()   waits for reconciliation and view notifications
 *   ```
 *
 * @example
 * Testing a subsystem's boot and its packets
 * ```ts
 * import { createTestPlatform } from '@webkrnl/core/testing';
 *
 * const platform = createTestPlatform([storage, auth]);
 * await platform.start();
 * expect(platform.status('auth')).toBe('READY');
 * expect(platform.routed.map((e) => e.eventId)).toEqual(['storage:get']);
 * expect(platform.errors).toEqual([]);
 * await platform.stop();
 * ```
 *
 * @example
 * Testing persistence and time to live
 * ```ts
 * import { createMemoryPersistence, createTestPlatform } from '@webkrnl/core/testing';
 *
 * const persistence = createMemoryPersistence({ prefs: { version: 1, data: { theme: 'dark' } } });
 * const platform = createTestPlatform([prefs], { persistence });
 * await platform.start();
 * platform.clock.advance(60_000); // packets with a shorter ttl now expire
 * ```
 *
 * @see [Package README](../../README.md#testing)
 * @author MathAid
 */

export { createMemoryRouteSource } from '../scope';
export type { IMemoryRouteSource } from '../scope/scope.types';
export { TEST_HANDSHAKE_TIMEOUT_MS } from './testing.const';
export { TestUnitNotRunningError } from './testing.error';
export {
  createMemoryPersistence,
  createTestAuth,
  createTestClock,
  createTestPlatform,
  createTestSubsystem,
  withTestPlatform,
} from './testing';
export type {
  IMemoryPersistence,
  ITestAuth,
  ITestAuthOptions,
  ITestClock,
  ITestPlatform,
  ITestSubsystemDraft,
  TTestSubsystem,
} from './testing.types';
