/**
 * The conformance suite of `@webkrnl/security`: Security passes its own rules with and
 * without IndexedDB, and each feature of Security passes the rules of any unit.
 */

import type { ISubsystemDefinition } from '@webkrnl/core';
import { runUnitConformance, type IConformanceReport } from '@webkrnl/core/conformance';
import { IDBFactory as FakeIDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createAuth, createConsent, createCrypto, createSecurity, type IAuthSession } from '../src';
import { SECURITY_CONFORMANCE_SUITE, runSecurityConformance } from '../src/conformance';

/** The rules with an outcome, as `<id>: <detail>`. */
const withOutcome = (report: IConformanceReport, outcome: 'fail' | 'skip') =>
  report.results.filter((r) => r.outcome === outcome).map((r) => `${r.id}: ${r.detail}`);
const ids = (report: IConformanceReport, outcome: 'fail' | 'skip') =>
  withOutcome(report, outcome).map((line) => line.split(':')[0]);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('runSecurityConformance', () => {
  it('passes every rule with IndexedDB, and leaves no key database behind', async () => {
    vi.stubGlobal('indexedDB', new FakeIDBFactory());
    const report = await runSecurityConformance();
    expect(withOutcome(report, 'fail')).toEqual([]);
    expect(withOutcome(report, 'skip')).toEqual([]);
    expect(report.results).toHaveLength(44);
    expect(report.suite).toBe(SECURITY_CONFORMANCE_SUITE);
    expect(await indexedDB.databases()).toEqual([]);
  }, 30_000);

  it('skips only the rules about stored keys without IndexedDB', async () => {
    vi.stubGlobal('indexedDB', undefined);
    const report = await runSecurityConformance();
    expect(withOutcome(report, 'fail')).toEqual([]);
    expect(ids(report, 'skip')).toEqual(['SEC-06', 'SEC-09', 'SEC-13']);
  }, 30_000);
});

describe('the features of Security pass the rules of any unit', () => {
  const crypto = { hosts: ['virtual'], indexedDB: null } as const;
  const session: IAuthSession = {
    user: { id: 'u1', roles: [], permissions: [], level: 1 },
    accessToken: 'access',
    refreshToken: null,
    accessExpiresAt: null,
  };
  const auth = { handlers: { login: async () => session, refresh: async () => session } };

  beforeEach(() => vi.stubGlobal('indexedDB', undefined));

  // Auth is the source of the sign-out, and Crypto and Consent have no user data.
  it.each<[string, () => unknown]>([
    ['Auth', () => createAuth(auth)],
    ['Consent', () => createConsent()],
    ['Crypto', () => createCrypto(crypto)],
    ['Security, with all of its features', () => createSecurity({ auth: auth as never, crypto })],
  ])('%s', async (_name, create) => {
    const report = await runUnitConformance(create() as ISubsystemDefinition);
    expect(withOutcome(report, 'fail')).toEqual([]);
    expect(ids(report, 'skip')).toEqual(['UNIT-10', 'UNIT-11', 'UNIT-12', 'UNIT-13']);
  });
});
