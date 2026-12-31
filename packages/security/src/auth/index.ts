/**
 * @fileoverview
 * @module @webkrnl/security
 * @summary The public API of `@webkrnl/security`.
 * @description
 * Re-exports the Auth feature ({@linkcode createAuth}), its error and its
 * types.
 *
 * ```text
 *   @webkrnl/security
 *   +-- createAuth          the subsystem: id 'auth', featurized, Window scope
 *   +-- IAuthHandlers        the functions that talk to the server of the app
 *   +-- meetsRequirement    the permission check, without the subsystem
 *   +-- AuthLockedError     too many failed logins
 *   ```
 *
 * @example
 * Registering Auth
 * ```ts
 * import { createSecurity } from '@webkrnl/security';
 * import { createState } from '@webkrnl/state';
 * import { createTransport } from '@webkrnl/transport';
 *
 * const transport = createTransport();
 * const kernel = new Kernel(
 *   [createState(), transport.subsystem, createSecurity({ auth: { handlers } })],
 *   { router: transport.router },
 * );
 * ```
 *
 * @example
 * Using it from another subsystem
 * ```ts
 * import type { IAuthControl } from '@webkrnl/security';
 *
 * const canRefund = ctx.dependency<IAuthControl>('security/auth')?.commands.hasPermission('orders:refund') ?? false;
 * ```
 *
 * @author MathAid
 */

export { AUTH_CHANGED, AUTH_ID, SESSION_COLLECTION } from './auth.const';
export { AuthElevationUnavailableError, AuthLockedError, AuthNotSignedInError } from './auth.error';
export { createAuth, meetsRequirement } from './auth';
export type {
  IAccessRequirement,
  IAuthChanged,
  IAuthControl,
  IAuthData,
  IAuthHandlers,
  IAuthNetwork,
  IAuthOptions,
  IAuthSession,
  TAuthStatus,
  IAuthTools,
  IAuthUser,
  IElevation,
  TAuthChangeReason,
  TAuthPersist,
} from './auth.types';
export {
  isAuthStatus,
  isAuthChangeReason,
  isAuthPersist,
  isAuthUser,
  assertAuthUser,
  isAuthSession,
  assertAuthSession,
  isAuthChanged,
  assertAuthChanged,
} from './auth.schema';
export { createAuthUser, createAuthSession, createAuthChanged } from './auth.utils';
