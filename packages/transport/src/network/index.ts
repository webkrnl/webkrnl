/**
 * @fileoverview
 * @module @webkrnl/transport
 * @summary The public API of `@webkrnl/transport`.
 * @description
 * Re-exports the Network feature ({@linkcode createNetwork}), its errors,
 * its cache and circuit breakers, and its types.
 *
 * ```text
 *   @webkrnl/transport
 *   +-- createNetwork      the subsystem: id 'network', featurized, Tab scope, main thread
 *   +-- errors             NetworkError, HttpError, OfflineError, NetworkTimeoutError, RequestAbortedError, CircuitOpenError
 *   +-- ResponseCache      memory LRU, kept in Storage when Storage runs
 *   +-- Breakers           one circuit breaker for each origin
 *   ```
 *
 * @example
 * Registering the Network
 * ```ts
 * import { createSecurity } from '@webkrnl/security';
 * import { createState } from '@webkrnl/state';
 * import { createTransport } from '@webkrnl/transport';
 *
 * const transport = createTransport({ network: { baseUrl: 'https://api.shop.example' } });
 * const kernel = new Kernel(
 *   [
 *     createState(), // Device gives the online status
 *     transport.subsystem,
 *     createSecurity(), // Settings needs Consent
 *   ],
 *   { router: transport.router },
 * );
 * ```
 *
 * @example
 * Using it from another subsystem
 * ```ts
 * import type { INetworkControl } from '@webkrnl/transport';
 *
 * const orders = await ctx.dependency<INetworkControl>('transport/network')?.commands.get('/orders');
 * ```
 *
 * @author MathAid
 */

export { Breakers } from './breaker';
export { ResponseCache, cacheCollectionName } from './cache';
export { NETWORK_ID } from './network.const';
export {
  CircuitOpenError,
  HttpError,
  NetworkError,
  NetworkTimeoutError,
  OfflineError,
  RequestAbortedError,
} from './network.error';
export { createNetwork } from './network';
export { RETRYABLE_STATUSES } from './network.const';
export type {
  IBreakerState,
  ICacheCollection,
  TCacheCollectionFactory,
  ICacheEntry,
  TCachePersistence,
  TCacheStrategy,
  THttpMethod,
  IInterceptor,
  INetworkControl,
  INetworkData,
  INetworkOptions,
  INetworkResponse,
  IPreparedRequest,
  IRequestConfig,
  TResponseType,
} from './network.types';
export {
  isHttpMethod,
  isCacheStrategy,
  isResponseType,
  isRetryableStatus,
  isCacheEntry,
  assertCacheEntry,
} from './network.schema';
export { createCacheEntry } from './network.utils';
