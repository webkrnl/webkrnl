# Examples: the conformance rules of the hub

The rules `TRN-20` to `TRN-24` check the broadcasts between the tabs, the connection to the hub, and the policy of the hub page.

## Check who can embed the hub page

<!-- example id="transport/conformance-hub" runtime="any" -->

A company hosts the hub page for its shops on several subdomains. The security team checks that no other site can connect to it.

```ts file=main.ts
import { runTransportConformance } from '@webkrnl/transport/conformance';

const { results } = await runTransportConformance({ only: ['TRN-24'] });
console.log(results[0].title);
console.log(results[0].outcome);
```

```text output
The hub page lets in only the allowed origins, and its policy allows only its own script and these parents.
pass
```
