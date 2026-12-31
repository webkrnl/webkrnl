# Examples: the conformance rules of Auth

The rules `SEC-23` to `SEC-42` check the login, the session, its refresh, the sign-out and the other tabs. They also check the requests of Network, the permissions and the elevations.

## Check that a sign-out is final

<!-- example id="security/conformance-auth" runtime="any" -->

A bank has a slow server. A user signs out while the server still answers a refresh. The team checks the rule that this late answer does not sign the user in again.

```ts file=main.ts
import { runSecurityConformance } from '@webkrnl/security/conformance';

const { results } = await runSecurityConformance({ only: ['SEC-33'] });
console.log(results[0].title);
console.log(results[0].outcome);
```

```text output
An answer to a refresh that comes after a sign-out or after a new login does not change the session.
pass
```
