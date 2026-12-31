/**
 * The Worker of {{name}}. The WebKrnl handler runs in the Durable Object
 * `WebKrnlHub`, with the socket on /socket and the HTTP fallback on /global.
 * The API of the app answers the other paths. The notes of the API live in the
 * memory of one isolate only: keep them in KV, D1 or a Durable Object.
 */
import { createHubObject, createWorkersHandler } from '@webkrnl/server-workers';

import { handleApi } from './api.ts';
import { demoUserOf } from './auth.ts';

/** The Durable Object that runs the WebKrnl handler (the binding `WEBKRNL_HUB` of wrangler.toml). */
export const WebKrnlHub = createHubObject({ authenticate: ({ token }) => demoUserOf(token) });

export default createWorkersHandler({
  binding: 'WEBKRNL_HUB',
  fallback: async (request) => (await handleApi(request)) ?? new Response(null, { status: 404 }),
});
