# Examples: the conformance rules of Storage

The rules `STA-24` to `STA-37` check the collections, the batches, the time to live, the migrations and the encryption. They also check the indexes, the broadcasts, the key check and the quota.

## Check the batches and the migrations

<!-- example id="state/conformance-storage" runtime="any" -->

An application moves its orders to a new version of their collection. Before that, the team checks that a batch is atomic and that a read runs the migrations.

```ts file=main.ts
import { runStateConformance } from '@webkrnl/state/conformance';

const report = await runStateConformance({ only: ['STA-28', 'STA-30'] });
for (const { id, outcome, title } of report.results) console.log(`${id} ${outcome}: ${title}`);
```

```text output
STA-28 pass: A batch writes all of its operations or none of them.
STA-30 pass: A read of an old entry runs its migrations, and stores the result.
```
