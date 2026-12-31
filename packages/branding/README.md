# <picture><source media="(prefers-color-scheme: dark)" srcset="../../brand/krnl-mark-dark.svg"><img src="../../brand/krnl-mark-light.svg" alt="" height="28"></picture> @webkrnl/branding

> **Release (`1.0.0`).** Published to [npm](https://www.npmjs.com/package/@webkrnl/branding), [JSR](https://jsr.io/@webkrnl/branding) and [GitHub Packages](https://github.com/orgs/webkrnl/packages/npm/package/branding). It replaces `@webkrnl/design-system` and `@webkrnl/translation`.

The **Branding subsystem** of WebKrnl. Its id is `branding`, and it has two features. Each feature is addressable: it has its own scope, and the kernel addresses it by its full id. No feature is centralized: each one can be disabled, and the whole subsystem can be unloaded.

| Feature       | Full id                  | Scope | What it does                                                                  |
| ------------- | ------------------------ | ----- | ----------------------------------------------------------------------------- |
| Design System | `branding/design-system` | Page  | The design tokens and the theme: color scheme, contrast, density, motion      |
| Translation   | `branding/translation`   | Tab   | The catalogs, the locale, `t` and the formats. A worker compiles the messages |

## Installation

```json
{
  "dependencies": {
    "@webkrnl/branding": "1.0.0",
    "@webkrnl/core": "1.0.0",
    "@webkrnl/state": "1.0.0"
  }
}
```

`@webkrnl/core` and `@webkrnl/state` (the appearance settings of the Design System) are peer dependencies.

## Usage

`@webkrnl/platform` builds Branding with its option `branding` (`{ designSystem, translation }`). Without the platform:

```ts
import { Kernel } from '@webkrnl/core';
import { createBranding } from '@webkrnl/branding';

const kernel = new Kernel([createBranding({ translation: { supportedLocales: ['en', 'fr'] } })]);
await kernel.start();
kernel.controls['branding/translation']?.commands.t('greeting');
```

| Option         | Default      | Purpose                                                       |
| -------------- | ------------ | ------------------------------------------------------------- |
| `designSystem` | the defaults | The options of the Design System, or `false` to leave it out. |
| `translation`  | the defaults | The options of Translation, or `false` to leave it out.       |
| `features`     | none         | More features from the application.                           |

The adapters (`@webkrnl/vue`, `react`, `svelte`, `angular`) read Translation as `branding/translation`.

The sections below are the documents of each feature.

## Conformance (`@webkrnl/branding/conformance`)

`runBrandingConformance(options?)` checks Branding against the rules `BRD-01` to `BRD-26` of [`docs/CONFORMANCE.md`](../../docs/CONFORMANCE.md#branding-brd). A team that keeps a fork or a build of its own runs it before a release. It needs no page and no server, and it returns one result for each rule id:

```ts
import { runBrandingConformance } from '@webkrnl/branding/conformance';

const report = await runBrandingConformance();
console.log(
  report.passed,
  report.results.filter((result) => result.outcome === 'fail'),
);
```

## Design System (`branding/design-system`)

The **Design System** subsystem (id `design-system`, featurized, Page scope, no required dependency). It gives the page its **design tokens** and its **theme**, as CSS custom properties (`--ds-*`) and attributes on `<html>`. It has no components and no framework dependency: components of any framework read the custom properties.

- **Tokens**: colors, space, radii, type, shadows, motion and layers, with modes for dark, more contrast and density. The default set meets WCAG 2.2 AA for text in both color schemes, and AAA with more contrast.
- **The theme** comes from the appearance preferences of the user (Settings), the preferences of the device (`prefers-color-scheme`, `prefers-contrast`, `prefers-reduced-motion`), and the locale (Translation: `dir` and `lang`).
- **Live**: a change of a preference, of the device or of the locale writes only the properties that changed, once in a frame.
- **Every tab follows**: with Settings, the preferences are kept and shared by every tab of the site.
- **No flash of the wrong theme**: `renderThemeCss` and `renderThemeScript` go in the `<head>`, so the first paint is right before the platform starts.

### Entry points

| Import              | Contents                                                                                                                                                                                                                               |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@webkrnl/branding` | `createDesignSystem`, `DEFAULT_TOKENS`, `token`, `cssVar`, `checkTokens`, `contrastRatio`, `APPEARANCE_SETTINGS`, `APPEARANCE_KEYS`, `DEFAULT_APPEARANCE`, `resolveTheme`, `themeValues`, `renderThemeCss`, `renderThemeScript`, types |

### Usage

In the `<head>` (rendered at build time or by the server):

```ts
import { DEFAULT_TOKENS, renderThemeCss, renderThemeScript } from '@webkrnl/branding';

const head = `<style>${renderThemeCss(DEFAULT_TOKENS)}</style>${renderThemeScript(DEFAULT_TOKENS, { nonce })}`;
```

In the app:

```ts
import { APPEARANCE_SETTINGS, createBranding, type IDesignSystemControl } from '@webkrnl/branding';
import { createSecurity } from '@webkrnl/security';
import { createState } from '@webkrnl/state';
import { createTransport } from '@webkrnl/transport';

const transport = createTransport();
const kernel = new Kernel(
  [
    createState({ settings: { definitions: APPEARANCE_SETTINGS } }),
    transport.subsystem,
    createSecurity(), // Settings needs Consent: `security/consent`
    createBranding({ translation: options }),
  ],
  { router: transport.router, persistence },
);
await kernel.start();

const ds = kernel.unit<IDesignSystemControl>('branding/design-system').control!;
darkSwitch.onchange = () =>
  ds.commands.setAppearance({ colorScheme: darkSwitch.checked ? 'dark' : 'light' });
const end = ds.commands.preview({ fontScale: 1.25 }); // a settings page tries a value; end() undoes it
```

In CSS:

```css
.button {
  background: var(--ds-color-primary);
  color: var(--ds-color-on-primary);
  padding: var(--ds-space-2) var(--ds-space-4);
  border-radius: var(--ds-radius-md);
  font: var(--ds-font-weight-medium) var(--ds-font-size-md) / var(--ds-line-height-tight)
    var(--ds-font-family-sans);
  transition: background var(--ds-motion-duration-fast) var(--ds-motion-easing-standard);
  margin-inline-start: var(
    --ds-space-2
  ); /* logical properties: right to left needs no other token */
}
:root[data-color-scheme='dark'] .logo {
  filter: invert(1);
}
```

### Appearance preferences

| Preference      | Settings key               | Values                               | Default       |
| --------------- | -------------------------- | ------------------------------------ | ------------- |
| `colorScheme`   | `appearance.colorScheme`   | `system`, `light`, `dark`            | `system`      |
| `contrast`      | `appearance.contrast`      | `system`, `normal`, `more`           | `system`      |
| `density`       | `appearance.density`       | `compact`, `comfortable`, `spacious` | `comfortable` |
| `fontScale`     | `appearance.fontScale`     | 0.875 to 1.5                         | `1`           |
| `reducedMotion` | `appearance.reducedMotion` | `system`, `reduce`, `no-preference`  | `system`      |

All are `device` settings: they stay after sign-out.

### Behaviour

| Situation                                                 | Result                                                                                                                                                                                                |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Start                                                     | Resolves the theme and writes it at once: every `--ds-*` property, `color-scheme`, and the attributes `data-color-scheme`, `data-contrast`, `data-density`, `data-reduced-motion`, `dir`, `lang`      |
| A preference is `system`                                  | The media query of the device decides, and a change of the device changes the theme                                                                                                                   |
| `setAppearance` with Settings (and `APPEARANCE_SETTINGS`) | Saved in Settings. Every tab of the site follows                                                                                                                                                      |
| `setAppearance` without Settings                          | This page only                                                                                                                                                                                        |
| `preview(changes)`                                        | Applies without saving. The returned function ends it                                                                                                                                                 |
| `fontScale`                                               | Multiplies the font sizes (`font.size.*`). Line heights are ratios and do not change                                                                                                                  |
| Reduced motion                                            | `motion.duration.*` become `0ms`                                                                                                                                                                      |
| A page without Translation                                | The `dir` of the page stays, and `theme.direction` follows it. Without a `dir`, it is `ltr`                                                                                                           |
| The locale changes (Translation)                          | `dir` and `lang` on the root                                                                                                                                                                          |
| Each change                                               | Only the changed properties are written, in one frame. `design-system:theme-changed` (Page scope, LOW) carries the theme. The preferences go to `localStorage` (`platform:theme`) for the head script |
| A bad token name, an unknown token, a value out of range  | `RangeError`                                                                                                                                                                                          |
| No DOM (Node, a worker), or `root: null`                  | The theme is resolved. Nothing is written                                                                                                                                                             |
| The subsystem stops                                       | The properties stay, so the page does not change                                                                                                                                                      |
| Sign-out                                                  | Nothing to wipe: the preferences belong to the device                                                                                                                                                 |

### Options

| Option       | Default                    | Purpose                                                                                                         |
| ------------ | -------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `tokens`     | `DEFAULT_TOKENS`           | The token set: `base`, and `modes` (`dark`, `contrast`, `darkContrast`, `density.compact`, `density.spacious`). |
| `root`       | `document.documentElement` | The element that gets the theme. `null` writes nothing.                                                         |
| `matchMedia` | `matchMedia`               | The media queries (tests).                                                                                      |
| `storage`    | `localStorage`             | Where the preferences are kept for the head script. `null` keeps nothing.                                       |
| `schedule`   | `requestAnimationFrame`    | When a write runs (tests).                                                                                      |

### Testing

```bash
pnpm exec vitest run --project node packages/branding
BROWSERS=chrome,webkit pnpm exec vitest run --project browser packages/branding
```

The browser test reads the computed style of real elements, and checks the stylesheet export alone.

## Translation (`branding/translation`)

The **Translation** subsystem (id `translation`, featurized, Tab scope, no required dependency). It gives the UI localized messages and locale-aware formatting, and works offline.

- **`t()` is synchronous**, because templates call it while they render. Catalogs load before, in the background. `views.state` changes when they arrive, so the UI renders again.
- **ICU MessageFormat**, with a parser of its own: arguments, `plural` and `selectordinal` (with `#`, `=N` and `offset`), `select`, nested messages and quotes. It also has the styles of `number`, `date` and `time`.
- **A locale chain**: the setting `locale` (Settings), then the device languages, then `defaultLocale`, matched against `supportedLocales`. A key that `fr-CA` does not have comes from `fr`, then from the default.
- **Catalogs from anywhere**: in the options, from a loader of the app (a dynamic `import()`), or from a URL through Network. Only `common` loads at start. Other namespaces load on demand, and the least recently used ones leave memory.
- **A worker compiles**: the processor `compile` parses catalogs in a dedicated worker, then on the main thread.
- **Offline**: with Storage, fetched catalogs are kept (`translation.catalogs`) and checked again with their `ETag` when the platform is online.
- **Never crashes on a gap**: a missing key returns the key, is counted, and is broadcast once as `translation:missing-key`. A message that does not parse is reported and falls back.
- **Safe parameters**: parameter values are HTML-escaped by default.
- **Formatting**: numbers, money, dates, relative times, lists and sorting, for the active locale.

### Entry points

| Import                                 | Contents                                                                                                                                                                                        |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@webkrnl/branding`                    | `createTranslation`, `parseMessage`, `formatMessage`, `createFormatContext`, `escapeHtml`, `resolveLocaleChain`, `canonicalLocale`, `textDirection`, `compileCatalog`, constants, errors, types |
| `@webkrnl/branding/translation-worker` | The worker entry. It serves the processor `compile`. You do not import it yourself.                                                                                                             |

### Usage

```ts
import { createBranding, type ITranslationControl } from '@webkrnl/branding';
import { createSecurity } from '@webkrnl/security';
import { createState } from '@webkrnl/state';
import { createTransport } from '@webkrnl/transport';

const transport = createTransport();
const kernel = new Kernel(
  [
    createState({ storage: { keys } }),
    transport.subsystem,
    createSecurity(), // Settings needs Consent: `security/consent`
    createBranding({
      translation: {
        supportedLocales: ['en', 'fr', 'fr-CA', 'ar'],
        url: '/i18n/{locale}/{namespace}.json', // { "messages": { ... } }
      },
    }),
  ],
  { router: transport.router },
);
await kernel.start();

const i18n = kernel.unit<ITranslationControl>('branding/translation').control!;
i18n.views.state.subscribe(() => {
  const { locale, direction } = i18n.views.state.getSnapshot();
  document.documentElement.lang = locale!;
  document.documentElement.dir = direction!;
  render();
});

i18n.commands.t('cart.items', { count: 3 }); // '3 items'
await i18n.commands.loadNamespace('checkout');
await i18n.commands.setLocale('fr'); // with Settings: every tab follows
```

A catalog file:

```json
{
  "version": 12,
  "messages": {
    "cart.items": "{count, plural, =0 {Your cart is empty} one {# item} other {# items}}",
    "greeting": "{gender, select, female {Welcome back, {name}} other {Welcome back, {name}}}",
    "due": "Due {date, date, long}"
  }
}
```

### The message format

| Form          | Example                                                                    | Result (`en`)                 |
| ------------- | -------------------------------------------------------------------------- | ----------------------------- |
| Argument      | `Hello, {name}!`                                                           | `Hello, Ada!`                 |
| Number        | `{n, number}`, `{n, number, integer}`, `{r, number, percent}`              | `1,234.5`, `3`, `25%`         |
| Money         | `{p, number, currency}` (option `currency`), `{p, number, ::currency/EUR}` | `$5.00`, `€5.00`              |
| Skeletons     | `::compact-short`, `::compact-long`, `::.00`, `::.0#`, `::percent`         | `12K`, `2.00`                 |
| Date and time | `{d, date, long}`, `{d, time, short}`                                      | `October 5, 2026`, `12:00 PM` |
| Plural        | `{n, plural, =0 {none} one {# file} other {# files}}`                      | `none`, `1 file`, `5 files`   |
| Offset        | `{n, plural, offset:1 =1 {you} other {you and # others}}`                  | `you and 2 others`            |
| Ordinal       | `{n, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}`            | `22nd`                        |
| Select        | `{g, select, female {She} male {He} other {They}}`                         | `They`                        |
| Quoting       | `It''s`, `Type '{name}' here.`                                             | `It's`, `Type {name} here.`   |

A missing parameter shows as `{name}`. A plural, ordinal or select without `other` does not parse.

### Behaviour

| Situation                                               | Result                                                                                                                                                                                                     |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Start                                                   | Resolves the chain, loads `common` (and `namespaces`) for each locale of the chain, and waits for them up to `startWaitMs` (2 s). After that it is ready, and `t()` returns keys until the catalogs arrive |
| A key in the first locale of the chain                  | Its message, formatted with the plural rules of that locale                                                                                                                                                |
| A key only in a later locale                            | The message of that locale                                                                                                                                                                                 |
| A key in no catalog                                     | The key. Counted in `missing`, and broadcast once for each key and locale as `translation:missing-key` (LOW). `strict: true` throws `MissingTranslationError`                                              |
| A message that does not parse                           | Reported to `onError`. The chain continues past it                                                                                                                                                         |
| The setting `locale` changes (Settings), or `setLocale` | A new chain. Its catalogs load. `translation:locale-changed` (Tab scope) with the direction                                                                                                                |
| A catalog source                                        | The first that has it: `catalogs` in the options (and `addCatalog`), `load()`, Storage, then `url`                                                                                                         |
| A catalog from `url`                                    | Kept in Storage (`translation.catalogs`, not encrypted: catalogs are public)                                                                                                                               |
| A catalog from Storage                                  | Used at once, then checked with `If-None-Match`. A new version replaces it                                                                                                                                 |
| Offline, catalog in Storage                             | Used. The check fails quietly                                                                                                                                                                              |
| Offline, no catalog anywhere                            | `lastError` is set. `t()` returns keys. The catalogs load when Device says that the platform is online                                                                                                     |
| `addCatalog` while the same catalog loads               | The added one stays                                                                                                                                                                                        |
| `unloadNamespace` while a catalog of it loads           | The catalog is not used                                                                                                                                                                                    |
| A value without a format (a wrong date)                 | Reported to `onError`, and `t()` returns the key                                                                                                                                                           |
| More than `maxCatalogs` in memory                       | The least recently used catalogs that the chain does not need leave                                                                                                                                        |
| Parameter values with HTML                              | Escaped (`&lt;`), unless `escapeParams: false`                                                                                                                                                             |
| Sign-out                                                | Nothing to wipe: Translation keeps no user data                                                                                                                                                            |

### Options

| Option                    | Default                    | Purpose                                                                                           |
| ------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------- |
| `defaultLocale`           | `'en'`                     | The last locale of every chain.                                                                   |
| `supportedLocales`        | the default locale         | The locales the app has catalogs for.                                                             |
| `catalogs`                | none                       | Catalogs in the options.                                                                          |
| `load(locale, namespace)` | none                       | A loader of the app. Returns `{ messages, version? }` or `null`.                                  |
| `url`                     | none                       | A catalog URL with `{locale}` and `{namespace}`. Through Network when it runs, otherwise `fetch`. |
| `namespaces`              | `['common']`               | The namespaces that load at start.                                                                |
| `maxCatalogs`             | `50`                       | Catalogs kept in memory.                                                                          |
| `strict`                  | `false`                    | Throw for a missing key.                                                                          |
| `escapeParams`            | `true`                     | HTML-escape parameter values. Turn it off where the framework escapes text.                       |
| `currency`                | `'USD'`                    | The currency of the `currency` style and of `formatCurrency`.                                     |
| `startWaitMs`             | `2000`                     | How long the start waits for the first catalogs.                                                  |
| `hosts`                   | `['dedicated', 'virtual']` | The hosts of the processor `compile`.                                                             |
| `languages()`             | `navigator.languages`      | The device locales (tests).                                                                       |

### Testing

```bash
pnpm exec vitest run --project node packages/branding
BROWSERS=chrome,webkit pnpm exec vitest run --project browser packages/branding
```

The browser test compiles a catalog in a real dedicated worker.
