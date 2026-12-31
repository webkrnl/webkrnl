# Examples: the conformance rules of Sync

The rules `STA-38` to `STA-51` check the outbox, the retries, the conflicts, the pull and the pauses. They also check two tabs with one outbox, the sign-out and the pending work.

## Check the retries of the outbox

<!-- example id="state/conformance-sync" runtime="any" -->

A courier works in areas with a bad connection. The team checks that a change keeps its id in each retry, so the server applies it one time.

```ts file=main.ts
import { runStateConformance } from '@webkrnl/state/conformance';

const report = await runStateConformance({ only: ['STA-39', 'STA-41'] });
for (const { id, outcome } of report.results) console.log(`${id} ${outcome}`);
console.log(`passed: ${report.passed}`);
```

```text output
STA-39 pass
STA-41 pass
passed: true
```
