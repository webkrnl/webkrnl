# Examples: the browser reports of the Logger

The browser reports a violation of the Content Security Policy (CSP), a deprecated API and an intervention. The Logger makes one entry for each different report, with the subsystem `browser`.

## Send the blocked resources to your team

<!-- example id="diagnostics/logger-browser-reports" runtime="any" -->

A new CSP blocks an image of a partner. The sink gets one entry, also when the page asks for the image many times. The query of the URL is not in the entry. In an app, leave out `source`: then the Logger follows the real browser.

```ts file=main.ts
import { Kernel } from '@webkrnl/core';
import {
  LOGGER_ID,
  createLogger,
  type IBrowserReport,
  type ILoggerControl,
} from '@webkrnl/diagnostics';

// A stand-in for the browser, so the example can make a report.
let report: (value: IBrowserReport) => void = () => {};

const kernel = new Kernel([
  createLogger({
    browserReports: {
      source: (onReport) => {
        report = onReport;
        return () => {};
      },
    },
  }),
]);
await kernel.start();
const { commands } = kernel.unit<ILoggerControl>(LOGGER_ID).control!;
await commands.bindSink((entry) => {
  if (entry.subsystemId === 'browser') console.log('to the team:', entry.level, entry.message);
});

for (let i = 0; i < 3; i++) {
  report({
    type: 'csp-violation',
    url: 'https://shop.example/cart',
    body: {
      effectiveDirective: 'img-src',
      blockedURL: 'https://partner.example/logo.png?visitor=42',
      disposition: 'enforce',
    },
  });
}
console.log('entries:', commands.query({ subsystems: ['browser'] }).length);
await kernel.stop();
```

```text output
to the team: ERROR CSP (img-src) blocked https://partner.example/logo.png
entries: 1
```
