/**
 * @fileoverview
 * @summary The types of the conformance suite of `@webkrnl/transport`.
 * @author MathAid
 */
import type {
  IPacketEnvelope,
  IPacketPort,
  ISubsystemDefinition,
  Kernel,
  TImportance,
  TScope,
} from '@webkrnl/core';
import type { IConformanceRunOptions } from '@webkrnl/core/conformance';

import type { IHubLink, IWindowTransportControl } from '../hub/hub.types';
import type { INetworkControl } from '../network/network.types';
import type { INotificationControl } from '../notification/notification.types';
import type { IQueueControl } from '../queue/queue.types';
import type { IFrame, IRealtimeControl, TSocketFactory } from '../realtime/realtime.types';
import type { ITransportOptions } from '../transport.types';

/**
 * @summary The options of {@linkcode runTransportConformance}.
 *
 * @description
 * `only` selects rules by id, and `timeoutMs` is the time limit of each rule. The suite needs no server: it
 * has small stand-ins. To check a realtime server, use {@linkcode runConformance}.
 *
 * @example
 * Example 1: Every rule, with more time for each one
 * ```ts
 * await runTransportConformance({ timeoutMs: 20_000 });
 * ```
 *
 * @example
 * Example 2: Two rules only
 * ```ts
 * await runTransportConformance({ only: ['TRN-03', 'TRN-10'] });
 * ```
 *
 * @public
 */
export type ITransportConformanceOptions = IConformanceRunOptions;

/**
 * @summary What a rule starts: the options of Transport, and the units next to it.
 * @internal
 */
export interface ITransportSetup extends ITransportOptions {
  /** The units next to Transport. */
  readonly units?: readonly ISubsystemDefinition[];
  /** The scope of the unit that sends the packets. The default is `tab`. */
  readonly senderScope?: TScope;
  /** The clock of the kernel. */
  readonly now?: () => number;
}

/**
 * @summary A running kernel with Transport, for the body of a rule.
 * @internal
 */
export interface IRunningTransport {
  /** The kernel. */
  readonly kernel: Kernel;
  /** The port of the unit that sends the packets of the rule. */
  readonly port: IPacketPort;
  /** The control of the Queue. */
  readonly queue: IQueueControl;
  /** The control of the Notification Center. */
  readonly notification: INotificationControl;
  /** The control of the hub. It throws when the setup has no hub. */
  readonly hub: IWindowTransportControl;
  /** The control of Network. */
  readonly network: INetworkControl;
  /** The control of Realtime. It throws when the setup has no Realtime. */
  readonly realtime: IRealtimeControl;
}

/**
 * @summary A stand-in for the feature Device of State: the network status, and what it lets in.
 * @internal
 */
export interface ITestDevice {
  /** The subsystem `state` with Device. */
  readonly unit: ISubsystemDefinition;
  /** The ids of the open work, in order of arrival. A work that ended stays in the list. */
  readonly begun: string[];
  /** The ids of the work that ended. */
  readonly ended: string[];
  /** Changes the network status. */
  setOnline(online: boolean): void;
  /** Refuses the packets with this importance. */
  refuse(importance: TImportance): void;
}

/**
 * @summary The entries of a stand-in for Storage. Two boots can use the same map.
 * @internal
 */
export type TTestEntries = Map<string, unknown>;

/**
 * @summary A stand-in for the realtime server, with the frames that it got.
 * @internal
 */
export interface ITestServer {
  /** Makes a socket, for the option `socket` of Realtime. */
  readonly connect: TSocketFactory;
  /** Answers `POST /publish` and `GET /poll`, for the option `fetch` of Network. */
  readonly fetch: typeof fetch;
  /** Every frame that the clients sent, in order. */
  readonly received: IFrame[];
  /** The number of sockets that the clients opened. */
  readonly sockets: number;
  /** How the server works now. A rule changes it. */
  readonly faults: {
    /** Lets a new socket open. */
    accept: boolean;
    /** Answers a ping. */
    pongs: boolean;
    /** Acknowledges an envelope. */
    acks: boolean;
    /** How many times each envelope arrives. */
    copies: number;
  };
  /** Sends data to every subscriber of a topic. */
  send(topic: string, data: unknown): void;
  /** Closes every socket, as a lost network does. */
  drop(): void;
}

/**
 * @summary A stand-in for the hub: every link that it makes is one tab.
 * @internal
 */
export interface ITestHub {
  /** Makes the link of a tab. */
  link(): IHubLink;
  /** The envelopes that the tabs published, in order. */
  readonly published: IPacketEnvelope[];
  /** Gives data to every tab, as another tab does. */
  receive(envelope: unknown): void;
  /** How the hub works now. A rule changes it. */
  readonly faults: {
    /** Lets a tab connect, and answers its pings. */
    answers: boolean;
  };
  /** The number of times that a tab opened its link. */
  readonly opened: number;
}
