# Examples: the conformance rules of Device

The rules `STA-01` to `STA-14` and `STA-52` check the platform status, the admission of work, the environment, the memory and the battery. They also check the tab identity, the tab count and the reachability probe.

## Check the admission of work after a change

<!-- example id="state/conformance-device" runtime="any" -->

A team changed when the platform is busy. It runs the four rules of the status and the admission, and prints one line for each rule.

```ts file=main.ts
import { runStateConformance } from '@webkrnl/state/conformance';

const report = await runStateConformance({ only: ['STA-01', 'STA-02', 'STA-03', 'STA-04'] });
for (const { id, outcome } of report.results) console.log(`${id} ${outcome}`);
```

```text output
STA-01 pass
STA-02 pass
STA-03 pass
STA-04 pass
```
