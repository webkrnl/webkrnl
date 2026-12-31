# Examples: `@webkrnl/branding`

The Branding subsystem: the Design System and Translation as its features. The examples of each feature are in its folder: [`design-system/`](design-system/EXAMPLES.md) and [`translation/`](translation/EXAMPLES.md).

## Boot the Branding subsystem, and translate a message

<!-- example id="branding/boot" runtime="any" -->

An app boots the Branding subsystem with a catalog of its own. Each feature has its full id, and `unitIds` lists them in boot order: the Design System needs Translation. Translation compiles the messages on the main thread here, and the Design System runs without a page.

```ts file=main.ts
import { Kernel } from '@webkrnl/core';
import { createBranding } from '@webkrnl/branding';

const kernel = new Kernel(
  [
    createBranding({
      designSystem: { root: null, matchMedia: () => null, storage: null },
      translation: {
        hosts: ['virtual'],
        languages: () => ['en'],
        catalogs: [
          {
            locale: 'en',
            namespace: 'common',
            messages: { files: '{n, plural, one {# file} other {# files}}' },
          },
        ],
      },
    }),
  ],
  { routes: null },
);
await kernel.start();
console.log('features:', kernel.unitIds.filter((id) => /^branding\/[a-z-]+$/.test(id)).join(', '));

const i18n = kernel.controls['branding/translation'];
await i18n?.commands.ready();
console.log(i18n?.commands.t('files', { n: 3 }));
console.log(
  'color scheme:',
  kernel.controls['branding/design-system']?.views.theme.getSnapshot().colorScheme,
);
await kernel.stop();
```

```text output
features: branding/translation, branding/design-system
3 files
color scheme: light
```
