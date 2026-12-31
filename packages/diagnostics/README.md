# <picture><source media="(prefers-color-scheme: dark)" srcset="../../brand/krnl-mark-dark.svg"><img src="../../brand/krnl-mark-light.svg" alt="" height="28"></picture> @webkrnl/diagnostics

> **Release (`1.0.0`).** Published to [npm](https://www.npmjs.com/package/@webkrnl/diagnostics), [JSR](https://jsr.io/@webkrnl/diagnostics) and [GitHub Packages](https://github.com/orgs/webkrnl/packages/npm/package/diagnostics). It replaces `@webkrnl/logger` and `@webkrnl/analytics`.

The **Diagnostics subsystem** of WebKrnl. Its id is `diagnostics`, and it has two features. Each feature is addressable: it has its own scope, and the kernel addresses it by its full id. No feature is centralized: each one can be disabled, and the whole subsystem can be unloaded.

| Feature   | Full id                 | What it does                                            |
| --------- | ----------------------- | ------------------------------------------------------- |
| Logger    | `diagnostics/logger`    | Logs and traces, buffered from the first moment of boot |
| Analytics | `diagnostics/analytics` | Consent-gated, sampled analytics, sent in batches       |

## Installation

```json
{
  "dependencies": {
    "@webkrnl/core": "1.0.0",
    "@webkrnl/diagnostics": "1.0.0"
  }
}
```

`@webkrnl/core` is a peer dependency.

## Usage

`@webkrnl/platform` builds Diagnostics with its option `diagnostics` (`{ logger, analytics }`), and sends the errors without a caller to the Logger. Without the platform:

```ts
import { Kernel } from '@webkrnl/core';
import { createDiagnostics } from '@webkrnl/diagnostics';

const kernel = new Kernel([createDiagnostics({ analytics: { endpoint: '/collect' } })]);
await kernel.start();
kernel.controls['diagnostics/logger']?.commands.log('INFO', 'Started');
```

| Option      | Default      | Purpose                                                               |
| ----------- | ------------ | --------------------------------------------------------------------- |
| `logger`    | the defaults | The options of the Logger, or `false` to leave it out.                |
| `analytics` | none         | The options of Analytics. Without them, Diagnostics has no Analytics. |
| `features`  | none         | More features from the application.                                   |

The sections below are the documents of each feature.

## Conformance (`@webkrnl/diagnostics/conformance`)

`runDiagnosticsConformance(options?)` checks Diagnostics against the rules `DGN-01` to `DGN-29` of [`docs/CONFORMANCE.md`](../../docs/CONFORMANCE.md#diagnostics-dgn). A team that keeps a fork or a build of its own runs it before a release. It needs no server, and it returns one result for each rule id:

```ts
import { runDiagnosticsConformance } from '@webkrnl/diagnostics/conformance';

const report = await runDiagnosticsConformance();
console.log(
  report.passed,
  report.results.filter((result) => result.outcome === 'fail'),
);
```

`DGN-21` needs a page that can hide, so it reports `skip` in Node. In a browser, run the suite in a page of its own.

## Logger (`diagnostics/logger`)

The **Logger** subsystem (id `logger`, featurized, Tab scope). It keeps:

- **log entries**: level-filtered (globally and per subsystem), with their context **sanitized** so secrets never reach the log.
- **packet trails**: every packet the Queue settles and every broadcast the Notification Center fans out, with its full fingerprint trail.

and joins both by **`traceId`**, so one call shows everything that happened for one user action. It has no required dependency: it runs from the start of boot and follows the Queue and the Notification Center as they come and go. When Storage runs, entries of level `INFO` and higher are also kept in the collection `logger.entries`, and `history()` reads them, also from earlier sessions. You can bind your own **sink** too. Until one is bound, entries are buffered.

The Logger also logs **the reports of the browser**: violations of the Content Security Policy (CSP), deprecated APIs, interventions and others. They are entries of the subsystem `browser`, one for each different report, and no URL keeps its query. `browserReports: { types, maxReports }` changes this, and `browserReports: false` turns it off.

```ts
logger.commands.query({ subsystems: ['browser'] }); // for example 'CSP (img-src) blocked https://ads.example/a.png'
logger.commands.setLevel('ERROR', 'browser'); // only the blocked actions
```

### Entry points

| Import                 | Contents                                                                                                              |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `@webkrnl/diagnostics` | `createLogger`, `formatEntry`, `LEVEL_RANK`, `LOGGER_ID`, `sanitize`, `DEFAULT_SENSITIVE_PATTERNS`, `REDACTED`, types |

### Usage

```ts
import { createDiagnostics } from '@webkrnl/diagnostics';
import { createSecurity } from '@webkrnl/security';
import { createState } from '@webkrnl/state';
import { createTransport } from '@webkrnl/transport';

const transport = createTransport(); // the Queue and the Notification Center, which the Logger follows
const kernel = new Kernel(
  [
    createState(),
    transport.subsystem,
    createSecurity(), // Settings needs Consent: `security/consent`
    createDiagnostics(),
    ...subsystems,
  ],
  { router: transport.router, persistence },
);
```

A subsystem logs through an optional dependency, so it also runs without a Logger:

```ts
import type { ILoggerControl } from '@webkrnl/diagnostics';

defineSubsystem({
  id: 'storage',
  requires: [{ target: 'diagnostics/logger', kind: 'optional' }],
  init(ctx) {
    const logger = ctx.dependency<ILoggerControl>('diagnostics/logger');
    logger?.commands.log('WARN', 'Quota low', {
      subsystemId: ctx.id,
      componentId: 'idb',
      context: { used, available },
    });
  },
  // ...
});
```

Reading the log:

```ts
const { commands, views } = kernel.unit<ILoggerControl>('diagnostics/logger').control!;

commands.query({ levels: ['ERROR', 'FATAL'], limit: 20 });
commands.trace(traceId); // { records: [trails], entries: [log entries] }
commands.export('text', { since: Date.now() - 600_000 }); // a diagnostic bundle
views.entries.subscribe(() => render(views.entries.getSnapshot()));
```

Thresholds are persisted:

```ts
commands.setLevel('WARN'); // everyone
commands.setLevel('DEBUG', 'state/sync'); // except Sync
commands.resetLevel('state/sync');
```

### Behaviour

| Situation                                               | Result                                                                                                                                                                                         |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign-out, or another user signs in                      | The entries and the traces are wiped, in memory, in the buffers and in Storage                                                                                                                 |
| A sign-out while Storage does not run                   | The stored entries are wiped when Storage comes back, before the next entry is stored                                                                                                          |
| The Logger is off                                       | `log` returns `null` and `isEnabled` returns `false`. The entries in memory stay                                                                                                               |
| An entry below the threshold                            | Not kept. `log` returns `null`. Check `isEnabled` before costly context.                                                                                                                       |
| A context key containing a sensitive pattern            | Its value becomes `'[REDACTED]'`, at any depth                                                                                                                                                 |
| A context value that cannot be cloned                   | Described: errors as `{ name, message }`, functions by name only (`'[Function retry]'`), never by source, ... A value that throws when it is read becomes `'[Unreadable]'`. `log` never throws |
| The Queue settles a packet                              | A `packet` trace record. `failed` and `dead-lettered` also log an ERROR, `rejected` a WARN                                                                                                     |
| The Notification Center fans out a broadcast            | A `broadcast` trace record. Each failed delivery logs a WARN                                                                                                                                   |
| The Queue or Notification Center stops, then runs again | The Logger stops observing it, then observes it again                                                                                                                                          |
| The ring is full                                        | The oldest entry is evicted. `state.dropped` counts them                                                                                                                                       |
| No sink is bound                                        | Entries are buffered (`sinkCapacity`), and written in order on `bindSink`                                                                                                                      |
| The sink throws or rejects                              | Reported to the kernel's `onError`. Logging carries on                                                                                                                                         |
| Storage runs                                            | Entries at or above `persist.minLevel` are stored. `history()` reads them                                                                                                                      |
| Storage refuses an entry                                | Reported to the kernel's `onError`. The next entries are stored                                                                                                                                |
| Storage does not run                                    | Stored entries are buffered (`sinkCapacity`). `history()` returns the entries in memory                                                                                                        |

### Options

| Option         | Default                                  | Purpose                                                |
| -------------- | ---------------------------------------- | ------------------------------------------------------ |
| `minLevel`     | `INFO`                                   | The threshold until `setLevel` changes it (persisted). |
| `maxEntries`   | `1000`                                   | Entries kept.                                          |
| `maxTraces`    | `200`                                    | Trace records kept.                                    |
| `sinkCapacity` | `500`                                    | Entries buffered until a sink is bound.                |
| `persist`      | `{ maxEntries: 1000, minLevel: 'INFO' }` | Entries kept in Storage, or `false`.                   |
| `console`      | `false`                                  | Mirror entries at or above this level to the console.  |
| `sanitize`     | default patterns, depth 6                | Extra sensitive patterns, or a different depth.        |
| `sessionId`    | `crypto.randomUUID()`                    | Identifies this run in every entry.                    |
| `now`          | the kernel clock (`ctx.now()`)           | Clock. Deprecated: give `now` to the kernel.           |

### Testing

```bash
pnpm exec vitest run --project node packages/diagnostics
```

## Analytics (`diagnostics/analytics`)

The **Analytics** subsystem (id `analytics`, featurized, Tab scope, requires Consent). It collects metrics and usage events, and sends them in batches. It is the sink of the platform: units report to it, and no unit depends on it.

- **Consent first**: nothing is collected without the `analytics` grant of Consent. A revoke deletes the buffer and every waiting batch.
- **Sampling by session**: `sampleRate` is decided once for each session, so a sampled session is complete.
- **Metrics**: counters, gauges, histograms (with count, sum, min, max, p50, p90, p99) and events.
- **Batches**: they go out when `batchSize` events wait, every `flushIntervalMs`, or on `flush()`. Each batch has an id, sent as `Idempotency-Key`, so a batch sent twice counts once.
- **Offline**: a batch that cannot go out waits in the outbox (in Storage, `analytics.outbox`, when Storage runs), and goes out when the platform is online.
- **When the page hides**: the last batches go with `navigator.sendBeacon`.
- **The data saver**: with `dataSaver` or a `bandwidthMode` that is not `FULL` (Settings), batches go out only when full or when the page hides.
- **The profiler** (`createProfiler`, off by default): shows which functions use the time on the devices of the users.

It runs on the main thread, and not in a worker. The beacon in `pagehide` must build its payload at once, and the work is small.

### Entry points

| Import                 | Contents                                                                  |
| ---------------------- | ------------------------------------------------------------------------- |
| `@webkrnl/diagnostics` | `createAnalytics`, `summarize`, `ANALYTICS_ID`, `ANALYTICS_OUTBOX`, types |

### Usage

```ts
import { createDiagnostics, type IAnalyticsControl } from '@webkrnl/diagnostics';
import { createSecurity } from '@webkrnl/security';
import { createState } from '@webkrnl/state';
import { createTransport } from '@webkrnl/transport';

const transport = createTransport();
const kernel = new Kernel(
  [
    createState({ storage: { keys } }),
    transport.subsystem,
    createSecurity(), // Analytics needs Consent: `security/consent`
    createDiagnostics({ analytics: { endpoint: '/t/batch', sampleRate: 0.25 } }),
  ],
  { router: transport.router },
);
await kernel.start();

const analytics = kernel.unit<IAnalyticsControl>('diagnostics/analytics').control!;
analytics.commands.increment('page.view');
analytics.commands.histogram('route.ms', duration);
analytics.commands.track('purchase', { plan: 'pro' });
```

The server gets `POST /t/batch` with an `Idempotency-Key` header and a JSON `IAnalyticsBatch`:

```json
{
  "id": "6f1c…",
  "sessionId": "0b8f…",
  "createdAt": 1767225600000,
  "counters": { "page.view": 3 },
  "gauges": { "cart.size": 4 },
  "histograms": {
    "route.ms": { "count": 4, "sum": 595, "min": 80, "max": 300, "p50": 95, "p90": 300, "p99": 300 }
  },
  "events": [{ "name": "purchase", "properties": { "plan": "pro" }, "timestamp": 1767225599000 }]
}
```

A beacon has the same body. Drop a batch whose id you have seen.

### The profiler

```ts
import { createDiagnostics, createProfiler, type IProfilerControl } from '@webkrnl/diagnostics';

createDiagnostics({
  analytics: { endpoint: '/telemetry', features: [createProfiler({ sampleRate: 0.1 })] },
});

const profiler = kernel.unit<IProfilerControl>('diagnostics/analytics/profiler').control!;
const totals = await profiler.commands.profile('totals', () => calculateTotals(rows));
```

The work always runs, and gives its own result or error. The result of the profile goes to your endpoint as the event `profile`, with the functions that used the most time.

- The page needs the header `Document-Policy: js-profiling`. Without it, the profiler reports `ProfilerBlockedError` one time.
- Only Chrome and Edge have a profiler. In the other browsers, the work runs without a profile.
- A profile has a cost. Use `sampleRate`, and measure one part of the work, not the whole page.
- The names and the lines are those of the script that the browser runs. For a minified script, use your source map on the server.

### Behaviour

| Situation                                                    | Result                                                                                               |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| No `analytics` grant (undecided, or revoked)                 | Recording does nothing. `collecting: false`                                                          |
| The session is not in the sample                             | Recording does nothing for the whole session                                                         |
| The user said "no" while Analytics or Storage was off        | The buffer and the outbox are deleted at the next start, or when Storage comes back                  |
| The grant is revoked                                         | The buffer and the outbox (memory and Storage) are deleted                                           |
| `batchSize` events wait, the interval passes, or `flush()`   | The buffer becomes a batch in the outbox, and the outbox is sent in order                            |
| A send fails                                                 | The batch stays (`lastError`). The next flush sends the same batch, with the same id                 |
| The endpoint refuses a batch (`4xx`, not 408, 425 or 429)    | The batch is dropped (`dropped`) and reported. The next one goes out                                 |
| A send without Network gets no answer in `sendTimeoutMs`     | As a send that fails                                                                                 |
| A property that JSON cannot hold (a function, a `bigint`)    | Described as text, as in the Logger. Nothing is redacted                                             |
| A metric that is not a finite number                         | Reported (`AnalyticsValueError`), and left out                                                       |
| Analytics stops (`disable`)                                  | The buffer becomes a batch in Storage, and goes out after the next start. Without Storage it is lost |
| Offline (Device, or `navigator.onLine`)                      | Batches wait. They go out when the platform is online                                                |
| The outbox has `maxStored` batches                           | The oldest is dropped (`dropped`)                                                                    |
| A reload with Storage                                        | Waiting batches come back, and go out with the grant                                                 |
| The page hides (`pagehide`, or `visibilitychange` to hidden) | Each batch goes with `sendBeacon` to `endpoint`. With only `send`, the outbox is sent the usual way  |
| Data saver on, or `bandwidthMode` not `FULL`                 | No interval: batches go out when full or when the page hides                                         |
| Sign-out, or another user signs in                           | The buffer and the outbox are deleted, and a new session (and sample) starts                         |

### Options

| Option                    | Default                                                    | Purpose                                                                                |
| ------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `endpoint`                | none                                                       | The URL that receives batches (`POST`, and beacons).                                   |
| `send(batch)`             | none                                                       | Sends a batch another way, for example a vendor SDK. `endpoint` or `send` is required. |
| `batchSize`               | `50`                                                       | Events that make a batch go out.                                                       |
| `flushIntervalMs`         | `30000`                                                    | The time between batches.                                                              |
| `sampleRate`              | `1`                                                        | The part of sessions that collect (0 to 1).                                            |
| `maxStored`               | `100`                                                      | Batches that wait to be sent.                                                          |
| `maxHistogramValues`      | `1000`                                                     | Values of one histogram in one batch.                                                  |
| `sendTimeoutMs`           | `30000`                                                    | The longest time for one send without Network.                                         |
| `now`, `random`, `beacon` | the kernel clock and random source, `navigator.sendBeacon` | For tests. `now` and `random` are deprecated: give them to the kernel.                 |

### Testing

```bash
pnpm exec vitest run --project node packages/diagnostics
```
