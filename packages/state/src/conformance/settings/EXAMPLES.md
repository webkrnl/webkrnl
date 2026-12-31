# Examples: the conformance rules of Settings

The rules `STA-15` to `STA-23` check the values, their persistence, the other tabs, the server handlers, the sign-out and the grant of Consent.

## Check that the settings of a user do not reach the next user

<!-- example id="state/conformance-settings" runtime="any" -->

A shared computer in a library has many users. The team checks the rule that puts the settings of a user back to their defaults on sign-out.

```ts file=main.ts
import { runStateConformance } from '@webkrnl/state/conformance';

const { results } = await runStateConformance({ only: ['STA-22'] });
console.log(results[0].title);
console.log(results[0].outcome);
```

```text output
On sign-in the user settings come from the server, and on sign-out they go back to their defaults. The device settings stay.
pass
```
