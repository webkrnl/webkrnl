/**
 * The conformance suite of `@webkrnl/transport`: Transport passes its own rules, each
 * feature passes the rules of any unit, and each rule of the wire runner has its id.
 */

import type { ISubsystemDefinition } from '@webkrnl/core';
import { runUnitConformance, type IConformanceReport } from '@webkrnl/core/conformance';
import { describe, expect, it } from 'vitest';

import {
  createNetwork,
  createNotificationCenter,
  createQueue,
  createRealtime,
  createTransport,
  createWindowTransport,
} from '../src';
import {
  TRANSPORT_CONFORMANCE_SUITE,
  runConformance,
  runTransportConformance,
} from '../src/conformance';

import { GlobalServer } from './realtime/global-server';

const withOutcome = (report: IConformanceReport, outcome: 'fail' | 'skip') =>
  report.results.filter((r) => r.outcome === outcome).map((r) => `${r.id}: ${r.detail}`);

describe('runTransportConformance', () => {
  it('passes every rule', async () => {
    const report = await runTransportConformance();
    expect(withOutcome(report, 'fail')).toEqual([]);
    expect(withOutcome(report, 'skip')).toEqual([]);
    expect(report.results).toHaveLength(42);
    expect(report.suite).toBe(TRANSPORT_CONFORMANCE_SUITE);
  }, 30_000);
});

describe('runConformance', () => {
  it('gives each rule for a server its id, in the order of docs/CONFORMANCE.md', async () => {
    const server = new GlobalServer();
    const results = await runConformance({
      url: 'wss://api.example.com/socket',
      http: 'https://api.example.com/global',
      socket: server.connect,
      fetch: server.fetch,
      timeoutMs: 300,
    });
    expect(results.map(({ id, rule, passed }) => [id, rule, passed])).toEqual([
      ['TRN-42', 'ping', true],
      ['TRN-43', 'ack', true],
      ['TRN-44', 'forward', true],
      ['TRN-45', 'window', true],
      ['TRN-46', 'refuse', true],
      ['TRN-47', 'http-publish', true],
      ['TRN-48', 'http-poll', true],
    ]);
  });
});

describe('the features of Transport pass the rules of any unit', () => {
  const hub = { origin: 'https://app.example.com' };
  const realtime = {
    url: 'wss://api.example.com/socket',
    hosts: ['virtual'],
    socket: new GlobalServer().connect,
  } as const;

  it.each<[string, () => unknown]>([
    ['Queue', () => createQueue().subsystem],
    ['Notification Center', () => createNotificationCenter().subsystem],
    ['Window transport', () => createWindowTransport(hub)],
    ['Network', () => createNetwork()],
    ['Realtime', () => createRealtime(realtime)],
    ['Transport, with all of its features', () => createTransport({ hub, realtime }).subsystem],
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
