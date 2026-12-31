# Examples: the conformance rules of the Design System

The rules `BRD-17` to `BRD-26` check the theme, the tokens on the root, the preferences, the previews and the contrast of the colors.

## Check the contrast of the built-in colors

<!-- example id="branding/conformance-design-system" runtime="any" -->

A public office must follow WCAG 2.2. The team checks the built-in colors after each change of the tokens.

```ts file=main.ts
import { runBrandingConformance } from '@webkrnl/branding/conformance';

const { results } = await runBrandingConformance({ only: ['BRD-26'] });
console.log(results[0].title);
console.log(results[0].outcome);
```

```text output
The built-in colors for text have the contrast that WCAG 2.2 asks for: 4.5 in each color scheme, and 7 with more contrast.
pass
```
