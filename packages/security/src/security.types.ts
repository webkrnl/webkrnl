/**
 * @fileoverview
 * @summary The types of the Security subsystem.
 * @author MathAid
 */

import type { IUnitDefinition } from '@webkrnl/core';

import type { IAuthOptions } from './auth/auth.types';
import type { IConsentOptions } from './consent/consent.types';
import type { ICryptoOptions } from './crypto/crypto.types';

/**
 * @summary Options of {@linkcode createSecurity}: the options of each feature.
 * @description Crypto and Consent are on by default, and `false` leaves one
 * out. Auth needs the handlers of the application, so it is in Security
 * only with its options.
 * @example
 * Example 1: Crypto and Consent
 * ```ts
 * const options: ISecurityOptions = {};
 * ```
 * @example
 * Example 2: With Auth
 * ```ts
 * const options: ISecurityOptions = { auth: { handlers } };
 * ```
 * @public
 */
export interface ISecurityOptions {
  /**
   * @summary The options of Auth. Without them, Security has no Auth.
   */
  readonly auth?: IAuthOptions<never>;
  /**
   * @summary The options of Crypto, or `false` to leave it out.
   */
  readonly crypto?: ICryptoOptions | false;
  /**
   * @summary The options of Consent, or `false` to leave it out.
   */
  readonly consent?: IConsentOptions | false;
  /**
   * @summary More features of Security, from the application.
   * @description A feature with a `scope` and a `kind` is addressable. Its id must not be the id of a built-in feature.
   */
  readonly features?: readonly IUnitDefinition[];
}
