/**
 * The browser reports in the Logger.
 */
import { createTestPlatform } from '@webkrnl/core/testing';
import { describe, expect, it, vi } from 'vitest';

import {
  BROWSER_REPORT_TYPES,
  LOGGER_ID,
  createLogger,
  type IBrowserReport,
  type IBrowserReportOptions,
  type ILoggerControl,
  type TBrowserReportSource,
} from '../../src/logger';
import { createBrowserReports } from '../../src/logger/logger.io';
import { cleanUrl, describeReport } from '../../src/logger/reports';

const report = (type: string, body: IBrowserReport['body'] = {}): IBrowserReport => ({
  type,
  url: 'https://app.example/cart?step=2',
  body,
});

describe('cleanUrl', () => {
  it.each([
    ['https://ada:pw@api.example:443/me?token=1#top', 'https://api.example/me'],
    ['data:text/html,secret', 'data:'],
    ['blob:https://app.example/1234', 'blob:'],
    ['inline', 'inline'],
    ['', ''],
  ])('%s', (value, expected) => expect(cleanUrl(value)).toBe(expected));
});

describe('describeReport', () => {
  it.each([
    [
      report('csp-violation', {
        effectiveDirective: 'script-src',
        blockedURL: 'inline',
        disposition: 'enforce',
      }),
      'ERROR',
      'CSP (script-src) blocked inline',
    ],
    [
      report('csp-violation', {
        effectiveDirective: 'script-src',
        blockedURL: 'eval',
        disposition: 'report',
      }),
      'WARN',
      'CSP (script-src) would block eval',
    ],
    [
      report('permissions-policy-violation', { featureId: 'camera', disposition: 'enforce' }),
      'ERROR',
      'Permissions policy (camera) blocked a feature',
    ],
    [
      report('integrity-violation', {
        destination: 'script',
        blockedURL: 'https://cdn.example/a.js?v=1',
      }),
      'ERROR',
      'Integrity policy (script) blocked https://cdn.example/a.js',
    ],
    [
      report('integrity-violation', { destination: 'script', reportOnly: true }),
      'WARN',
      'Integrity policy (script) would block a resource',
    ],
    [
      report('coep', {
        destination: 'image',
        blockedURL: 'https://cdn.example/a.png',
        disposition: 'enforce',
      }),
      'ERROR',
      'COEP (image) blocked https://cdn.example/a.png',
    ],
    [
      report('deprecation', { id: 'OldApi', message: 'OldApi goes away.' }),
      'WARN',
      'Deprecated: OldApi goes away.',
    ],
    [report('intervention', { id: 'HeavyAd' }), 'WARN', 'Intervention: HeavyAd'],
    [report('new-type', { message: 'Hello.' }), 'WARN', 'Browser report new-type: Hello.'],
    [report('constructor'), 'WARN', 'Browser report constructor'],
  ])('%j', (value, level, message) => {
    expect(describeReport(value)).toMatchObject({ level, message });
  });

  it('keeps only the details that the browser gave', () => {
    const body = {
      id: 'OldApi',
      sourceFile: 'https://app.example/a.js?v=1',
      lineNumber: 0,
      columnNumber: 7,
      sample: 'alert(1)',
    };
    expect(describeReport(report('deprecation', body))!.context).toEqual({
      page: 'https://app.example/cart',
      rule: 'OldApi',
      source: 'https://app.example/a.js',
      column: 7,
    });
  });

  it('leaves out what a browser extension caused', () => {
    expect(
      describeReport(report('csp-violation', { blockedURL: 'chrome-extension://abc/x.js' })),
    ).toBeNull();
    expect(
      describeReport(report('deprecation', { sourceFile: 'moz-extension://abc/x.js' })),
    ).toBeNull();
  });
});

describe('The Logger', () => {
  async function setup(browserReports: IBrowserReportOptions | false) {
    const platform = createTestPlatform([createLogger({ browserReports })]);
    await platform.start();
    return { platform, logger: platform.unit<ILoggerControl>(LOGGER_ID).control! };
  }

  it('asks for the earlier reports only at the first start, and does not repeat an entry', async () => {
    const calls: Parameters<TBrowserReportSource>[1][] = [];
    const stop = vi.fn();
    let send: (value: IBrowserReport) => void = () => {};
    const { platform, logger } = await setup({
      source: (onReport, options) => {
        calls.push(options);
        send = onReport;
        return stop;
      },
    });
    send(report('deprecation', { id: 'OldApi' }));
    await platform.unit(LOGGER_ID).disable();
    expect(stop).toHaveBeenCalledOnce();
    await platform.unit(LOGGER_ID).enable();
    send(report('deprecation', { id: 'OldApi' }));
    expect(calls).toEqual([
      { types: BROWSER_REPORT_TYPES, buffered: true },
      { types: BROWSER_REPORT_TYPES, buffered: false },
    ]);
    expect(logger.commands.query({ subsystems: ['browser'] })).toHaveLength(1);
    await platform.stop();
  });

  it('follows the level of the subsystem browser', async () => {
    let send: (value: IBrowserReport) => void = () => {};
    const { platform, logger } = await setup({
      source: (onReport) => ((send = onReport), () => {}),
    });
    logger.commands.setLevel('ERROR', 'browser');
    send(report('deprecation', { id: 'OldApi' }));
    expect(logger.commands.query()).toEqual([]);
    await platform.stop();
  });

  it('does not touch the browser with browserReports: false', async () => {
    const observer = vi.fn();
    vi.stubGlobal('ReportingObserver', observer);
    const { platform } = await setup(false);
    await platform.stop();
    vi.unstubAllGlobals();
    expect(observer).not.toHaveBeenCalled();
  });
});

describe('createBrowserReports', () => {
  it('gives nothing without the browser APIs', () => {
    const stop = createBrowserReports({} as typeof globalThis)(() => {}, {
      types: BROWSER_REPORT_TYPES,
      buffered: true,
    });
    expect(stop).not.toThrow();
  });

  it('takes a report without a body from the observer, and disconnects', () => {
    const disconnect = vi.fn();
    const got: IBrowserReport[] = [];
    class FakeObserver {
      disconnect = disconnect;
      constructor(private readonly callback: (reports: unknown[]) => void) {}
      observe() {
        this.callback([{ type: 'deprecation', url: 'https://app.example/', body: null }]);
      }
    }
    const scope = { ReportingObserver: FakeObserver } as unknown as typeof globalThis;
    const stop = createBrowserReports(scope)((r) => got.push(r), {
      types: ['deprecation'],
      buffered: true,
    });
    expect(describeReport(got[0]!)!.message).toBe('Deprecated: a feature');
    stop();
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it('listens to the CSP event only when its type is asked for, and stops', () => {
    const page = new EventTarget();
    const got: IBrowserReport[] = [];
    const source = createBrowserReports(page as unknown as typeof globalThis);
    const violation = Object.assign(new Event('securitypolicyviolation'), {
      documentURI: 'https://app.example/',
      blockedURI: 'inline',
      effectiveDirective: 'script-src',
      disposition: 'enforce',
    });
    source((r) => got.push(r), { types: ['deprecation'], buffered: false });
    page.dispatchEvent(violation);
    expect(got).toEqual([]);
    const stop = source((r) => got.push(r), { types: ['csp-violation'], buffered: false });
    page.dispatchEvent(violation);
    stop();
    page.dispatchEvent(violation);
    expect(got).toHaveLength(1);
    expect(describeReport(got[0]!)!.message).toBe('CSP (script-src) blocked inline');
  });
});
