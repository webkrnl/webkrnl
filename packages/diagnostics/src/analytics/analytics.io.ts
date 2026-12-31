/**
 * @fileoverview
 * @summary The I/O of the Analytics feature: the HTTP send, the beacon, the page events, and the online state of the browser. The timer comes from `@webkrnl/core`.
 * @description
 * Every effect outside the process is in this file. A
 * function that starts something returns the function that stops it.
 * @author MathAid
 */

import { AnalyticsSendError } from './analytics.error';
import type { IAnalyticsBatch, IProfileRecording } from './analytics.types';

/**
 * @summary Sends a beacon with `navigator.sendBeacon`, if the runtime has it.
 * @example
 * Example 1: When the page hides
 * ```ts
 * sendBeacon('/t/batch', JSON.stringify(batch)); // true when the browser accepted it
 * ```
 * @param {string} url The URL.
 * @param {string} body The JSON body.
 * @returns {boolean} `true` when the browser accepted the beacon. `false` without `sendBeacon`.
 * @public
 */
export function sendBeacon(url: string, body: string): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function'
    ? navigator.sendBeacon(url, new Blob([body], { type: 'application/json' }))
    : false;
}

/**
 * @summary Posts a batch as JSON with `fetch`. The batch id is the `Idempotency-Key`.
 * @example
 * Example 1: Without Network
 * ```ts
 * await postBatch('/t/batch', batch);
 * ```
 * @param {string} endpoint The URL.
 * @param {IAnalyticsBatch} batch The batch.
 * @param {AbortSignal} [signal] Ends the request, for example after a time limit.
 * @returns {Promise<void>} Resolves when the endpoint accepted the batch.
 * @throws {AnalyticsSendError} When the endpoint answers with an error status.
 * @public
 */
export async function postBatch(
  endpoint: string,
  batch: IAnalyticsBatch,
  signal?: AbortSignal,
): Promise<void> {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': batch.id },
    body: JSON.stringify(batch),
    ...(signal ? { signal } : {}),
  });
  if (!response.ok) throw new AnalyticsSendError(response.status);
}

/**
 * @summary Listens to the page: the network comes back, and the page hides.
 * @description `onHide` runs on `pagehide`, and on `visibilitychange` when the page is hidden.
 * Outside a browser it listens to nothing.
 * @example
 * Example 1: Sending when the network comes back
 * ```ts
 * const stop = watchPage({ onOnline: () => void drain(), onHide: hide });
 * ```
 * @param {object} handlers The handlers.
 * @returns {() => void} Stops listening.
 * @public
 */
export function watchPage(handlers: { onOnline(): void; onHide(): void }): () => void {
  if (typeof addEventListener !== 'function') return () => {};
  const onOnline = () => handlers.onOnline();
  const onPageHide = () => handlers.onHide();
  const onVisibility = () => {
    if (typeof document === 'undefined' || document.visibilityState === 'hidden') handlers.onHide();
  };
  addEventListener('online', onOnline);
  addEventListener('pagehide', onPageHide);
  addEventListener('visibilitychange', onVisibility);
  return () => {
    removeEventListener('online', onOnline);
    removeEventListener('pagehide', onPageHide);
    removeEventListener('visibilitychange', onVisibility);
  };
}

/**
 * @summary The online state of the browser. Outside a browser it is `true`.
 * @returns {boolean} `false` only if `navigator.onLine` is `false`.
 * @internal
 */
export function browserOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

/**
 * @summary Starts a profile with the `Profiler` of the browser.
 * @description Only Chrome and Edge have it. The page needs the header `Document-Policy: js-profiling`.
 * @param {{ sampleInterval: number; maxBufferSize: number }} options The time between two samples, and the most samples.
 * @returns {IProfileRecording | null} The profile that runs, or `null` in a browser without a profiler.
 * @throws {DOMException} `NotAllowedError` when the page has no such header.
 * @internal
 */
export function startBrowserProfile(options: {
  readonly sampleInterval: number;
  readonly maxBufferSize: number;
}): IProfileRecording | null {
  const { Profiler } = globalThis as {
    Profiler?: new (options: object) => IProfileRecording;
  };
  return typeof Profiler === 'function' ? new Profiler(options) : null;
}
