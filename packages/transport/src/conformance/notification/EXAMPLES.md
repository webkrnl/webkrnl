# Examples: the conformance rules of the Notification Center

The rules `TRN-14` to `TRN-19` check who gets a broadcast, in which order, and what a failing subscriber does to the others.

## Check that one broken widget does not stop the others

<!-- example id="transport/conformance-notification" runtime="any" -->

A dashboard shows ten widgets that listen to the same event. One of them comes from a partner and can hang. The team checks that the others still get the event.

```ts file=main.ts
import { runTransportConformance } from '@webkrnl/transport/conformance';

const { results } = await runTransportConformance({ only: ['TRN-15'] });
console.log(results[0].title);
console.log(results[0].outcome);
```

```text output
A subscriber that throws, or that never answers, does not hold up the others. Its delivery is failed.
pass
```
