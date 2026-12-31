# Examples: the conformance rules of Crypto

The rules `SEC-01` to `SEC-13` check the encryption, the tags, the signatures, the keys and their sources. They also check what a tab does when another tab changes the keys.

## Check that two devices can read the same data

<!-- example id="security/conformance-crypto" runtime="any" -->

A clinic gives each tablet the same key material, so that one tablet reads the notes of another one. The team checks the rule about injected keys.

```ts file=main.ts
import { runSecurityConformance } from '@webkrnl/security/conformance';

const { results } = await runSecurityConformance({ only: ['SEC-10'] });
console.log(results[0].title);
console.log(results[0].outcome);
```

```text output
The same key material gives the same keys on each device, and previousEncrypt reads the data of an older key.
pass
```
