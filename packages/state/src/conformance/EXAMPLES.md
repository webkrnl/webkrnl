# Examples: `@webkrnl/state/conformance`

The suite that checks Device, Settings, Storage and Sync against the rules `STA` of `docs/CONFORMANCE.md`. A team that keeps a fork of `@webkrnl/state` runs it before a release. The suite returns a report with one result for each rule id.

## Check a fork of State before a release

<!-- example id="state/conformance-fork" runtime="any" -->

A team changed the outbox in its fork of `@webkrnl/state`. Before the release, it runs all the rules and stops when a rule of the level `must` fails.

```ts file=main.ts
import { runStateConformance } from '@webkrnl/state/conformance';

const report = await runStateConformance();
for (const result of report.results) {
  if (result.outcome === 'fail') console.error(`${result.id}: ${result.detail}`);
}
console.log(`suite: ${report.suite}`);
console.log(`rules: ${report.results.length}`);
console.log(`passed: ${report.passed}`);
```

```text output
suite: state
rules: 52
passed: true
```

## Check one storage backend

<!-- example id="state/conformance-backend" runtime="any" -->

An application runs in a private window, where Storage uses the memory backend. The team checks which rules this backend cannot meet: the suite skips the rules that need data after a restart.

```ts file=main.ts
import { runStateConformance } from '@webkrnl/state/conformance';

const report = await runStateConformance({ storage: { backends: ['memory'] } });
for (const { id, title } of report.results.filter((r) => r.outcome === 'skip')) {
  console.log(`${id} ${title}`);
}
console.log(`passed: ${report.passed}`);
```

```text output
STA-26 With a persistent backend, the entries come back after a restart.
STA-32 Nobody reads an encrypted entry without the keys.
STA-47 With a persistent Storage, the outbox comes back after a restart.
STA-48 Two tabs with one outbox push each change one time.
passed: true
```
