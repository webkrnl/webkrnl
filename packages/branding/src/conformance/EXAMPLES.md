# Examples: `@webkrnl/branding/conformance`

`runBrandingConformance` checks a build or a fork of `@webkrnl/branding` against the rules `BRD` of `docs/CONFORMANCE.md`: Translation and the Design System.

## Check a fork of Branding before a release

<!-- example id="branding/conformance-fork" runtime="any" -->

A team changed the message format in its fork of `@webkrnl/branding`. Before the release, it runs all the rules and stops when a rule of the level `must` fails.

```ts file=main.ts
import { runBrandingConformance } from '@webkrnl/branding/conformance';

const report = await runBrandingConformance();
for (const result of report.results) {
  if (result.outcome === 'fail') console.error(`${result.id}: ${result.detail}`);
}
console.log(`suite: ${report.suite}`);
console.log(`rules: ${report.results.length}`);
console.log(`passed: ${report.passed}`);
```

```text output
suite: branding
rules: 26
passed: true
```

## Show that the pages work offline

<!-- example id="branding/conformance-offline" runtime="any" -->

A travel application must show its texts on a plane. The team shows the rules for this, and that the build passes them.

```ts file=main.ts
import { runBrandingConformance } from '@webkrnl/branding/conformance';

const { results } = await runBrandingConformance({ only: ['BRD-11', 'BRD-16'] });
for (const { id, outcome, title } of results) console.log(`${id} ${outcome}: ${title}`);
```

```text output
BRD-11 pass: With Storage, a catalog of the server serves at once after a reload, also offline. Translation asks the server with the ETag, and a new version replaces the old one. A damaged one is loaded again.
BRD-16 pass: When the platform is online again, Translation loads the catalogs that failed, and asks the server about the stored ones that it could not check.
```
