/**
 * @fileoverview
 * @summary The addresses, the responses and the index entries of the Cache API backend.
 * @author MathAid
 */

import type { TCanonicalKey, IStorageEnvelope } from '../../storage.types';

import {
  CACHE_KEY_NAMESPACE,
  HDR_SCHEMA_VERSION,
  HDR_WRITTEN_AT,
  HDR_EXPIRES_AT,
  HDR_WEIGHT,
  HDR_BACKEND,
} from './cache.const';
import { assertCacheIndexEntry } from './cache.schema';
import type { ICacheIndexEntry } from './cache.types';

/**
 * @summary Convert a canonical storage key to a synthetic URL suitable for
 * use as a `Cache.match` / `Cache.put` key.
 *
 * @description
 * The Cache API requires `Request` objects (or URL strings) as keys. Canonical
 * storage keys like `'myapp:chrome:130:auth:user-session'` are not valid URLs
 * and cannot be used directly. This function wraps each canonical key inside a
 * synthetic URL by appending it as the path segment of the
 * `CACHE_KEY_NAMESPACE` origin:
 *
 * ```
 * 'myapp:chrome:130:auth:user-session'
 *                ↓
 * 'https://storage.internal/myapp:chrome:130:auth:user-session'
 * ```
 *
 * The canonical key is URL-encoded, because colons and some other characters of
 * a valid path (RFC 3986) can confuse a parser. The `urlToCanonicalKey`
 * function reverses this encoding.
 *
 * @param key - A valid canonical key string.
 * @returns   A synthetic URL string that the Cache API will accept.
 *
 * @see {@link urlToCanonicalKey} for the inverse operation.
 * @see {@link CACHE_KEY_NAMESPACE} for the namespace constant.
 */
export function canonicalKeyToURL(key: TCanonicalKey): string {
  return `${CACHE_KEY_NAMESPACE}/${encodeURIComponent(key)}`;
}

/**
 * @summary Extract the canonical key from a synthetic cache URL produced by
 * `canonicalKeyToURL`.
 *
 * @description
 * Strips the `CACHE_KEY_NAMESPACE` prefix and one leading slash from the URL,
 * then URL-decodes the remainder to recover the original canonical key string.
 *
 * Returns `null` when the URL does not start with the namespace. So a caller
 * can ignore the URL of a network response in the same cache bucket.
 *
 * @param url - A URL string from a `Cache.keys()` `Request.url` field.
 * @returns   The canonical key, or `null` if the URL is not from this backend.
 *
 * @see {@link canonicalKeyToURL} for the forward direction.
 */
export function urlToCanonicalKey(url: string): TCanonicalKey | null {
  const prefix = `${CACHE_KEY_NAMESPACE}/`;
  if (!url.startsWith(prefix)) return null;
  return decodeURIComponent(url.slice(prefix.length)) as TCanonicalKey;
}

/**
 * @summary Builds the response that holds an envelope in the Cache API.
 * @description The body is the envelope as JSON. The headers have its metadata, so an index needs no body.
 * @param {IStorageEnvelope<string>} envelope The envelope.
 * @returns {Response} The response.
 */
export function buildResponse(envelope: IStorageEnvelope<string>): Response {
  const body = JSON.stringify(envelope);
  const headers = new Headers();
  headers.set('Content-Type', 'application/json');
  headers.set('Content-Length', String(body.length));
  headers.set(HDR_SCHEMA_VERSION, String(envelope.schema_version));
  headers.set(HDR_WRITTEN_AT, String(envelope.written_at));
  headers.set(HDR_EXPIRES_AT, envelope.expires_at !== null ? String(envelope.expires_at) : '-1');
  headers.set(HDR_WEIGHT, String(envelope.weight));
  headers.set(HDR_BACKEND, envelope.backend);
  return new Response(body, { headers });
}

/**
 * @summary Reads the envelope from a response of {@linkcode buildResponse}.
 * @param {Response} response The response. Its body can be read one time only.
 * @returns {Promise<IStorageEnvelope<string>>} The envelope.
 */
export async function extractEnvelope(response: Response): Promise<IStorageEnvelope<string>> {
  const text = await response.text();
  return JSON.parse(text) as IStorageEnvelope<string>;
}

/**
 * @summary Reads the end of the lifetime from the headers, without the body.
 * @param {Headers} headers The headers of a response of {@linkcode buildResponse}.
 * @returns {number | null} The time in Unix milliseconds, or `null` for an entry that does not expire.
 */
export function getExpiresAtFromHeaders(headers: Headers): number | null {
  const val = headers.get(HDR_EXPIRES_AT);
  if (val === '-1' || val === null) return null;
  const num = Number(val);
  return isNaN(num) ? null : num;
}

/**
 * @summary Reads the size of the body from the headers.
 * @param {Headers} headers The headers of a response of {@linkcode buildResponse}.
 * @returns {number} The bytes, or 0 when the header is missing.
 */
export function getContentLength(headers: Headers): number {
  const val = headers.get('Content-Length');
  return val ? Number(val) : 0;
}

/**
 * @summary Creates an {@linkcode ICacheIndexEntry} and checks it.
 * @description The Cache API backend keeps an index entry for each cached response. The keys that are not given get their defaults (`schema_version` 1, `expires_at` null, `weight` 1, `backend` 'cache'). The result is a new object.
 * @example
 * Example 1: A value with its defaults
 * ```ts
 * createCacheIndexEntry({ written_at: 1 });
 * ```
 * @example
 * Example 2: A wrong value
 * ```ts
 * createCacheIndexEntry({ written_at: -1, schema_version: 1, expires_at: null, weight: 1, backend: 'cache' } as never); // throws ValidationError
 * ```
 * @param {Omit<ICacheIndexEntry, 'schema_version' | 'expires_at' | 'weight' | 'backend'> & Partial<Pick<ICacheIndexEntry, 'schema_version' | 'expires_at' | 'weight' | 'backend'>>} fields The keys of the value.
 * @returns {ICacheIndexEntry} The new value.
 * @throws {ValidationError} When a key has a wrong type or value.
 * @public
 */
export function createCacheIndexEntry(
  fields: Omit<ICacheIndexEntry, 'schema_version' | 'expires_at' | 'weight' | 'backend'> &
    Partial<Pick<ICacheIndexEntry, 'schema_version' | 'expires_at' | 'weight' | 'backend'>>,
): ICacheIndexEntry {
  const value = { schema_version: 1, expires_at: null, weight: 1, backend: 'cache', ...fields };
  assertCacheIndexEntry(value);
  return value as ICacheIndexEntry;
}
