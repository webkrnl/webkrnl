# Examples: the conformance rules of Translation

The rules `BRD-01` to `BRD-16` check the locale chain, the message format and the safety of the parameters. They also check the sources of the catalogs and the work offline.

## Check that the name of a user cannot add HTML

<!-- example id="branding/conformance-translation" runtime="any" -->

A forum shows the names of its users in translated messages. The team checks that a name with a script in it stays a text.

```ts file=main.ts
import { runBrandingConformance } from '@webkrnl/branding/conformance';

const { results } = await runBrandingConformance({ only: ['BRD-06'] });
console.log(results[0].title);
console.log(results[0].outcome);
```

```text output
The text of a parameter is escaped for HTML, unless escapeParams is false. The text of the catalog is not escaped.
pass
```
