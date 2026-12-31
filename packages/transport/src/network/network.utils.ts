/**
 * @fileoverview
 * @summary The constructors of `@webkrnl/transport`.
 * @author MathAid
 */

import { assertCacheEntry } from './network.schema';
import type { ICacheEntry, IRequestConfig } from './network.types';

/**
 * @summary Creates an {@linkcode ICacheEntry} and checks it.
 * @description Network keeps cached responses in Storage and reads them back offline. The keys that are not given get their defaults (`headers` {}, `etag` null). The result is a new object.
 * @example
 * Example 1: A value with its defaults
 * ```ts
 * createCacheEntry({ status: 200, data: { ok: true }, storedAt: 1, expiresAt: 2 });
 * ```
 * @example
 * Example 2: A wrong value
 * ```ts
 * createCacheEntry({ status: '200', data: null, storedAt: 1, expiresAt: 2 } as never); // throws ValidationError
 * ```
 * @param {Omit<ICacheEntry, 'headers' | 'etag'> & Partial<Pick<ICacheEntry, 'headers' | 'etag'>>} fields The keys of the value.
 * @returns {ICacheEntry} The new value.
 * @throws {ValidationError} When a key has a wrong type or value.
 * @public
 */
export function createCacheEntry(
  fields: Omit<ICacheEntry, 'headers' | 'etag'> & Partial<Pick<ICacheEntry, 'headers' | 'etag'>>,
): ICacheEntry {
  const value = { headers: {}, etag: null, ...fields };
  assertCacheEntry(value);
  return value as ICacheEntry;
}

/** @summary The headers of a call in a stable order, with names in lower case. @internal */
function sortedHeaders(headers: IRequestConfig['headers'] = {}): (readonly [string, string])[] {
  return Object.entries(headers)
    .map(([name, value]) => [name.toLowerCase(), value] as const)
    .sort(([a], [b]) => (a < b ? -1 : 1));
}

/**
 * @summary A short hash of a text (cyrb53). It is not for security.
 * @description A header can hold a token, and cache keys are readable in Storage, so a key has only a hash.
 * @internal
 */
function shortHash(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/**
 * @summary What makes the answer to a call different from the answer to a plain `GET` of the same URL.
 * @description The headers, the response type and the credentials of the call. It is part of the cache key,
 * so a page in French never comes from the entry of the page in English.
 * @example
 * Example 1: A plain call
 * ```ts
 * requestVariant({ url: '/a' }); // ''
 * ```
 * @example
 * Example 2: A call with a header
 * ```ts
 * requestVariant({ url: '/a', headers: { 'Accept-Language': 'fr' } }); // a short hash
 * ```
 * @param {IRequestConfig} config The call.
 * @returns {string} A short hash, or an empty text for a plain call.
 * @internal
 */
export function requestVariant(config: IRequestConfig): string {
  const { headers, responseType = 'auto', credentials = 'same-origin' } = config;
  const sorted = sortedHeaders(headers);
  if (sorted.length === 0 && responseType === 'auto' && credentials === 'same-origin') return '';
  return shortHash(JSON.stringify([sorted, responseType, credentials]));
}

/**
 * @summary The key under which identical `GET` requests share one fetch.
 * @description Two calls are identical when every option that can change their result is the same. The
 * importance and `background` do not change it.
 * @example
 * Example 1: The same call with another importance
 * ```ts
 * sharedRequestKey('GET /a', { url: '/a', importance: 'HIGH' }) === sharedRequestKey('GET /a', { url: '/a' }); // true
 * ```
 * @example
 * Example 2: A call that accepts an error status
 * ```ts
 * sharedRequestKey('GET /a', { url: '/a', allowErrorStatus: true }) === sharedRequestKey('GET /a', { url: '/a' }); // false
 * ```
 * @param {string} key The cache key of the call.
 * @param {IRequestConfig} config The call.
 * @returns {string} The key.
 * @internal
 */
export function sharedRequestKey(key: string, config: IRequestConfig): string {
  const { allowErrorStatus = false, cache, cachePersist, cacheTtlMs, timeoutMs } = config;
  const { retry, retries, idempotencyKey } = config;
  return JSON.stringify([
    key,
    allowErrorStatus,
    [cache, cachePersist, cacheTtlMs],
    [timeoutMs, retry, retries, idempotencyKey],
  ]);
}
