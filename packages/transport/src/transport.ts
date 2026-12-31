/**
 * @fileoverview
 * @summary The Transport subsystem, with the hub, the Notification Center, the Queue, Realtime and Network as its features.
 * @description
 * Each feature is addressable: it has its
 * own scope, and the kernel addresses it by its full id:
 *
 * ```text
 *   transport                  the subsystem (centralized, because the Queue and the Notification Center are)
 *     transport/queue          admission, priority, retry, dead letters: the router of the kernel (centralized)
 *     transport/notification   the fan-out of broadcasts, subscriptions, access control (centralized)
 *     transport/window         the hub: Window scope across the subdomains of a site (with its options only)
 *     transport/realtime       sockets, topics, presence and the Global transport (with its options only)
 *     transport/network        requests with retry, deduplication, caching and interceptors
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
  type IUnitDefinition,
} from '@webkrnl/core';

import { createWindowTransport } from './hub/transport/transport';
import { createNetwork } from './network/network';
import { createNotificationCenter } from './notification/notification';
import { createQueue } from './queue/queue';
import { createRealtime } from './realtime/realtime';
import { TRANSPORT_ID } from './transport.const';
import type { ITransport, ITransportOptions } from './transport.types';

/**
 * @summary Creates the Transport subsystem, and the router of its Queue.
 *
 * @description
 * The Queue and the Notification Center are centralized, so Transport is
 * centralized: it starts first, and it cannot be disabled or unloaded.
 * Network is on by default, and `false` leaves it out. The hub and Realtime
 * need options (an origin, a URL), so they are in Transport only with them.
 * Give `router` to the kernel: the Queue routes every packet, with the
 * fan-out of the Notification Center. `@webkrnl/platform` does both.
 *
 * @example
 * Example 1: In a kernel
 * ```ts
 * const transport = createTransport({ network: { baseUrl: 'https://api.example/' } });
 * const kernel = new Kernel([transport.subsystem], { router: transport.router });
 * await kernel.start();
 * ```
 *
 * @example
 * Example 2: With Realtime
 * ```ts
 * createTransport({ realtime: { url: 'wss://rt.example/socket', auth: 'message' } });
 * ```
 *
 * @param {ITransportOptions} [options] The options of each feature, and more features.
 * @returns {ITransport} The subsystem and the router.
 * @throws {FeatureConflictError} When one of `options.features` has the id of a built-in feature.
 *
 * @public
 */
export function createTransport(options: ITransportOptions = {}): ITransport {
  const notification = createNotificationCenter(options.notification);
  const queue = createQueue({ ...options.queue, fanOut: notification.fanOut });
  const features = [queue.subsystem, notification.subsystem] as unknown as IUnitDefinition[];
  if (options.hub) features.push(createWindowTransport(options.hub) as unknown as IUnitDefinition);
  if (options.realtime)
    features.push(createRealtime(options.realtime) as unknown as IUnitDefinition);
  if (options.network !== false)
    features.push(createNetwork(options.network) as unknown as IUnitDefinition);
  const transport = defineSubsystem({
    id: TRANSPORT_ID,
    scope: SCOPE.TAB,
    kind: SUBSYSTEM_KIND.CENTRALIZED,
    state: { initial: {} },
    features,
    control: () => NO_CONTROL,
  });
  const subsystem = withFeatures(transport, options.features);
  return { subsystem: subsystem as unknown as ITransport['subsystem'], router: queue.router };
}
