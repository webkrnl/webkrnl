/**
 * @fileoverview
 * @summary The types of the conformance suite of `@webkrnl/diagnostics`.
 * @author MathAid
 */
import type { IKernelOptions, ISubsystemDefinition, IUnitHandle, Kernel } from '@webkrnl/core';
import type { IConformanceRunOptions } from '@webkrnl/core/conformance';
import type { ITestAuth } from '@webkrnl/core/testing';

import type {
  IAnalyticsBatch,
  IAnalyticsControl,
  IAnalyticsOptions,
} from '../analytics/analytics.types';
import type { ILoggerControl, ILoggerOptions, IObservedPacket } from '../logger/logger.types';

/**
 * @summary The options of {@linkcode runDiagnosticsConformance}.
 *
 * @description
 * `only` selects rules by id, and `timeoutMs` is the time limit of each rule. The suite needs no server and no
 * database: it has small stand-ins.
 *
 * @example
 * Example 1: Every rule, with more time for each one
 * ```ts
 * await runDiagnosticsConformance({ timeoutMs: 20_000 });
 * ```
 *
 * @example
 * Example 2: Two rules only
 * ```ts
 * await runDiagnosticsConformance({ only: ['DGN-03', 'DGN-12'] });
 * ```
 *
 * @public
 */
export type IDiagnosticsConformanceOptions = IConformanceRunOptions;

/**
 * @summary What a rule starts: the options of the two features, and the units next to them.
 * @internal
 */
export interface IDiagnosticsSetup extends Pick<
  IKernelOptions,
  'now' | 'random' | 'persistence' | 'onError'
> {
  /** The options of the Logger. */
  readonly logger?: ILoggerOptions;
  /** The options of Analytics. Without them Diagnostics has no Analytics. */
  readonly analytics?: IAnalyticsOptions;
  /** The units next to Diagnostics. */
  readonly units?: readonly ISubsystemDefinition[];
}

/**
 * @summary A running kernel with Diagnostics, for the body of a rule.
 * @internal
 */
export interface IRunningDiagnostics {
  /** The kernel. */
  readonly kernel: Kernel;
  /** The control of the Logger. */
  readonly logger: ILoggerControl;
  /** The control of Analytics. It throws when the setup has no Analytics. */
  readonly analytics: IAnalyticsControl;
  /** The handle of a unit, to turn it off and on. */
  unit(id: string): IUnitHandle;
}

/**
 * @summary A stand-in for Security: the test Auth unit, and a Consent that a rule answers.
 * @internal
 */
export interface ITestSecurity extends ITestAuth {
  /** The answer of the user for the category `analytics`. */
  answer(granted: boolean): void;
}

/**
 * @summary A stand-in for State: Storage, the network status and the settings.
 * @internal
 */
export interface ITestState {
  /** The subsystem `state`. */
  readonly unit: ISubsystemDefinition;
  /** The stored values by key, in the order of the writes. The key starts with the name of the collection. */
  readonly entries: Map<string, unknown>;
  /** The number of times that a collection was cleared. */
  readonly cleared: number;
  /** How Storage works now. A rule changes it. */
  readonly faults: {
    /** Refuses the values that it accepts. */
    refuse: (value: unknown) => boolean;
    /** A write waits for this before it lands. */
    hold: Promise<void>;
  };
  /** Changes the network status. */
  setOnline(online: boolean): void;
}

/**
 * @summary A stand-in for the analytics server.
 * @internal
 */
export interface ITestEndpoint {
  /** Takes a batch, for the option `send` of Analytics. */
  readonly send: (batch: IAnalyticsBatch) => Promise<void>;
  /** Every batch that Analytics tried to send, in order, as JSON gives it. */
  readonly tried: IAnalyticsBatch[];
  /** The names of the events that the server accepted, in order. */
  readonly accepted: string[];
  /** The largest number of sends at one time. */
  readonly atOnce: number;
  /** How the server answers now: it accepts, it fails with a status, or it never answers. */
  answer: 'accept' | 'never' | number;
}

/**
 * @summary A stand-in for the Queue or the Notification Center: a source of packets.
 * @internal
 */
export interface ITestSource {
  /** The feature of the subsystem `transport`. */
  readonly feature: ISubsystemDefinition;
  /** Gives a packet to every observer. */
  emit(packet: Partial<IObservedPacket>): void;
  /** The number of observers now. */
  readonly observers: number;
}
