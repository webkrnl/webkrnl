/**
 * @fileoverview
 * @summary The types of the conformance suite of `@webkrnl/security`.
 * @author MathAid
 */
import type { IPacketEnvelope, IStatePersistence } from '@webkrnl/core';
import type { IConformanceRunOptions } from '@webkrnl/core/conformance';
import type { ITestPlatform } from '@webkrnl/core/testing';

import type { IAuthControl, IAuthOptions, IAuthSession } from '../auth/auth.types';
import type { IConsentControl, IConsentOptions } from '../consent/consent.types';
import type { ICryptoControl, ICryptoOptions } from '../crypto/crypto.types';

/**
 * @summary The options of {@linkcode runSecurityConformance}.
 *
 * @description
 * `crypto` selects the hosts that the rules of Crypto use. The list ends with `virtual`. Without it the suite runs Crypto on the main
 * thread. A rule that needs keys to survive a restart reports `skip` when the runtime has no IndexedDB.
 *
 * @example
 * Example 1: Crypto in its worker
 * ```ts
 * await runSecurityConformance({ crypto: { hosts: ['dedicated', 'virtual'] } });
 * ```
 *
 * @example
 * Example 2: Two rules only
 * ```ts
 * await runSecurityConformance({ only: ['SEC-32', 'SEC-33'] });
 * ```
 *
 * @public
 */
export interface ISecurityConformanceOptions extends IConformanceRunOptions {
  /**
   * @summary The hosts of Crypto in the rules.
   */
  readonly crypto?: Pick<ICryptoOptions, 'hosts'>;
}

/**
 * @summary A request that arrives at the stand-in for the server.
 * @internal
 */
export interface IServerRequest {
  /** The id that Network gave to the request. */
  readonly id: string;
  /** The address. */
  readonly url: string;
  /** The headers, after the interceptors. */
  readonly headers: Readonly<Record<string, string>>;
}

/**
 * @summary The entries of the stand-in for Storage. Two boots, or two tabs, can use the same map.
 * @internal
 */
export type TSessionEntries = Map<
  string,
  { readonly value: IAuthSession; readonly encrypt: boolean }
>;

/**
 * @summary What a rule starts: the features of Security with their options, and the units next to them.
 * @internal
 */
export interface ISecuritySetup {
  /** The options of Auth. Auth is off without them. */
  readonly auth?: IAuthOptions<string>;
  /** The options of Consent. Consent is off without them. */
  readonly consent?: IConsentOptions;
  /** The options of Crypto. Crypto is off without them. */
  readonly crypto?: ICryptoOptions;
  /** The entries of Storage. There is no Storage without them. */
  readonly entries?: TSessionEntries;
  /** Answers the requests of Network. There is no Network without it. */
  readonly server?: (request: IServerRequest) => {
    readonly status: number;
    readonly data?: unknown;
  };
  /** Where the kernel keeps the persisted state. */
  readonly persistence?: IStatePersistence;
}

/**
 * @summary A running platform with Security, for the body of a rule.
 * @internal
 */
export interface IRunningSecurity {
  /** The test platform. */
  readonly platform: ITestPlatform;
  /** The control of Auth. It throws when the setup has no Auth. */
  readonly auth: IAuthControl<string>;
  /** The control of Consent. It throws when the setup has no Consent. */
  readonly consent: IConsentControl;
  /** The control of Crypto. It throws when the setup has no Crypto. */
  readonly crypto: ICryptoControl;
  /** Sends a request through Network, as another unit does. It resolves with the status. */
  request(url: string): Promise<number>;
  /** Sends a packet as the hub does when it comes from another tab. */
  fromOtherTab(eventId: string, payload: unknown): Promise<void>;
  /** The packets with this event id, in order. */
  sent(eventId: string): readonly IPacketEnvelope[];
  /** The errors that the unit with this full id reported. */
  errorsOf(unitId: string): readonly unknown[];
}
