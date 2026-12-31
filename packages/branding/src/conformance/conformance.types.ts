/**
 * @fileoverview
 * @summary The types of the conformance suite of `@webkrnl/branding`.
 * @author MathAid
 */
import type { ISubsystemDefinition } from '@webkrnl/core';
import type { IConformanceRunOptions } from '@webkrnl/core/conformance';
import type { ITestPlatform } from '@webkrnl/core/testing';

import type {
  IDesignSystemControl,
  IDesignSystemOptions,
  IMediaQueryLike,
  IThemeRoot,
} from '../design-system/design-system.types';
import type { ITranslationControl, ITranslationOptions } from '../translation/translation.types';

/**
 * @summary The options of {@linkcode runBrandingConformance}.
 *
 * @description
 * `only` selects rules by id, and `timeoutMs` is the time limit of each rule. The suite needs no page and no
 * server: it has small stand-ins.
 *
 * @example
 * Example 1: Every rule, with more time for each one
 * ```ts
 * await runBrandingConformance({ timeoutMs: 20_000 });
 * ```
 *
 * @example
 * Example 2: Two rules only
 * ```ts
 * await runBrandingConformance({ only: ['BRD-06', 'BRD-25'] });
 * ```
 *
 * @public
 */
export type IBrandingConformanceOptions = IConformanceRunOptions;

/**
 * @summary What a rule starts: the options of the two features, and the units next to them.
 * @internal
 */
export interface IBrandingSetup {
  /** The options of Translation. Without them Branding has no Translation. */
  readonly translation?: ITranslationOptions;
  /** The options of the Design System. Without them Branding has no Design System. */
  readonly designSystem?: IDesignSystemOptions;
  /** The units next to Branding. */
  readonly units?: readonly ISubsystemDefinition[];
}

/**
 * @summary A running kernel with Branding, for the body of a rule.
 * @internal
 */
export interface IRunningBranding {
  /** The test platform, with the packets that the units sent. */
  readonly platform: ITestPlatform;
  /** The control of Translation. It throws when the setup has no Translation. */
  readonly translation: ITranslationControl;
  /** The control of the Design System. It throws when the setup has no Design System. */
  readonly designSystem: IDesignSystemControl;
  /** The payloads of the broadcasts with this event id, in order. */
  sent(eventId: string): unknown[];
}

/**
 * @summary A stand-in for State: Settings, Storage and Device.
 * @internal
 */
export interface ITestState {
  /** The subsystem `state`. */
  readonly unit: ISubsystemDefinition;
  /** The stored values by key. */
  readonly entries: Map<string, unknown>;
  /** Reads a setting. */
  get(key: string): unknown;
  /** Changes settings, as another tab or a settings page does. */
  set(changes: Readonly<Record<string, unknown>>): void;
  /** Changes the online status of Device. At the start, the platform is online. */
  setOnline(online: boolean): void;
}

/**
 * @summary A stand-in for the server of the catalogs, behind a stand-in for Network.
 * @internal
 */
export interface ITestCatalogServer {
  /** The subsystem `transport` with Network. */
  readonly unit: ISubsystemDefinition;
  /** The catalogs by `<locale>/<namespace>`: the messages, and the `ETag`. */
  readonly catalogs: Map<
    string,
    { readonly messages: Readonly<Record<string, string>>; readonly etag?: string }
  >;
  /** The requests in order: `<locale>/<namespace>`, and the `ETag` that the client has. */
  readonly requests: [string, string | null][];
  /** How the server works now. A rule changes it. */
  readonly faults: {
    /** Answers each request with this status. */
    status: number | null;
    /** An answer waits for this. */
    hold: Promise<void>;
  };
}

/**
 * @summary A stand-in for the root element of the page.
 * @internal
 */
export interface ITestRoot extends IThemeRoot {
  /** The custom properties by name. */
  readonly properties: Map<string, string>;
  /** The attributes by name. */
  readonly attributes: Map<string, string>;
}

/**
 * @summary A stand-in for the media queries of the device.
 * @internal
 */
export interface ITestMedia {
  /** The option `matchMedia` of the Design System. */
  readonly matchMedia: (query: string) => IMediaQueryLike;
  /** Changes the answer of the queries whose text has `part`. */
  set(part: string, matches: boolean): void;
  /** The number of listeners now. */
  readonly listeners: number;
}
