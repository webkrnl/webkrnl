# <picture><source media="(prefers-color-scheme: dark)" srcset="../../brand/krnl-mark-dark.svg"><img src="../../brand/krnl-mark-light.svg" alt="" height="28"></picture> @webkrnl/nest

> **Release (`1.0.0`).** Published to [npm](https://www.npmjs.com/package/@webkrnl/nest), [JSR](https://jsr.io/@webkrnl/nest) and [GitHub Packages](https://github.com/orgs/webkrnl/packages/npm/package/nest).

The **Nest wrapper** of [`@webkrnl/server-core`](../server-core/README.md). It adds only what Nest needs to the binding of its runtime.

## Installation

```json
{
  "dependencies": {
    "@webkrnl/core": "1.0.0",
    "@webkrnl/server-core": "1.0.0",
    "@webkrnl/nest": "1.0.0"
  }
}
```

| Dependency             | Why                                            |
| ---------------------- | ---------------------------------------------- |
| `@webkrnl/server-core` | The handler of the protocol (peer)             |
| `@webkrnl/server-node` | The socket and the HTTP handler of Node (peer) |

## Usage

```ts
import { createServerCore } from '@webkrnl/server-core';
import { attachToNest, webkrnlProvider, WEBKRNL_CORE } from '@webkrnl/nest';

const core = createServerCore({
  authenticate: async ({ token }) => (token ? await userOf(token) : null),
});
const app = await NestFactory.create(AppModule);
attachToNest(app, core); // after create, before listen
await app.listen(3000);
```

- `attachToNest` adds a global middleware for the HTTP fallback (other paths go to the controllers), and attaches the socket to `app.getHttpServer()`. It works with the adapter of Express and with the adapter of Fastify.
- `webkrnlProvider(core)` is a value provider: add it to the `providers` of a module, and inject the core with `@Inject(WEBKRNL_CORE)`.
- The package has no decorator and does not depend on Nest.

## Tests

CI installs Nest beside the repository. It runs the conformance runner against a real Nest app, with the adapter of Express and with the adapter of Fastify (job "Framework wrappers").
