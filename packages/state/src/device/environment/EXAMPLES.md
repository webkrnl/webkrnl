# Examples: the environment of `@webkrnl/state`

An environment tells Global State if the device is online and if the page is visible. `createStaticEnvironment` gives fixed values that a test or a server can change.

## Show an offline banner

<!-- example id="state/device-offline-banner" runtime="any" -->

The `online` and `visible` states are part of the state view. This example uses a static environment, so it can go offline on demand. In an app, `createBrowserEnvironment` follows the real browser events.

```ts file=main.ts
import { Kernel } from '@webkrnl/core';
import {
  DEVICE_ID,
  createDevice,
  createStaticEnvironment,
  type IDeviceControl,
} from '@webkrnl/state';

const environment = createStaticEnvironment({ online: true });
const kernel = new Kernel([createDevice({ environment, tabIdentity: false })]);
await kernel.start();

const { views } = kernel.unit<IDeviceControl>(DEVICE_ID).control!;
let bannerShown = false;
views.state.subscribe(() => {
  const offline = views.state.getSnapshot().online === false;
  if (offline !== bannerShown)
    console.log(offline ? 'show banner: You are offline' : 'hide banner');
  bannerShown = offline;
});

environment.set({ online: false }); // the network drops
await new Promise((resolve) => setTimeout(resolve, 0));
environment.set({ online: true }); // the network is back
await new Promise((resolve) => setTimeout(resolve, 0));
await kernel.stop();
```

```text output
show banner: You are offline
hide banner
```

## Do less on a small device

<!-- example id="state/device-memory-battery" runtime="any" -->

An editor makes previews of all pages. On a phone with little memory, or with a low battery, it makes only the preview of the current page. In an app, use `createDevice({ battery: true })`, and Device reads the browser. A browser without these values gives `null`, so the app must also work without them.

```ts file=main.ts
import { Kernel } from '@webkrnl/core';
import {
  DEVICE_ID,
  createDevice,
  createStaticEnvironment,
  type IDeviceControl,
} from '@webkrnl/state';

const environment = createStaticEnvironment({ memory: 8 });
const kernel = new Kernel([createDevice({ environment, tabIdentity: false })]);
await kernel.start();
const { state } = kernel.unit<IDeviceControl>(DEVICE_ID).control!.views;

const previews = () => {
  const { memory, battery } = state.getSnapshot();
  const small = memory !== null && memory < 4;
  const low = battery !== null && !battery.charging && battery.level < 0.2;
  return small || low ? 'the current page' : 'all pages';
};

console.log('previews of', previews());
environment.set({ battery: { level: 0.15, charging: false } });
console.log('previews of', previews());
environment.set({ battery: { level: 0.15, charging: true } });
console.log('previews of', previews());
await kernel.stop();
```

```text output
previews of all pages
previews of the current page
previews of all pages
```
