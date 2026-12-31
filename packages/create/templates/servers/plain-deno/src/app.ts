/**
 * The server of {{name}}. The WebKrnl handler has the socket on /socket and the
 * HTTP fallback on /global. The API of the app has the other paths.
 */
import { createServerCore, type IServerCore } from '@webkrnl/server-core';
import { createDenoHandler } from '@webkrnl/server-deno';

import { handleApi } from './api.ts';
import { demoUserOf } from './auth.ts';

export function createApp(): {
  readonly core: IServerCore;
  readonly handler: (request: Request) => Promise<Response>;
} {
  const core = createServerCore({ authenticate: ({ token }) => demoUserOf(token) });
  const handler = createDenoHandler(core, {
    fallback: async (request) => (await handleApi(request)) ?? new Response(null, { status: 404 }),
  });
  return { core, handler };
}
