# <picture><source media="(prefers-color-scheme: dark)" srcset="brand/krnl-logo-dark.svg"><img src="brand/krnl-logo-light.svg" alt="WebKrnl" height="128"></picture>

> **Status: stable.** All packages have the same version, and they follow [semantic versioning](https://semver.org). A change that breaks your code comes only with a new major version. The [changelog](CHANGELOG.md) has the changes.

WebKrnl is a **platform runtime** for browser applications. Your app starts it one time, and gives it the work that must not fail: storage, network calls, authentication, sync and real-time messages. It does not depend on a framework.

## Why

A web app loses its connection, fills its storage and gets errors that nobody expects. With WebKrnl, this does not stop the important work:

- **Work is not lost.** The platform keeps work in a queue, stores it, and tries it again. A part that fails turns itself off, and the other parts continue.
- **Less data moves.** The platform shares equal requests, keeps a cache, compresses data and sends only the changes.
- **The user sees what waits.** Requests, sockets and encryption run in a worker when the browser permits it. The state of the platform shows the work that is not done yet.

## Core ideas

| Concept                               | In one sentence                                                                                                                                                   |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Subsystem**                         | An independent part of the platform, such as Storage or Auth, with its own state, lifecycle, and public interface.                                                |
| **Feature**                           | A part of a subsystem that can fail on its own without failing its parent.                                                                                        |
| **Packet**                            | A message between subsystems. It is traced with fingerprints, and its payload is read once per delivery.                                                          |
| **Queue** and **Notification Center** | Every packet enters through the Queue (priority, retry, dead letters). The Notification Center fans broadcasts out to subscribers.                                |
| **Scope**                             | How far a subsystem's broadcasts reach: **Page**, **Tab**, **Window** (all tabs across your site's subdomains), or **Global** (all devices, through your server). |
| **Workers**                           | Each processor runs on a shared worker, a dedicated worker, or the main thread, and falls back automatically when one is not available.                           |

The [reference](docs/bible/README.md) explains each idea.

## Packages

Each of the five subsystems is one package, and its features are inside it. A package names the other packages as peer dependencies.

| Package                   | Purpose                                                                                                                                                                        |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@webkrnl/core`           | Units, lifecycle, dependency resolution, packets, scopes, worker hosts, the Global wire protocol                                                                               |
| `@webkrnl/state`          | The State subsystem: Device (environment, platform status, tab identity, pending work), Settings, Storage over IndexedDB, OPFS, Cache, Web Storage and memory, and Sync        |
| `@webkrnl/transport`      | The Transport subsystem: the Queue (the router), the Notification Center (the fan-out), the hub (Window scope), Realtime (sockets and the Global scope) and Network (requests) |
| `@webkrnl/diagnostics`    | The Diagnostics subsystem: the Logger (logs and traces, buffered from the first moment of boot) and Analytics (consent-gated, sampled)                                         |
| `@webkrnl/security`       | The Security subsystem: Auth (tokens, refresh, permissions, elevation), Crypto (keys, encryption, signing) and Consent (grants)                                                |
| `@webkrnl/branding`       | The Branding subsystem: the Design System (design tokens and the theme) and Translation (catalogs, the locale, formats)                                                        |
| `@webkrnl/platform`       | Boots a chosen set of subsystems                                                                                                                                               |
| `@webkrnl/vue`            | Vue adapter                                                                                                                                                                    |
| `@webkrnl/react`          | React adapter                                                                                                                                                                  |
| `@webkrnl/svelte`         | Svelte adapter                                                                                                                                                                 |
| `@webkrnl/angular`        | Angular adapter                                                                                                                                                                |
| `@webkrnl/server-core`    | The server handler of the Global wire protocol, for any runtime                                                                                                                |
| `@webkrnl/server-node`    | The handler on Node (with `ws`)                                                                                                                                                |
| `@webkrnl/server-deno`    | The handler on Deno                                                                                                                                                            |
| `@webkrnl/server-bun`     | The handler on Bun                                                                                                                                                             |
| `@webkrnl/server-workers` | The handler on Cloudflare Workers (a Durable Object)                                                                                                                           |
| `@webkrnl/express`        | The handler in an Express app                                                                                                                                                  |
| `@webkrnl/nest`           | The handler in a Nest app                                                                                                                                                      |
| `@webkrnl/next`           | The HTTP fallback in a Next.js app                                                                                                                                             |
| `@webkrnl/create`         | Project scaffolder: `npm init @webkrnl`                                                                                                                                        |

## Use

```ts
import { createPlatform } from '@webkrnl/platform';

