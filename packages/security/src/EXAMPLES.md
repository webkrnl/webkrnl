# Examples: `@webkrnl/security`

The Security subsystem: Auth, Crypto and Consent as its features. The examples of each feature are in its folder: [`auth/`](auth/EXAMPLES.md), [`crypto/`](crypto/EXAMPLES.md) and [`consent/`](consent/EXAMPLES.md).

## Boot the Security subsystem, and read a feature by its full id

<!-- example id="security/boot" runtime="any" -->

An app boots the Security subsystem with Consent only. Another subsystem reads the grants of Consent by its full id, `security/consent`. No feature is centralized, so the whole subsystem can be unloaded.

```ts file=main.ts
import { Kernel, defineSubsystem } from '@webkrnl/core';
import { createSecurity, type IConsentControl } from '@webkrnl/security';

const reports = defineSubsystem({
  id: 'reports',
  scope: 'tab',
  kind: 'featurized',
  requires: [{ target: 'security/consent' }],
  state: { initial: {} },
  control: (ctx) => ({
    commands: {
      allowed: () =>
        ctx.dependency<IConsentControl>('security/consent')!.commands.isGranted('analytics'),
    },
    views: {},
  }),
});

const kernel = new Kernel([createSecurity({ crypto: false }), reports], { routes: null });
await kernel.start();
console.log('features:', kernel.unitIds.filter((id) => id.startsWith('security/')).join(', '));

kernel.controls['security/consent']?.commands.grant('analytics');
console.log('analytics allowed:', kernel.controls.reports?.commands.allowed());

await kernel.unload('security');
console.log('reports after the unload:', kernel.statuses.getSnapshot().reports?.status);
await kernel.stop();
```

```text output
features: security/consent
analytics allowed: true
reports after the unload: SUSPENDED
```
