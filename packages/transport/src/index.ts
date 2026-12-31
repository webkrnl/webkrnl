/**
 * @fileoverview
 * @summary `@webkrnl/transport`: the Transport subsystem of WebKrnl, with the hub, the Notification Center, the Queue, Realtime and Network as its features.
 * @description
 * One subsystem, `transport`, with five features. Each feature
 * is a module of this package, and the root exports all of them:
 *
 * ```text
 *   createTransport  the subsystem and the router of the Queue
 *   queue/           createQueue: admission, priority, retry, dead letters
 *   notification/    createNotificationCenter: the fan-out, subscriptions, access control
 *   hub/             createWindowTransport and the hub page: Window scope across subdomains
 *   realtime/        createRealtime: sockets, topics, presence, the Global transport
 *   network/         createNetwork: requests, retry, the cache, interceptors
 *   @webkrnl/transport/realtime-worker   the worker entry of the socket of Realtime
 *   @webkrnl/transport/conformance       the conformance runner of the wire protocol
 *   ```
 *
 * @example
 * Transport in a kernel
 * ```ts
 * import { Kernel } from '@webkrnl/core';
 * import { createTransport } from '@webkrnl/transport';
 *
 * const transport = createTransport();
 * const kernel = new Kernel([transport.subsystem], { router: transport.router });
 * await kernel.start();
 * ```
 *
 * @author MathAid
 */

export * from './hub';
export * from './network';
export * from './notification';
export * from './queue';
export * from './realtime';
export { TRANSPORT_ID } from './transport.const';
export type { ITransport, ITransportOptions, TTransportFeatures } from './transport.types';
export { createTransport } from './transport';
