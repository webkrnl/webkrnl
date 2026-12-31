/**
 * @fileoverview
 * @summary The conformance rules of Network: `TRN-25` to `TRN-34`.
 * @description The text, the source and the procedure of each rule are in `docs/CONFORMANCE.md`.
 * @author MathAid
 */
import { sleep, type TImportance } from '@webkrnl/core';
import {
  assertRule,
  assertSame,
  assertThrows,
  waitUntil,
  type IConformanceRule,
} from '@webkrnl/core/conformance';
import { createTestAuth } from '@webkrnl/core/testing';

import {
  CircuitOpenError,
  HttpError,
  NetworkError,
  NetworkTimeoutError,
  OfflineError,
  RequestAbortedError,
} from '../../network/network.error';
import type { INetworkControl, INetworkOptions } from '../../network/network.types';
import { CONFORMANCE_ORIGIN } from '../conformance.const';
import type { IRunningTransport, ITransportSetup } from '../conformance.types';
import { gate, handled, testState, withTransport } from '../conformance.utils';

/** One request that arrived at the server. */
interface ICall {
  readonly method: string;
  readonly path: string;
  readonly headers: Headers;
  readonly body: string | null;
  readonly signal: AbortSignal;
}

/** A stand-in for a server: `answer` gets each request and its number, from 1. */
function server(answer: (call: ICall, count: number) => Response | Promise<Response>) {
  const calls: ICall[] = [];
  const fetch = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const { pathname, search } = new URL(String(input));
    const call: ICall = {
      method: init.method ?? 'GET',
      path: pathname + search,
      headers: new Headers(init.headers),
      body: typeof init.body === 'string' ? init.body : null,
      signal: init.signal!,
    };
    const count = calls.push(call);
    await sleep(0); // the timers of the rule run, also when a fault sends requests for ever
    call.signal.throwIfAborted();
    return answer(call, count);
  };
  return { calls, fetch: fetch as typeof globalThis.fetch };
}

/** An answer that never comes, but ends with the reason of an abort, as `fetch` does. */
const never = ({ signal }: ICall) =>
  new Promise<never>((_, reject) =>
    signal.addEventListener('abort', () => reject(signal.reason as Error), { once: true }),
  );

/** An answer with headers, whose body never ends. */
const endless = ({ signal }: ICall) =>
  new Response(
    new ReadableStream({
      start: (stream) =>
        signal.addEventListener('abort', () => stream.error(signal.reason), { once: true }),
    }),
  );

/** Boots Network with a server, without waits between two tries. */
const withNetwork = <T>(
  options: INetworkOptions,
  body: (commands: INetworkControl['commands'], transport: IRunningTransport) => T | Promise<T>,
  setup: ITransportSetup = {},
) => {
  const network = { baseUrl: CONFORMANCE_ORIGIN, retry: { retries: 0 }, ...options };
  return withTransport({ ...setup, network }, (transport) =>
    body(transport.network.commands, transport),
  );
};

/**
 * @summary Returns the rules of Network, in the order of `docs/CONFORMANCE.md`.
 * @returns {readonly IConformanceRule[]} The rules.
 * @internal
 */
