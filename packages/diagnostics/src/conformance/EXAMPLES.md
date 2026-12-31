# Examples: `@webkrnl/diagnostics/conformance`

`runDiagnosticsConformance` checks a build or a fork of `@webkrnl/diagnostics` against the rules `DGN` of `docs/CONFORMANCE.md`: the Logger and Analytics.

## Check a fork of Diagnostics before a release

<!-- example id="diagnostics/conformance-fork" runtime="any" -->

A team changed the batches of Analytics in its fork of `@webkrnl/diagnostics`. Before the release, it runs all the rules and stops when a rule of the level `must` fails.

```ts file=main.ts
import { runDiagnosticsConformance } from '@webkrnl/diagnostics/conformance';

const report = await runDiagnosticsConformance();
for (const result of report.results) {
  if (result.outcome === 'fail') console.error(`${result.id}: ${result.detail}`);
}
console.log(`suite: ${report.suite}`);
console.log(`rules: ${report.results.length}`);
console.log(`passed: ${report.passed}`);
```

```text output
suite: diagnostics
rules: 29
passed: true
```

## Show the privacy rules to an auditor

<!-- example id="diagnostics/conformance-privacy" runtime="any" -->

An auditor asks what the application does with the data of a user who says "no", and of a user who signs out. The team shows the rules, and that the build passes them.

```ts file=main.ts
import { runDiagnosticsConformance } from '@webkrnl/diagnostics/conformance';

const { results } = await runDiagnosticsConformance({ only: ['DGN-09', 'DGN-11', 'DGN-12'] });
for (const { id, outcome, title } of results) console.log(`${id} ${outcome}: ${title}`);
```

```text output
DGN-09 pass: A sign-out wipes the entries and the traces, in memory, in the buffers and in Storage. An entry from before the sign-out does not come back later.
DGN-11 pass: Analytics collects nothing and sends nothing without the analytics grant of Consent.
DGN-12 pass: A revoke deletes the buffer and the waiting batches, in memory and in Storage, also when Analytics or Storage is off at that time. A later grant does not send them.
```
