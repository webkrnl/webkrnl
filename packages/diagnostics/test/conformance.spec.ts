/**
 * The conformance suite of `@webkrnl/diagnostics`: Diagnostics passes its own rules, and
 * each feature passes the rules of any unit.
 */

import type { ISubsystemDefinition } from '@webkrnl/core';
import { runUnitConformance, type IConformanceReport } from '@webkrnl/core/conformance';
import { createSecurity } from '@webkrnl/security';
import { describe, expect, it } from 'vitest';

import { createAnalytics, createDiagnostics, createLogger, type ILoggerControl } from '../src';
import { DIAGNOSTICS_CONFORMANCE_SUITE, runDiagnosticsConformance } from '../src/conformance';

const withOutcome = (report: IConformanceReport, outcome: 'fail' | 'skip') =>
  report.results.filter((r) => r.outcome === outcome).map((r) => `${r.id}: ${r.detail}`);

describe('runDiagnosticsConformance', () => {
  it('passes every rule', async () => {
    const report = await runDiagnosticsConformance();
    expect(withOutcome(report, 'fail')).toEqual([]);
    expect(withOutcome(report, 'skip')).toEqual([
      'DGN-21: This runtime has no page that can hide.',
    ]);
    expect(report.results).toHaveLength(29);
    expect(report.suite).toBe(DIAGNOSTICS_CONFORMANCE_SUITE);
  }, 30_000);
});

describe('the features of Diagnostics pass the rules of any unit', () => {
  const analytics = { send: async () => {} };
  const security = createSecurity({ crypto: false }) as unknown as ISubsystemDefinition;
  it.each<[string, () => unknown]>([
    ['Logger', () => createLogger()],
    ['Analytics', () => createAnalytics(analytics)],
    ['Diagnostics, with its two features', () => createDiagnostics({ analytics })],
  ])('%s', async (_name, create) => {
    const report = await runUnitConformance(create() as ISubsystemDefinition, {
      with: [security],
    });
    expect(withOutcome(report, 'fail')).toEqual([]);
    expect(withOutcome(report, 'skip').map((line) => line.split(':')[0])).toEqual([
      'UNIT-10',
      'UNIT-11',
      'UNIT-12',
      'UNIT-13',
    ]);
  });

  it('Logger, with the sign-out rules', async () => {
    const report = await runUnitConformance(createLogger() as unknown as ISubsystemDefinition, {
      seed: (control) => void (control as ILoggerControl).commands.log('INFO', 'Opened order 42'),
      userData: ['entries'],
    });
    expect(withOutcome(report, 'fail')).toEqual([]);
    // The entries are in Storage. The persisted state has only the levels.
    expect(withOutcome(report, 'skip').map((line) => line.split(':')[0])).toEqual(['UNIT-13']);
  });
});
