# Examples: the conformance rules of Network

The rules `TRN-25` to `TRN-34` check the requests, the retries, the time limit, the cache, the circuit breaker and the sign-out.

## Check that a payment is not sent two times

<!-- example id="transport/conformance-network" runtime="any" -->

A web shop sends payments with `POST`. The team checks that Network tries a request again only when this is safe.

```ts file=main.ts
import { runTransportConformance } from '@webkrnl/transport/conformance';

const { results } = await runTransportConformance({ only: ['TRN-26'] });
console.log(results[0].title);
console.log(results[0].outcome);
```

```text output
Network tries again only when it is safe: a GET, or a request with an idempotencyKey. It waits as long as Retry-After says.
pass
```
