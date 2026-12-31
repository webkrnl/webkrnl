# Examples: `@webkrnl/transport/conformance`

Two suites check the rules `TRN` of `docs/CONFORMANCE.md`. `runTransportConformance` checks a build or a fork of `@webkrnl/transport`: the Queue, the Notification Center, the hub, Network and Realtime. `runConformance` checks a realtime server.

## Check a fork of Transport before a release

<!-- example id="transport/conformance-fork" runtime="any" -->

A team changed the retries of the Queue in its fork of `@webkrnl/transport`. Before the release, it runs all the rules and stops when a rule of the level `must` fails.

```ts file=main.ts
import { runTransportConformance } from '@webkrnl/transport/conformance';

const report = await runTransportConformance();
for (const result of report.results) {
  if (result.outcome === 'fail') console.error(`${result.id}: ${result.detail}`);
}
console.log(`suite: ${report.suite}`);
console.log(`rules: ${report.results.length}`);
console.log(`passed: ${report.passed}`);
```

```text output
suite: transport
rules: 42
passed: true
```

## See what a sign-out does to the data in transit

<!-- example id="transport/conformance-sign-out" runtime="any" -->

A hospital shares tablets between nurses. The team checks that a packet, a response or a broadcast of one nurse does not go out for the next one.

```ts file=main.ts
import { runTransportConformance } from '@webkrnl/transport/conformance';

const { results } = await runTransportConformance({ only: ['TRN-10', 'TRN-34', 'TRN-40'] });
for (const { id, outcome, title } of results) console.log(`${id} ${outcome}: ${title}`);
```

```text output
TRN-10 pass: A sign-out wipes the dead letters, in memory and in Storage. A packet from before the sign-out does not become one later.
TRN-34 pass: A sign-out aborts the requests of the user and wipes the cache, in memory and in Storage. An answer from before the sign-out is not stored after it.
TRN-40 pass: A sign-out wipes the outbox, in memory and in Storage, and the publishes that wait. Nothing of the user goes out later.
```
