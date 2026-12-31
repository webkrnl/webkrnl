/**
 * @fileoverview
 * @summary `@webkrnl/security`: the Security subsystem of WebKrnl, with Auth, Crypto and Consent as its features.
 * @description
 * One subsystem, `security`, with three features. Each feature
 * is a module of this package, and the root exports all of them:
 *
 * ```text
 *   createSecurity  the subsystem, with the options of each feature
 *   auth/           createAuth: the session, the tokens, refresh, permissions, elevation
 *   crypto/         createCrypto: keys, encryption, signing, the key store
 *   consent/        createConsent: the grants of the user
 *   @webkrnl/security/crypto-worker   the worker entry of the processor of Crypto
 *   ```
 *
 * @example
 * Security in a kernel
 * ```ts
 * import { Kernel } from '@webkrnl/core';
 * import { createSecurity } from '@webkrnl/security';
 *
 * const kernel = new Kernel([createSecurity()]);
 * await kernel.start();
 * ```
 *
 * @author MathAid
 */

export * from './auth';
export * from './crypto';
export * from './consent';
export { SECURITY_ID } from './security.const';
export type { ISecurityOptions } from './security.types';
export { createSecurity } from './security';
