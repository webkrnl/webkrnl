# Examples: the conformance rules of Consent

The rules `SEC-14` to `SEC-22`, `SEC-43` and `SEC-44` check the default answer, the decisions and the policy version. They also check the restart, the other tabs and the browser permissions.

## Check that nothing is allowed before a decision

<!-- example id="security/conformance-consent" runtime="any" -->

A shop shows its consent banner to a new visitor. The team checks the rule that no optional category has the grant before the visitor answers.

```ts file=main.ts
import { runSecurityConformance } from '@webkrnl/security/conformance';

const { results } = await runSecurityConformance({ only: ['SEC-14'] });
console.log(results[0].title);
console.log(results[0].outcome);
```

```text output
Without a decision only the category necessary has the grant, and nobody can revoke this one.
pass
```
