/**
 * The server of {{name}}. The WebKrnl handler has the socket on /socket and the
 * HTTP fallback on /global. The API of the app has the other paths.
 */
import { createBunHandlers } from '@webkrnl/server-bun';
import { createServerCore, type IServerCore } from '@webkrnl/server-core';

import { handleApi } from './api.ts';
import { demoUserOf } from './auth.ts';

export function createApp() {
  const core: IServerCore = createServerCore({ authenticate: ({ token }) => demoUserOf(token) });
  const handlers = createBunHandlers(core, {
    fallback: async (request) => (await handleApi(request)) ?? new Response(null, { status: 404 }),
  });
  return { core, handlers };
}