export function networkRules(): readonly IConformanceRule[] {
  return [
    {
      id: 'TRN-25',
      level: 'must',
      title:
        'A request sends its query and its body, and brings back the data by content type. An error status throws HttpError, except with allowErrorStatus.',
      run: () => {
        const { calls, fetch } = server(({ path, body }) => {
          if (path === '/none') return Response.json({ why: 'gone' }, { status: 404 });
          return path === '/text' ? new Response('plain') : Response.json({ got: body });
        });
        return withNetwork({ fetch }, async (commands) => {
          const response = await commands.post('/orders', { id: 1 }, { query: { page: 2 } });
          assertSame(response.data, { got: '{"id":1}' }, 'The data');
          const { method, path, headers } = calls[0]!;
          assertSame(
            [method, path, headers.get('content-type')],
            ['POST', '/orders?page=2', 'application/json'],
            'The request',
          );
          assertSame((await commands.get('/text')).data, 'plain', 'The text');
          await assertThrows(() => commands.get('/none'), HttpError, 'The status 404');
          const { status, data } = await commands.get('/none', { allowErrorStatus: true });
          assertSame([status, data], [404, { why: 'gone' }], 'The accepted error status');
        });
      },
    },
    {
      id: 'TRN-26',
      level: 'must',
      title:
        'Network tries again only when it is safe: a GET, or a request with an idempotencyKey. It waits as long as Retry-After says.',
      run: () => {
        const { calls, fetch } = server((_, count) =>
          count % 2 === 1
            ? new Response(null, { status: 503, headers: { 'retry-after': '0' } })
            : Response.json('ok'),
        );
        // Without Retry-After the wait is longer than the time limit of the rule.
        const retry = { retries: 1, baseMs: 60_000_000 };
        return withNetwork({ fetch, retry }, async (commands) => {
          assertSame((await commands.get('/a')).attempts, 2, 'The attempts of a GET');
          const post = await commands.post('/b', {}, { idempotencyKey: 'order-1' });
          assertSame(post.attempts, 2, 'The attempts of a POST with an idempotencyKey');
          assertSame(
            calls.slice(2).map(({ headers }) => headers.get('idempotency-key')),
            ['order-1', 'order-1'],
            'The header Idempotency-Key',
          );
          await assertThrows(() => commands.post('/c', {}), HttpError, 'A POST without a key');
          assertSame(calls.length, 5, 'The number of requests');
        });
      },
    },
    {
      id: 'TRN-27',
      level: 'must',
      title:
        'The time limit ends a request with NetworkTimeoutError, and an abort with RequestAbortedError, also while the body arrives.',
      run: () => {
        const { calls, fetch } = server((call) =>
          call.path === '/body' ? endless(call) : never(call),
        );
        return withNetwork({ fetch }, async (commands) => {
          for (const path of ['/answer', '/body']) {
            await assertThrows(
              () => commands.get(path, { timeoutMs: 10 }),
              NetworkTimeoutError,
              `The time limit for ${path}`,
            );
            const before = calls.length;
            const aborted = handled(
              assertThrows(() => commands.get(path), RequestAbortedError, `The abort for ${path}`),
            );
            await waitUntil(() => calls.length > before, 'The request');
            assertSame(commands.abortAll(), 1, 'The number of aborted requests');
            await aborted;
          }
        });
      },
    },
    {
      id: 'TRN-28',
      level: 'must',
      title:
        'Identical GET requests in flight share one fetch, and each caller gets data of its own. Requests with other headers or options do not share.',
      run: () => {
        const { calls, fetch } = server(({ headers }) =>
          Response.json({ language: headers.get('accept-language') }, { status: 404 }),
        );
        const accept = { allowErrorStatus: true } as const;
        return withNetwork({ fetch }, async (commands) => {
          const refused = handled(
            assertThrows(() => commands.get('/a'), HttpError, 'The strict caller'),
          );
          const [one, two, french] = await Promise.all([
            commands.get<{ language: unknown }>('/a', accept),
            commands.get('/a', accept),
            commands.get('/a', { ...accept, headers: { 'Accept-Language': 'fr' } }),
          ]);
          await refused;
          one.data.language = 'changed';
          assertSame(two.data, { language: null }, 'The data of the second caller');
          assertSame(french.data, { language: 'fr' }, 'The data of the call with a header');
          assertSame(calls.length, 3, 'The number of fetches');
        });
      },
    },
    {
      id: 'TRN-29',
      level: 'must',
      title:
        'At most maxConcurrent requests run at the same time. The others wait, and the more important ones go first.',
      run: () => {
        const { opened, open } = gate();
        const { calls, fetch } = server(async () => {
          await opened;
          return Response.json('ok');
        });
        return withNetwork({ fetch, maxConcurrent: 1 }, async (commands) => {
          const get = (importance: TImportance) =>
            handled(commands.get(`/${importance}`, { importance }));
          const all = [get('MEDIUM'), get('LOW'), get('HIGH'), get('CRITICAL')];
          await waitUntil(() => calls.length > 0, 'The first request');
          assertSame(calls.length, 1, 'The requests at the same time');
          open();
          await Promise.all(all);
          assertSame(
            calls.map(({ path }) => path),
            ['/MEDIUM', '/CRITICAL', '/HIGH', '/LOW'],
            'The order of the requests',
          );
        });
      },
    },
    {
      id: 'TRN-30',
      level: 'must',
      title:
        'cache-first uses a fresh entry without a request. network-first falls back to the entry. An old entry with an ETag costs only a 304. A caller cannot change the cache.',
      run: () => {
        let time = 1_000;
        let works = true;
        const { calls, fetch } = server(({ headers }) => {
          if (!works) return new Response(null, { status: 500 });
          if (headers.get('if-none-match') === '"v1"') return new Response(null, { status: 304 });
          return Response.json({ list: [1] }, { headers: { etag: '"v1"' } });
        });
        const options = { fetch, cacheTtlMs: 1_000, breaker: false } as const;
        return withNetwork(
          options,
          async (commands) => {
            const get = (cache: 'cache-first' | 'network-first') =>
              commands.get<{ list: number[] }>('/a', { cache });
            (await get('cache-first')).data.list.push(2);
            const fresh = await get('cache-first');
            assertSame([fresh.fromCache, calls.length], [true, 1], 'The fresh entry');
            fresh.data.list.push(3);
            time += 2_000;
            const old = await get('cache-first');
            assertSame([old.revalidated, calls.length], [true, 2], 'The old entry');
            works = false;
            const fallback = await get('network-first');
            assertSame([fallback.fromCache, calls.length], [true, 3], 'The fallback');
            assertSame(fallback.data, { list: [1] }, 'The data of the cache at the end');
          },
          { now: () => time },
        );
      },
    },
    {
      id: 'TRN-31',
      level: 'must',
      title:
        'Offline, a request fails at once with OfflineError and does not reach the server, except when the cache can answer.',
      run: () => {
        const { calls, fetch } = server(() => Response.json('ok'));
        const state = testState({});
        return withNetwork(
          { fetch },
          async (commands, { kernel }) => {
            await commands.get('/kept', { cache: 'network-first' });
            state.setOnline(false);
            await kernel.settled();
            await assertThrows(() => commands.get('/a'), OfflineError, 'A request without a cache');
            const kept = await commands.get('/kept', { cache: 'network-first' });
            assertSame([kept.data, kept.fromCache], ['ok', true], 'The answer of the cache');
            assertSame(calls.length, 1, 'The requests');
            await assertThrows(
              () => commands.get('/b', { cache: 'cache-only' }),
              OfflineError,
              'A cache-only request without an entry',
            );
          },
          { units: [state.unit] },
        );
      },
    },
    {
      id: 'TRN-32',
      level: 'must',
      title:
        'After threshold failures the breaker of an origin refuses the requests. After cooldownMs one trial goes out. A trial without an outcome does not block the origin.',
      run: () => {
        let time = 1_000;
        let mode: 'down' | 'hangs' | 'works' = 'down';
        const { calls, fetch } = server((call) => {
          if (mode === 'hangs') return never(call);
          if (mode === 'works') return Response.json('ok');
          throw new TypeError('No connection.');
        });
        const breaker = { threshold: 2, cooldownMs: 500 };
        return withNetwork(
          { fetch, breaker },
          async (commands) => {
            for (let i = 0; i < 2; i++)
              await assertThrows(() => commands.get('/a'), NetworkError, 'A failure');
            await assertThrows(() => commands.get('/a'), CircuitOpenError, 'The open breaker');
            assertSame(calls.length, 2, 'The requests that the server got');
            time += 1_000;
            mode = 'hangs';
            const trial = handled(
              assertThrows(() => commands.get('/a'), RequestAbortedError, 'The trial'),
            );
            await waitUntil(() => calls.length > 2, 'The trial request');
            await assertThrows(() => commands.get('/b'), CircuitOpenError, 'A second trial');
            commands.abortAll();
            await trial;
            mode = 'works';
            assertSame((await commands.get('/a')).data, 'ok', 'The next trial');
            assertSame((await commands.get('/b')).data, 'ok', 'A request after the trial');
          },
          { now: () => time },
        );
      },
    },
    {
      id: 'TRN-33',
      level: 'must',
      title:
        'An interceptor can change a request, and can ask for it one more time, but not for ever. After its end it does nothing.',
      run: () => {
        const { calls, fetch } = server(() => new Response(null, { status: 401 }));
        return withNetwork({ fetch }, async (commands) => {
          let tokens = 0;
          const stop = commands.intercept({
            request: (request) => ({
              ...request,
              headers: { ...request.headers, authorization: `Bearer ${++tokens}` },
            }),
            response: ({ status }) => (status === 401 ? 'retry' : undefined),
          });
          await assertThrows(() => commands.get('/a'), HttpError, 'The status 401');
          stop();
          await assertThrows(() => commands.get('/a'), HttpError, 'The status 401 without it');
          assertSame(
            calls.map(({ headers }) => headers.get('authorization')),
            ['Bearer 1', 'Bearer 2', null],
            'The requests',
          );
        });
      },
    },
    {
      id: 'TRN-34',
      level: 'must',
      title:
        'A sign-out aborts the requests of the user and wipes the cache, in memory and in Storage. An answer from before the sign-out is not stored after it.',
      run: () => {
        const auth = createTestAuth();
        const entries = new Map<string, unknown>();
        const { calls, fetch } = server((call) =>
          call.path === '/open' ? never(call) : Response.json('of Ada'),
        );
        const { opened, open } = gate();
        return withNetwork(
          { fetch },
          async (commands, { kernel }) => {
            auth.signIn('ada');
            await kernel.settled();
            const cache = { cache: 'cache-first' } as const;
            await commands.get('/kept', cache);
            assertRule(entries.size === 1, 'The cache did not keep the response in Storage.');
            const requests = ['/open', '/late'].map((path) =>
              handled(
                assertThrows(
                  () => commands.get(path, cache),
                  RequestAbortedError,
                  `The request ${path}`,
                ),
              ),
            );
            // The answer to /late is there, but an interceptor still works.
            let reached = false;
            commands.intercept({
              response: async () => {
                reached = true;
                await opened;
              },
            });
            await waitUntil(() => reached && calls.length > 2, 'The two requests');
            auth.signOut();
            await waitUntil(() => entries.size === 0, 'The end of the wipe in Storage');
            open();
            await Promise.all(requests);
            for (const path of ['/kept', '/late'])
              await assertThrows(
                () => commands.get(path, { cache: 'cache-only' }),
                OfflineError,
                `The entry of ${path} after the sign-out`,
              );
            assertSame(entries.size, 0, 'The number of entries in Storage');
          },
          { units: [auth.unit, testState({ entries }).unit] },
        );
      },
    },
  ];
}
