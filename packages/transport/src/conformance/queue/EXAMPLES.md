# Examples: the conformance rules of the Queue

The rules `TRN-01` to `TRN-13` check the answers, the order, the retries, the limits and the dead letters.

## Check that the steps of one order stay in order

<!-- example id="transport/conformance-queue" runtime="any" -->

A web shop sends each change of a cart with the id of the cart as the `orderingKey`. The team checks the rule about this order.

```ts file=main.ts
import { runTransportConformance } from '@webkrnl/transport/conformance';

const { results } = await runTransportConformance({ only: ['TRN-03'] });
console.log(results[0].title);
console.log(results[0].outcome);
```

```text output
Packets with the same orderingKey arrive one at a time, in the order of arrival, also when their importance is different.
pass
```
