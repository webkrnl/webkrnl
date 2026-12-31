/**
 * The conformance suite of `@webkrnl/state`: State passes its own rules with a
 * persistent backend and in memory, and each feature of State passes the rules of any unit.
 */
import 'fake-indexeddb/auto';

import { type ISubsystemDefinition } from '@webkrnl/core';
import { runUnitConformance, type IConformanceReport } from '@webkrnl/core/conformance';
import { createTestSubsystem } from '@webkrnl/core/testing';
import { createSecurity } from '@webkrnl/security';
import { createNetwork } from '@webkrnl/transport';
import { describe, expect, it } from 'vitest';

import {
  createDevice,
  createSettings,
  createState,
  createStorage,
  createSync,
  type ISettingsControl,
  type ISyncControl,
} from '../src';
import { STATE_CONFORMANCE_SUITE, runStateConformance } from '../src/conformance';

/** The rules with an outcome, as `<id>: <detail>`. */
const withOutcome = (report: IConformanceReport, outcome: 'fail' | 'skip') =>
  report.results.filter((r) => r.outcome === outcome).map((r) => `${r.id}: ${r.detail}`);
const ids = (report: IConformanceReport, outcome: 'fail' | 'skip') =>
  withOutcome(report, outcome).map((line) => line.split(':')[0]);

describe('runStateConformance', () => {
  it('passes every rule with a persistent backend', async () => {
    const report = await runStateConformance();
    expect(withOutcome(report, 'fail')).toEqual([]);
    expect(withOutcome(report, 'skip')).toEqual([]);
    expect(report.results).toHaveLength(52);
    expect(report.suite).toBe(STATE_CONFORMANCE_SUITE);
    expect(report.passed).toBe(true);
  }, 30_000);

  it('skips only the rules of a restart when the backend is not persistent', async () => {
    const report = await runStateConformance({ storage: { backends: ['memory'] } });
    expect(withOutcome(report, 'fail')).toEqual([]);
    expect(ids(report, 'skip')).toEqual(['STA-26', 'STA-32', 'STA-47', 'STA-48']);
  }, 30_000);

  it('leaves no database behind', async () => {
    await runStateConformance({ only: ['STA-24', 'STA-26'] });
    const names = (await indexedDB.databases()).map((database) => database.name);
    expect(names.filter((name) => name?.startsWith('webkrnl-conformance'))).toEqual([]);
  });
});

describe('the features of State pass the rules of any unit', () => {
  const security = () => createSecurity({ crypto: false }) as unknown as ISubsystemDefinition;
  const transport = () => createTestSubsystem({ id: 'transport', features: [createNetwork()] });
  const storage = () => ({ hosts: ['virtual'] as const, keys: null, quota: false as const });
  const device = { tabIdentity: false, tabCount: false } as const;

  it('Device', async () => {
    const report = await runUnitConformance(createDevice(device));
    expect(withOutcome(report, 'fail')).toEqual([]);
    expect(ids(report, 'skip')).toEqual(['UNIT-10', 'UNIT-11', 'UNIT-12', 'UNIT-13']); // no user data
  });

  it('Settings, with the sign-out rules', async () => {
    const report = await runUnitConformance(createSettings(), {
      with: [security()],
      seed: async (control) => {
        await (control as unknown as ISettingsControl).commands.set('locale', 'fr-FR');
      },
      userData: ['records'],
    });
    expect(withOutcome(report, 'fail')).toEqual([]);
    expect(withOutcome(report, 'skip')).toEqual([]);
  });

  it('Storage', async () => {
    const report = await runUnitConformance(createStorage(storage()));
    expect(withOutcome(report, 'fail')).toEqual([]);
    expect(ids(report, 'skip')).toEqual(['UNIT-10', 'UNIT-11', 'UNIT-12', 'UNIT-13']); // no user data
  });

  it('Sync, with the sign-out rules', async () => {
    const report = await runUnitConformance(createSync({ intervalMs: false }), {
      with: [transport()],
      seed: async (control) => {
        const { commands } = control as unknown as ISyncControl;
        commands.pause();
        await commands.entity({ name: 'todos', push: async () => {} }).update('t1', 'Tea');
      },
      userData: ['pending'],
    });
    expect(withOutcome(report, 'fail')).toEqual([]);
    expect(ids(report, 'skip')).toEqual(['UNIT-10', 'UNIT-13']); // the outbox is in Storage, not in the state
  });

  it('State, with all of its features', async () => {
    const report = await runUnitConformance(createState({ device, storage: storage() }), {
      with: [security(), transport()],
    });
    expect(withOutcome(report, 'fail')).toEqual([]);
  });
});
