# Getting started

This page shows two ways to start: make a new app with the scaffolder, or add the packages to an app that exists. The packages are release candidates (`0.1.0-rc.2`). Their API can still change.

## Requirements

- Node 24 or later to work in this repository. CI uses Node 24, and the repository scripts run TypeScript source in Node. The packages do not declare an `engines` field.
- A package manager: npm or pnpm. This repository uses pnpm 11.
- A browser that the project supports. These are the last two major versions of desktop Chrome, Edge, Firefox and Safari, and of Chrome for Android. iOS and iPadOS need version 16.4 or later. In-app WebViews are not supported.

## Option 1: make a new app

The scaffolder `@webkrnl/create` writes a Vite app that boots WebKrnl, with generated tests.

```bash
npm init @webkrnl shop                          # Vue 3, vue-router, @webkrnl/vue
npm init @webkrnl notes -- --template vanilla   # TypeScript only
```

Then start the app:

```bash
cd shop
npm install
npm run dev
```

Each app has `src/platform.ts` (one `createPlatform` call), `src/main.ts`, translation catalogs and a small mock API for development (`mock-api.ts`). Its test goes offline, saves a note, goes online, and checks that the note reaches the server once. Replace `mock-api.ts` with your own server.

To try the scaffolder against a checkout of this repository, use `--local`:

```bash
node packages/create/src/cli/cli.ts ../try-webkrnl --template vanilla --local .
cd ../try-webkrnl && pnpm install && pnpm dev
```

## Option 2: add the packages to an app

### Choose a registry

| Registry        | How to install                                                                                                        |
| --------------- | --------------------------------------------------------------------------------------------------------------------- |
| npm             | `npm install @webkrnl/platform`                                                                                       |
| JSR             | `npx jsr add @webkrnl/platform`. For a release candidate, add its version, such as `@webkrnl/platform@0.1.0-rc.3`.    |
| GitHub Packages | Add `@webkrnl:registry=https://npm.pkg.github.com` and an access token to your `.npmrc`. Then use the command of npm. |

Use one version for all packages of WebKrnl.

### Boot the platform

`@webkrnl/platform` is the only package that depends on the subsystems. It boots a chosen set with one call.

```ts
import { createPlatform } from '@webkrnl/platform';

export const platform = createPlatform({
  appName: 'shop',
  branding: {
    translation: { supportedLocales: ['en', 'fr'], url: '/i18n/{locale}/{namespace}.json' },
  },
});

await platform.start();
```

Read the state of a unit through its views. A view has `subscribe` and `getSnapshot`, so a framework can bind it.

```ts
const state = platform.unit('state/device')?.views.state;
state?.subscribe(() => console.log(state.getSnapshot()));
```

The control of a unit is `undefined` while the unit does not run. Use the optional chain, as above. `assertControlInterface` removes `undefined` from the type, and throws an error when the unit does not run.

### Choose an adapter

- Vue: `@webkrnl/vue` (`createWebKrnl`, `useView`, `useUnit`, `useT`, and a `vue-router` route source).
- React: `@webkrnl/react`. Svelte: `@webkrnl/svelte`. Angular: `@webkrnl/angular`.
- Another framework, or none: read a view with `getSnapshot` and `subscribe`.

## Where to go next

| Read this                              | To learn                                          |
| -------------------------------------- | ------------------------------------------------- |
| [`bible/`](bible/README.md)            | The primitives: units, views, packets and scopes. |
| [`WIRE-PROTOCOL.md`](WIRE-PROTOCOL.md) | What your server must do for Global scope.        |
| The `README.md` of each package        | The options and the usage of one subsystem.       |
| The `EXAMPLES.md` in each `src` folder | Runnable examples.                                |
| [`contributing.md`](contributing.md)   | How to change the project.                        |

## Server side

Global scope needs a server that follows the [wire protocol](WIRE-PROTOCOL.md). The packages `@webkrnl/server-node`, `@webkrnl/server-deno`, `@webkrnl/server-bun` and `@webkrnl/server-workers` give you one. The scaffolder adds it with `--server`.
