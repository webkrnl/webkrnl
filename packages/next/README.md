# <picture><source media="(prefers-color-scheme: dark)" srcset="../../brand/krnl-mark-dark.svg"><img src="../../brand/krnl-mark-light.svg" alt="" height="28"></picture> @webkrnl/next

> **Release (`1.0.0`).** Published to [npm](https://www.npmjs.com/package/@webkrnl/next), [JSR](https://jsr.io/@webkrnl/next) and [GitHub Packages](https://github.com/orgs/webkrnl/packages/npm/package/next).

The **Next wrapper** of [`@webkrnl/server-core`](../server-core/README.md). It adds only what Next needs to the binding of its runtime.

## Installation

```json
{
  "dependencies": {
    "@webkrnl/core": "1.0.0",
    "@webkrnl/server-core": "1.0.0",
    "@webkrnl/next": "1.0.0"
  }
}
```

| Dependency             | Why                                |
| ---------------------- | ---------------------------------- |
| `@webkrnl/server-core` | The handler of the protocol (peer) |

## Usage

```ts
import { createServerCore } from '@webkrnl/server-core';
import { createNextHandlers } from '@webkrnl/next';

const core = createServerCore({
  authenticate: async ({ token }) => (token ? await userOf(token) : null),
});
// app/global/[...webkrnl]/route.ts
export const dynamic = 'force-dynamic'; // a poll must not be cached
export const { GET, POST } = createNextHandlers(core);
```

- `GET` and `POST` call `core.handleHttp`, and answer `404` for another path.
- **The socket.** A route handler of Next cannot accept a WebSocket. Run Next in a custom server with `@webkrnl/server-node` (`createNodeServer(core, { fallback: nextRequestHandler })`), or use the HTTP fallback alone.
- **Development.** Next loads the module again on each change. Keep one core on `globalThis`: `(globalThis as { webkrnl?: IServerCore }).webkrnl ??= createServerCore(options)`.
- **Serverless.** Each instance has its own core. Give the core a bus (Redis or similar), and keep the polls of a client on one instance.
- The package does not depend on Next.

## Tests

The tests serve the HTTP endpoints of the conformance runner with `GET` and `POST`, with the sockets on the same core in the process. A run inside a real Next app is not in CI.
