# Examples: the conformance rules of Realtime

The rules `TRN-35` to `TRN-41` and `TRN-49` check the topics, the reconnection, the outbox of the Global broadcasts and the HTTP fallback.

## Check that a message from a tunnel arrives

<!-- example id="transport/conformance-realtime" runtime="any" -->

A driver sends a status in a tunnel, and closes the app before the connection is back. The team checks that the status goes out later.

```ts file=main.ts
import { runTransportConformance } from '@webkrnl/transport/conformance';

const { results } = await runTransportConformance({ only: ['TRN-39'] });
console.log(results[0].title);
console.log(results[0].outcome);
```

```text output
A Global broadcast without a connection waits in the outbox. With Storage it survives a restart, and goes out later.
pass
```
