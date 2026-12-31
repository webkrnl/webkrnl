# <picture><source media="(prefers-color-scheme: dark)" srcset="../../brand/krnl-mark-dark.svg"><img src="../../brand/krnl-mark-light.svg" alt="" height="28"></picture> @webkrnl/server-deno

> **Release (`1.0.0`).** Published to [npm](https://www.npmjs.com/package/@webkrnl/server-deno), [JSR](https://jsr.io/@webkrnl/server-deno) and [GitHub Packages](https://github.com/orgs/webkrnl/packages/npm/package/server-deno).

The **Deno binding** of [`@webkrnl/server-core`](../server-core/README.md). Deno serves web `Request` and `Response` objects, so the binding is small. It gives the sockets of Deno to the core, and the HTTP requests to `core.handleHttp`.

## Installation

```json
{
  "dependencies": {
    "@webkrnl/core": "1.0.0",
    "@webkrnl/server-core": "1.0.0",
    "@webkrnl/server-deno": "1.0.0"
  }
}
```

| Peer dependency        | Why                         |
| ---------------------- | --------------------------- |
| `@webkrnl/server-core` | The handler of the protocol |

## Usage

```ts
import { createServerCore } from '@webkrnl/server-core';
import { createDenoHandler } from '@webkrnl/server-deno';

const core = createServerCore({
  authenticate: async ({ token }) => (token ? await userOf(token) : null),
});
Deno.serve({ port: 8080 }, createDenoHandler(core, { fallback: (request) => app.fetch(request) }));
```

`createDenoHandler(core, options)` returns `(request) => Promise<Response>`:

- A request on `core.socketPath` becomes a socket of the core.
- A request on `core.httpPath` goes to `core.handleHttp` (the HTTP fallback).
- Another request goes to `fallback`, or gets `404`.
- A request on `socketPath` without `upgrade: websocket` gets `426`.
- Deno closes the upgrade request, so the binding gives the core a copy of its URL and headers (`authenticate` can still read a cookie).
- Outside Deno, an upgrade throws `DenoRuntimeError`. The HTTP fallback works on any runtime with `Request` and `Response`.

The package declares the few types of Deno that it uses, so it builds without the types of Deno.

## Tests

The conformance test runs in the CI job "Deno smoke tests" (`tests/deno/server.deno.ts`): the runner against `Deno.serve`.
