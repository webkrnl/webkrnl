/**
 * @fileoverview
 * @summary The Permissions API of the browser, for Consent.
 * @description
 * Only this file of Consent reads the browser. It reads the state of a
 * permission. It never asks the user for one.
 * @author MathAid
 */

import type { IPermissionQuery, IPermissionSource } from './consent.types';

/**
 * @summary Creates the source that reads the permissions of the browser.
 * @description
 * Without the Permissions API, each query fails, so Consent shows `unsupported`.
 * `onShow` calls the listener when the page is shown again. A worker has no
 * page, so there the listener is never called.
 *
 * @example
 * Example 1: The browser
 * ```ts
 * const source = createBrowserPermissions();
 * (await source.query({ name: 'geolocation' })).state; // 'prompt'
 * ```
 *
 * @example
 * Example 2: Another global object, in a test
 * ```ts
 * createBrowserPermissions(fakeWindow);
 * ```
 *
 * @param {typeof globalThis} [scope] The global object. The default is `globalThis`.
 * @returns {IPermissionSource} The source.
 *
 * @internal
 */
export function createBrowserPermissions(scope: typeof globalThis = globalThis): IPermissionSource {
  const documentRef = (scope as { document?: Document }).document;
  return {
    async query(descriptor: IPermissionQuery) {
      const permissions = (scope.navigator as Navigator | undefined)?.permissions;
      if (!permissions) throw new TypeError('This browser has no Permissions API.');
      return permissions.query(descriptor as unknown as PermissionDescriptor);
    },
    onShow(listener) {
      if (!documentRef) return () => {};
      const onVisibility = () => {
        if (documentRef.visibilityState !== 'hidden') listener();
      };
      documentRef.addEventListener('visibilitychange', onVisibility);
      return () => documentRef.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