const platform = createPlatform({
  appName: 'shop',
  security: { auth: { handlers, protectedOrigins: ['https://api.shop.example'] } },
});
await platform.start();

// Each view is a store: read a snapshot, and subscribe to the changes.
const device = platform.unit('state/device')?.views.state;
device?.subscribe(() => console.log(device.getSnapshot().online));
```

A view has `getSnapshot` and `subscribe`, so any framework can read it. The adapters for Vue, React, Svelte and Angular do it for you. [Getting started](docs/getting-started.md) shows how to make an app, and the README of each package has its options.

## Supported platforms

| Platform                              | Minimum version         |
| ------------------------------------- | ----------------------- |
| Desktop Chrome, Edge, Firefox, Safari | Last two major versions |
| Chrome for Android                    | Last two major versions |
| iOS and iPadOS (every browser)        | 16.4                    |

In-app WebViews are not supported. The server packages run on Node.js, Deno, Bun and Cloudflare Workers.

## Deployment notes

- **Window scope** (across subdomains) needs the hub page of `@webkrnl/transport` on your **apex** domain. Your subdomains must be able to frame it. Send `Content-Security-Policy: frame-ancestors https://example.com https://*.example.com`, and do not send `X-Frame-Options`.
- **Global scope** needs a server that follows the [wire protocol](docs/WIRE-PROTOCOL.md). Use one of the `@webkrnl/server-*` packages, or write your own server and check it with the conformance suite.

## Repository layout

```text
docs/        the documentation: getting started, the reference, the wire protocol, the conformance rules
packages/    one folder for each package
scripts/     the build, the release and the checks
tests/       the tests that use more than one package
tools/       the Worker that serves the documentation site
```

Start with [`docs/getting-started.md`](docs/getting-started.md). The [reference](docs/bible/README.md) has the primitives, the rules of the code, and cookbooks. To change the code, read [`docs/contributing.md`](docs/contributing.md). To try the newest code of `staging` before a release, install a [canary build](docs/CANARY.md).

## Development

Requires [pnpm](https://pnpm.io) 11.

```bash
pnpm install
```

Run every check (type-check, lint, formatting, Node and browser tests):

```bash
pnpm check
```

Browser tests run on every installation listed in [`playwright.config.ts`](playwright.config.ts) that exists on your machine. To see which ones launch, and their executable paths:

```bash
pnpm check:browsers
```

`BROWSERS=chrome,edge pnpm test:browser` runs the tests in some of them. `BROWSERS=chrome,edge pnpm test:e2e` runs the tests with more than one origin, and the tests of the scaffolder. If Windows holds the port of the test server (`listen EACCES ... 63315`), choose another one: `BROWSER_PORT=55315`.

Build, release checks and the documentation site:

```bash
pnpm build           # dist/ in every package: ES modules and declarations
pnpm release:check   # one version, publishConfig in sync, npm pack has dist/ and no tests
pnpm docs:site       # the documentation of the working tree, into docs-site/tsdocurator/
pnpm docs:releases   # the documentation of the releases, each from its git tag
```

Try an app against this checkout:

```bash
node packages/create/src/cli/cli.ts ../try-webkrnl --template vue --local .
```

Changes are in [`CHANGELOG.md`](CHANGELOG.md).

## License

ISC
