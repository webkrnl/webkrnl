# Examples: `@webkrnl/security/conformance`

The suite that checks Crypto, Consent and Auth against the rules `SEC` of `docs/CONFORMANCE.md`. A team that keeps a fork of `@webkrnl/security` runs it before a release. The suite returns a report with one result for each rule id.

## Check a fork of Security before a release

<!-- example id="security/conformance-fork" runtime="any" -->

A team changed the refresh of the session in its fork of `@webkrnl/security`. Before the release, it runs all the rules and stops when a rule of the level `must` fails.

```ts file=main.ts
import { runSecurityConformance } from '@webkrnl/security/conformance';

const report = await runSecurityConformance();
for (const result of report.results) {
  if (result.outcome === 'fail') console.error(`${result.id}: ${result.detail}`);
}
console.log(`suite: ${report.suite}`);
console.log(`rules: ${report.results.length}`);
console.log(`passed: ${report.passed}`);
```

```text output
suite: security
rules: 44
passed: true
```

## Keep the report for a security review

<!-- example id="security/conformance-review" runtime="any" -->

An auditor asks what the platform does with tokens. The team runs the two rules about tokens and gives the auditor the text of each rule with its result.

```ts file=main.ts
import { runSecurityConformance } from '@webkrnl/security/conformance';

const { results } = await runSecurityConformance({ only: ['SEC-24', 'SEC-37'] });
for (const { id, level, title, outcome } of results)
  console.log(`${id} (${level}) ${outcome}: ${title}`);
```

```text output
SEC-24 (must) pass: No token is in the view of Auth or in a packet.
SEC-37 (must) pass: Network sends the access token only to the protected origins, and only while a user is signed in.
```
