# Examples: the conformance rules of Analytics

The rules `DGN-11` to `DGN-25` check the consent, the sample, the batches, the retries, Storage, the page that hides and the sign-out.

## Check that one refused batch does not stop the others

<!-- example id="diagnostics/conformance-analytics" runtime="any" -->

The analytics server of a news site refuses batches that are too large. The team checks that the next batches still go out.

```ts file=main.ts
import { runDiagnosticsConformance } from '@webkrnl/diagnostics/conformance';

const { results } = await runDiagnosticsConformance({ only: ['DGN-17'] });
console.log(results[0].title);
console.log(results[0].outcome);
```

```text output
A batch that the server refuses for good does not stop the next ones. It is dropped, counted and reported.
pass
```
