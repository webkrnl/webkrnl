/**
 * The browser reports in the Logger, with a real CSP violation.
 */
import { createTestPlatform } from '@webkrnl/core/testing';
import { expect, it } from 'vitest';

import { LOGGER_ID, createLogger, type ILoggerControl } from '../../src/logger';

it('logs a real CSP violation one time, without the query of the URL', async () => {
  // The policy blocks only images of this one host, so the page of the test runner still works.
  const policy = document.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  policy.content = `img-src ${location.origin} data: blob:`;
  document.head.append(policy);
  const load = (path: string) => {
    const image = new Image();
    const settled = new Promise((resolve) => (image.onerror = image.onload = resolve));
    image.src = `https://blocked.test/${path}`;
    return settled;
  };

  const platform = createTestPlatform([createLogger()]);
  await platform.start();
  const { query } = platform.unit<ILoggerControl>(LOGGER_ID).control!.commands;
  const violations = () =>
    query({ subsystems: ['browser'], text: 'blocked.test' }).map((e) => `${e.level} ${e.message}`);

  await load('late.png?token=1');
  await expect
    .poll(violations)
    .toEqual(['ERROR CSP (img-src) blocked https://blocked.test/late.png']);
  await load('late.png?token=2');
  await load('other.png');
  await expect.poll(() => violations().length).toBe(2);
  // Both sources report each violation. The slower one must not add an entry.
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(violations()).toEqual([
    'ERROR CSP (img-src) blocked https://blocked.test/late.png',
    'ERROR CSP (img-src) blocked https://blocked.test/other.png',
  ]);
  await platform.stop();
});
