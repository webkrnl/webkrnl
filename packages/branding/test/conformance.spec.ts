/**
 * The conformance suite of `@webkrnl/branding`: Branding passes its own rules, and each
 * feature passes the rules of any unit.
 */

import type { ISubsystemDefinition } from '@webkrnl/core';
import { runUnitConformance, type IConformanceReport } from '@webkrnl/core/conformance';
import { describe, expect, it } from 'vitest';

import { createBranding, createDesignSystem, createTranslation } from '../src';
import { BRANDING_CONFORMANCE_SUITE, runBrandingConformance } from '../src/conformance';

const withOutcome = (report: IConformanceReport, outcome: 'fail' | 'skip') =>
  report.results.filter((r) => r.outcome === outcome).map((r) => `${r.id}: ${r.detail}`);

describe('runBrandingConformance', () => {
  it('passes every rule', async () => {
    const report = await runBrandingConformance();
    expect(withOutcome(report, 'fail')).toEqual([]);
    expect(withOutcome(report, 'skip')).toEqual([]);
    expect(report.results).toHaveLength(26);
    expect(report.suite).toBe(BRANDING_CONFORMANCE_SUITE);
  }, 30_000);
});

describe('the features of Branding pass the rules of any unit', () => {
  it.each<[string, () => unknown]>([
    ['Translation', () => createTranslation()],
    ['Design System', () => createDesignSystem()],
    ['Branding, with its two features', () => createBranding()],
  ])('%s', async (_name, create) => {
    const report = await runUnitConformance(create() as ISubsystemDefinition);
    expect(withOutcome(report, 'fail')).toEqual([]);
    expect(withOutcome(report, 'skip').map((line) => line.split(':')[0])).toEqual([
      'UNIT-10',
      'UNIT-11',
      'UNIT-12',
      'UNIT-13',
    ]);
  });
});
