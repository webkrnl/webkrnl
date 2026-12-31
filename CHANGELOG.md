# Changelog

All `@webkrnl/*` packages have the same version. This page has one line for each change that you can see in your app.

## Unreleased (after 0.1.0-rc.2)

**Breaking**

- 16 packages are now features of five: `state`, `security`, `transport`, `diagnostics` and `branding`. The old packages get no new version.
- The id of a feature starts with its subsystem, such as `state/storage`. Data that `0.1.0-rc.2` stored does not move to the new ids.
- Global State is now Device: `createDevice`, `IDeviceData` and `state/device`.
- `createPlatform` has one key for each subsystem, such as `state: { storage: { ... } }`.
- Interfaces start with `I`, and other types start with `T`. The old names are gone.
- A worker has a new entry point, such as `@webkrnl/state/storage-worker`.

**Added**

- Adapters for React, Svelte and Angular, next to Vue.
- Servers for Node.js, Deno, Bun and Cloudflare Workers, with wrappers for Express, Nest and Next.js.
- `npm init @webkrnl` makes React, Svelte and Angular apps, and also a server.
- You can load, unload, turn off and turn on a subsystem while the app runs.
- `platform.controls` gives each control with its type.
- You can add your own features to each subsystem.
- A probe finds a network that is connected but does not reach your server.
- Test suites for your own subsystem and for your own server, in `@webkrnl/core/conformance` and in the packages of the subsystems.
- Consent shows the browser permissions, and the Logger records the reports of the browser.
- A profiler for Analytics, and the memory and the battery in the state of Device.
- `retry`: one option for the retries of each subsystem. The old names still work.
- Typed errors, and a validator for each type that crosses a border.

**Changed**

- The base of the platform starts in at most 23 ms in Chromium and WebKit. Before, it needed 112 ms or more.
- Exported lists and objects are frozen.

**Fixed**

- A change that one user made offline could go to the server under the next user.
- A refresh that ended after a sign-out signed the user in again.
- A key that the app deleted could come back.
- One target or subscriber that never answers stopped the packets of all others.
- Two requests with the same URL and different headers shared one response.
- The time limit of a request did not include the body of the response.
- After a lost network, Realtime could wait some minutes before it connected again.
- A value that JSON cannot hold stopped Analytics.
- An old answer of the server replaced a newer translation.
- A page did not get the dark theme with more contrast when only one half came from the device.
- TypeScript found no types with `moduleResolution: nodenext`.
- The packages on JSR had imports that do not work.

## 0.1.0-rc.2 (2026-10-10)

- Fixed: `@webkrnl/vue` accepts version 5 of `vue-router`.

## 0.1.0-rc.1 (2026-10-10)

- The first release candidate.
