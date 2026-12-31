/**
 * The server of {{name}}. The WebKrnl handler has the socket on /socket and the
 * HTTP fallback on /global. The API of the app has the other paths.
 */
import type { Server } from 'node:http';

import { createServerCore, type IServerCore } from '@webkrnl/server-core';
import { createNodeServer } from '@webkrnl/server-node';

import { api } from './api.ts';
import { demoUserOf } from './auth.ts';

export function createApp(): { readonly core: IServerCore; readonly server: Server } {
  const core = createServerCore({ authenticate: ({ token }) => demoUserOf(token) });
  return { core, server: createNodeServer(core, { fallback: api }) };
}
