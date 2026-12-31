/**
 * @fileoverview
 * @summary The Security subsystem, with Auth, Crypto and Consent as its features.
 * @description
 * Each feature is addressable: it has its
 * own scope, and the kernel addresses it by its full id:
 *
 * ```text
 *   security                the subsystem (featurized)
 *     security/auth         the session, the tokens, the permissions (Window scope, with its options only)
 *     security/crypto       the keys, encryption and signing, in a worker
 *     security/consent      the grants of the user (Window scope)
 *   ```
 *
 * @author MathAid
 */

import {
  NO_CONTROL,
  SCOPE,
  SUBSYSTEM_KIND,
  defineSubsystem,
  withFeatures,
  type IControlInterface,
  type IUnitDefinition,
  type TDefinedSubsystem,
} from '@webkrnl/core';

import { createAuth } from './auth/auth';
import { createConsent } from './consent/consent';
import { createCrypto } from './crypto/crypto';
import { SECURITY_ID } from './security.const';
import type { ISecurityOptions } from './security.types';

/**
 * @summary The Security subsystem, with its features as a tuple of their definitions.
 * @internal
 */
type TSecuritySubsystem = TDefinedSubsystem<
  Record<never, never>,
  IControlInterface,
  typeof SECURITY_ID,
  Record<never, never>,
  readonly [
    ReturnType<typeof createAuth<never>>,
    ReturnType<typeof createCrypto>,
    ReturnType<typeof createConsent>,
  ]
>;

/**
 * @summary Creates the Security subsystem, with the features Auth, Crypto and Consent.
 *
 * @description
 * Crypto and Consent are on by default, and `false` leaves one out. Auth
 * needs the handlers of the application, so it is in Security only with its
 * options. No feature is centralized: each one can be disabled, and Security
 * can be unloaded. `@webkrnl/platform` builds Security with the options of
 * the platform.
 *
 * @example
 * Example 1: In a kernel
 * ```ts
 * const kernel = new Kernel([createSecurity({ auth: { handlers } })]);
 * await kernel.start();
 * kernel.controls['security/consent']; // IConsentControl | undefined
 * ```
 *
 * @example
 * Example 2: Consent only, in a test
 * ```ts
 * createSecurity({ crypto: false });
 * ```
 *
 * @param {ISecurityOptions} [options] The options of each feature, and more features.
 * @returns {TSecuritySubsystem} The definition of the subsystem.
 * @throws {FeatureConflictError} When one of `options.features` has the id of a built-in feature.
 *
 * @public
 */
export function createSecurity(options: ISecurityOptions = {}): TSecuritySubsystem {
  const features: IUnitDefinition[] = [];
  if (options.auth) features.push(createAuth(options.auth) as unknown as IUnitDefinition);
  if (options.crypto !== false)
    features.push(createCrypto(options.crypto) as unknown as IUnitDefinition);
  if (options.consent !== false)
    features.push(createConsent(options.consent) as unknown as IUnitDefinition);
  const subsystem = defineSubsystem({
    id: SECURITY_ID,
    scope: SCOPE.TAB,
    kind: SUBSYSTEM_KIND.FEATURIZED,
    state: { initial: {} },
    features,
    control: () => NO_CONTROL,
  });
  return withFeatures(subsystem, options.features) as unknown as TSecuritySubsystem;
}
