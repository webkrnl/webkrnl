/**
 * @fileoverview
 * @module @webkrnl/transport
 * @summary The public API of `@webkrnl/transport`.
 * @description
 * Re-exports the Notification Center ({@linkcode createNotificationCenter})
 * and its per-subscriber circuit breakers ({@linkcode CircuitBreakers}).
 *
 * ```text
 *   @webkrnl/transport
 *   +-- createNotificationCenter   { subsystem, fanOut }
 *   |   subsystem: id 'notification', centralized, Tab scope
 *   |   fanOut:    passed to the Queue, which hands it every broadcast
 *   +-- CircuitBreakers            stops calling a subscriber that keeps failing
 *   ```
 *
 * @example
 * Wiring the three centralized subsystems
 * ```ts
 * import { Kernel } from '@webkrnl/core';
 * import { createSecurity } from '@webkrnl/security';
 * import { createState } from '@webkrnl/state';
 * import { createTransport } from '@webkrnl/transport';
 *
 * const transport = createTransport(); // the Queue, with the fan-out of the Notification Center
 * const kernel = new Kernel(
 *   [
 *     createState(), // Device
 *     transport.subsystem,
 *     createSecurity(), // Settings needs Consent
 *     ...subsystems,
 *   ],
 *   { router: transport.router },
 * );
 * ```
 *
 * @example
 * Listening to a broadcast from application code
 * ```ts
 * import type { INotificationControl } from '@webkrnl/transport';
 *
 * const { commands } = kernel.unit<INotificationControl>('transport/notification').control!;
 * commands.subscribe('settings:changed', (payload) => applySettings(payload));
 * ```
 *
 * @see [Package README](../README.md)
 * @author MathAid
 */

export { CircuitBreakers } from './circuit-breaker';
export { createNotificationCenter } from './notification';
export { NOTIFICATION_ID } from './notification.const';
export { BroadcastRejectedError } from './notification.error';
export type {
  IBroadcastRecord,
  ICircuitState,
  IDeliveryRecord,
  IEventDefinition,
  TEventListener,
  IFanOutOptions,
  INotificationCenter,
  INotificationControl,
  INotificationData,
  INotificationOptions,
  ISubscriptionOptions,
  TDeliveryOutcome,
  TBroadcastOutcome,
} from './notification.types';
export { isDeliveryOutcome, isBroadcastOutcome } from './notification.schema';
