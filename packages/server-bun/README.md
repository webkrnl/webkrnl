# <picture><source media="(prefers-color-scheme: dark)" srcset="../../brand/krnl-mark-dark.svg"><img src="../../brand/krnl-mark-light.svg" alt="" height="28"></picture> @webkrnl/server-bun

> **Release (`1.0.0`).** Published to [npm](https://www.npmjs.com/package/@webkrnl/server-bun), [JSR](https://jsr.io/@webkrnl/server-bun) and [GitHub Packages](https://github.com/orgs/webkrnl/packages/npm/package/server-bun).

The **Bun binding** of [`@webkrnl/server-core`](../server-core/README.md). Bun serves web `Request` and `Response` objects, so the binding is small. It gives the sockets of Bun to the core, and the HTTP requests to `core.handleHttp`.

## Installation

```json
{
  "dependencies": {
    "@webkrnl/core": "1.0.0",
    "@webkrnl/server-core": "1.0.0",
    "@webkrnl/server-bun": "1.0.0"
  }
}
```

| Peer dependency        | Why                         |
| ---------------------- | --------------------------- |
| `@webkrnl/server-core` | The handler of the protocol |

## Usage

```ts
import { createServerCore } from '@webkrnl/server-core';
import { createBunHandlers } from '@webkrnl/server-bun';

const core = createServerCore({
  authenticate: async ({ token }) => (token ? await userOf(token) : null),
});
Bun.serve({
  port: 8080,
  ...createBunHandlers(core, { fallback: (request) => app.fetch(request) }),
});
```

`createBunHandlers(core, options)` returns `{ fetch, websocket }`:

- A request on `core.socketPath` becomes a socket of the core.
- A request on `core.httpPath` goes to `core.handleHttp` (the HTTP fallback).
- Another request goes to `fallback`, or gets `404`.
- A failed upgrade gets `400`.
- `websocket.maxPayloadLength` is `core.maxFrameBytes`. A binary frame is dropped.
- `ws.data` keeps the upgrade request and the connection of the core (`IBunSocketData`).

The package declares the few types of Bun that it uses, so it builds without the types of Bun.

## Tests

The conformance test runs in the CI job "Bun smoke tests" (`bun run tests/bun/server.bun.ts`): the runner against `Bun.serve`.
