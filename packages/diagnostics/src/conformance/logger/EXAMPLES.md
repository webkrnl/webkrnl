# Examples: the conformance rules of the Logger

The rules `DGN-01` to `DGN-10`, `DGN-26` and `DGN-27` check the levels, the entries, the secrets in a context, the limits and the traces. They also check the sink, Storage, the sign-out and the reports of the browser.

## Check that a log line cannot break a payment

<!-- example id="diagnostics/conformance-logger" runtime="any" -->

A shop logs the state of a payment with each step. The team checks that no value in the context makes `log` throw, and that no secret is in the entry.

```ts file=main.ts
import { runDiagnosticsConformance } from '@webkrnl/diagnostics/conformance';

const { results } = await runDiagnosticsConformance({ only: ['DGN-03'] });
console.log(results[0].title);
console.log(results[0].outcome);
```

```text output
The context of an entry is a copy without secrets. No value in it makes log throw, and Storage can hold the copy.
pass
```
