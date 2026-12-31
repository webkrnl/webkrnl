/**
 * @fileoverview
 * @summary The types of `@webkrnl/security`.
 * @author MathAid
 */

import type { IUnitDefinition, IView } from '@webkrnl/core';

import type { PERMISSION_STATES } from './consent.const';

/**
 * @summary The state of a browser permission in Consent.
 * @description One of {@linkcode PERMISSION_STATES}.
 * @public
 */
export type TPermissionState = (typeof PERMISSION_STATES)[number];

/**
 * @summary A permission to read from the browser: its name, and what this permission needs more.
 *
 * @example
 * Example 1: A name is enough for most permissions
 * ```ts
 * const query: IPermissionQuery = { name: 'geolocation' };
 * ```
 *
 * @example
 * Example 2: Chrome needs `userVisibleOnly` for `push`
 * ```ts
 * createConsent({ permissions: ['camera', { name: 'push', userVisibleOnly: true }] });
 * ```
 *
 * @public
 */
export interface IPermissionQuery {
  /**
   * @summary The name of the permission, for example `geolocation`.
   */
  readonly name: string;
  /**
   * @summary A field that only some permissions have, for example `userVisibleOnly` or `sysex`.
   */
  readonly [field: string]: unknown;
}

/**
 * @summary What Consent reads from a `PermissionStatus` of the browser.
 * @public
 */
export interface IPermissionStatus {
  /**
   * @summary The state now: `granted`, `prompt` or `denied`.
   */
  readonly state: string;
  /**
   * @summary Adds a listener for a change of the state. Old Safari versions have no such event.
   * @param {'change'} type The event.
   * @param {() => void} listener Called after each change.
   * @returns {void}
   */
  addEventListener?(type: 'change', listener: () => void): void;
  /**
   * @summary Removes the listener.
   * @param {'change'} type The event.
   * @param {() => void} listener The listener to remove.
   * @returns {void}
   */
  removeEventListener?(type: 'change', listener: () => void): void;
}

/**
 * @summary Where Consent reads the browser permissions.
 * @description The default source is the Permissions API. A test can give another one.
 *
 * @example
 * Example 1: A source for a test
 * ```ts
 * createConsent({
 *   permissions: ['camera'],
 *   permissionSource: { query: async () => ({ state: 'denied' }) },
 * });
 * ```
 *
 * @public
 */
export interface IPermissionSource {
  /**
   * @summary Reads one permission. It rejects when the browser does not know the permission.
   * @param {IPermissionQuery} descriptor The permission.
   * @returns {Promise<IPermissionStatus>} The state of the permission, which follows the browser.
   */
  query(descriptor: IPermissionQuery): Promise<IPermissionStatus>;
  /**
   * @summary Calls the listener each time the page is shown again, and returns a function that stops it.
   * @param {() => void} listener Called each time the page is shown.
   * @returns {() => void} Stops the calls.
   */
  onShow?(listener: () => void): () => void;
}

/**
 * @summary One decision: granted or revoked, when, and under which policy version.
 *
 * @example
 * Example 1: A grant
 * ```ts
 * // { category: 'analytics', granted: true, timestamp: 1700000000000, policyVersion: 2 }
 * ```
 *
 * @example
 * Example 2: Is it current?
 * ```ts
 * record.policyVersion === state.getSnapshot().policyVersion;
 * ```
 *
 * @public
 */
export interface IConsentRecord {
  /**
   * @summary The category of the decision, for example `analytics`.
   */
  readonly category: string;
  /**
   * @summary Tells if the user granted the category.
   */
  readonly granted: boolean;
  /**
   * @summary The time of the decision, in Unix milliseconds.
   * @description When two tabs disagree, the newer decision wins.
   */
  readonly timestamp: number;
  /**
   * @summary The policy version under which the user decided.
   * @description A decision under another version does not count.
   */
  readonly policyVersion: number;
}

/**
 * @summary One change, as broadcast in `consent:changed`.
 * @description The same fields as a {@linkcode IConsentRecord}.
 * @public
 */
export type TConsentChange = IConsentRecord;

/**
 * @summary Options for {@linkcode createConsent}.
 *
 * @description
 * `policyVersion` (default 1): raise it when the policy changes, and every
 * earlier decision stops counting. `categories` (default
 * {@linkcode DEFAULT_CATEGORIES}) must include `necessary`. `permissions` lists
 * the browser permissions to follow. `now` replaces the clock.
 *
 * @example
 * Example 1: A new policy
 * ```ts
 * createConsent({ policyVersion: 3 });
 * ```
 *
 * @example
 * Example 2: Custom categories
 * ```ts
 * createConsent({ categories: ['necessary', 'analytics', 'personalization'] });
 * ```
 *
 * @public
 */
export interface IConsentOptions {
  /**
   * @summary The current version of the policy.
   * @description The default is 1. Increase it when the policy changes: the
   * earlier decisions stop counting, and `pending` lists all categories again.
   */
  readonly policyVersion?: number;
  /**
   * @summary The categories that the user can decide on.
   * @description The default is {@linkcode DEFAULT_CATEGORIES}. The list must include `necessary`.
   */
  readonly categories?: readonly string[];
  /**
   * @summary The browser permissions to follow.
   * @description
   * The default is an empty list. Consent only reads a permission. It never asks
   * the user, and a permission never changes a grant.
   */
  readonly permissions?: readonly (string | IPermissionQuery)[];
  /**
   * @summary Where Consent reads the permissions.
   * @description The default is the Permissions API of the browser.
   */
  readonly permissionSource?: IPermissionSource;
  /**
   * @summary The clock, in Unix milliseconds.
   * @description The default is the clock of the kernel (`ctx.now()`).
   * @deprecated Give `now` to the kernel (`IKernelOptions.now`). The unit reads it with `ctx.now()`. This option still wins when it is set. A later release removes it.
   */
  readonly now?: () => number;
  /**
   * @summary Extra features of the subsystem.
   * @description A feature brings its own state, processors and features. It
   * cannot replace a built-in feature (`FeatureConflictError`). To switch a
   * built-in feature off, use the kernel option `disabled`.
   */
  readonly features?: readonly IUnitDefinition[];
}

/**
 * @summary The Consent feature's state.
 *
 * @description
 * `records` (persisted) holds the last decision per category. `necessary` is
 * never stored. `policyVersion` and `categories` come from the options.
 *
 * @example
 * Example 1: After accepting analytics
 * ```ts
 * // { policyVersion: 1, categories: [...], records: { analytics: { granted: true, ... } } }
 * ```
 *
 * @example
 * Example 2: Listing decisions
 * ```ts
 * Object.values(state.getSnapshot().records ?? {});
 * ```
 *
 * @public
 */
export interface IConsentData {
  /**
   * @summary The current version of the policy.
   */
  policyVersion: number;
  /**
   * @summary The categories that the user can decide on.
   */
  categories: string[];
  /**
   * @summary The last decision for each category.
   * @description The kernel persists this key. `necessary` is never in it.
   */
  records: Record<string, IConsentRecord>;
  /**
   * @summary The state of each browser permission in the option `permissions`.
   * @description It is only for this tab, and it is never stored.
   */
  permissions: Record<string, TPermissionState>;
}

/**
 * @summary The Consent feature's control interface.
 *
 * @description
 * - `isGranted(category)`: the gate. Unknown categories are not granted.
 * - `grant(category)` / `revoke(category)`: one decision. `false` when nothing
 *   changed.
 * - `set(decisions)`: several decisions at once (a banner's "save"), one broadcast.
 * - `grantAll()` / `revokeAll()`: every category (`necessary` stays granted).
 * - `permission(name)`: what the browser permits. It never changes a grant.
 *
 * Changing an unknown category throws `RangeError`. Views: `state`, `grants`
 * (effective grant per category), `pending` (categories to ask about) and
 * `permissions` (the browser permissions that Consent follows).
 *
 * @example
 * Example 1: A banner's buttons
 * ```ts
 * acceptAll.onclick = () => commands.grantAll();
 * save.onclick = () => commands.set({ analytics: analyticsBox.checked, marketing: false });
 * ```
 *
 * @example
 * Example 2: Binding the grants in Vue
 * ```ts
 * const grants = shallowRef(views.grants.getSnapshot());
 * onScopeDispose(views.grants.subscribe(() => (grants.value = views.grants.getSnapshot())));
 * ```
 *
 * @public
 */
export interface IConsentControl {
  /**
   * @summary The commands of Consent.
   */
  readonly commands: {
    /**
     * @summary Tells if a category is granted now.
     * @description `necessary` is always granted. Other categories need a grant
     * under the current policy version. An unknown category is not granted.
     * @example
     * Gating analytics
     * ```ts
     * if (commands.isGranted('analytics')) track(event);
     * ```
     * @param {string} category The category.
     * @returns {boolean} `true` when the category is granted.
     */
    isGranted(category: string): boolean;
    /**
     * @summary Grants one category.
     * @description Consent records the decision and broadcasts `consent:changed` when the gate changes.
     * @example
     * A switch in the settings page
     * ```ts
     * analyticsSwitch.onchange = () => commands.grant('analytics');
     * ```
     * @param {string} category The category.
     * @returns {boolean} `true` when the gate changed.
     * @throws {ConsentCategoryError} For a category that is not in `categories`. It extends `RangeError`.
     */
    grant(category: string): boolean;
    /**
     * @summary Revokes one category.
     * @description Revoking `necessary` has no effect.
     * @example
     * Turning marketing off
     * ```ts
     * commands.revoke('marketing');
     * ```
     * @param {string} category The category.
     * @returns {boolean} `true` when the gate changed.
     * @throws {ConsentCategoryError} For a category that is not in `categories`. It extends `RangeError`.
     */
    revoke(category: string): boolean;
    /**
     * @summary Records several decisions with one broadcast.
     * @description An explicit "no" for an undecided category is recorded but
     * not broadcast, because the gate does not change.
     * @example
     * The "save" button of a consent banner
     * ```ts
     * save.onclick = () => commands.set({ analytics: analyticsBox.checked, marketing: false });
     * ```
     * @param {Readonly<Record<string, boolean>>} decisions The decision for each category.
     * @returns {TConsentChange[]} The changes of the gate.
     * @throws {ConsentCategoryError} For a category that is not in `categories`. It extends `RangeError`.
     */
    set(decisions: Readonly<Record<string, boolean>>): TConsentChange[];
    /**
     * @summary Grants all categories.
     * @example
     * The "accept all" button
     * ```ts
     * acceptAll.onclick = () => commands.grantAll();
     * ```
     * @returns {TConsentChange[]} The changes of the gate.
     */
    grantAll(): TConsentChange[];
    /**
     * @summary Revokes all categories. `necessary` stays granted.
     * @example
     * The "reject all" button
     * ```ts
     * rejectAll.onclick = () => commands.revokeAll();
     * ```
     * @returns {TConsentChange[]} The changes of the gate.
     */
    revokeAll(): TConsentChange[];
    /**
     * @summary Gives the state of one browser permission.
     * @description
     * The browser decides this value, and not the user in the application. So
     * ask both: the grant of the category, and the permission.
     * @example
     * Do not offer a feature that the browser blocks
     * ```ts
     * const { isGranted, permission } = consent.commands;
     * mapButton.disabled = !isGranted('functional') || permission('geolocation') === 'denied';
     * ```
     * @param {string} name The name of the permission.
     * @returns {TPermissionState} The state. A name that is not in the option `permissions` is `unknown`.
     */
    permission(name: string): TPermissionState;
  };
  /**
   * @summary The views of Consent.
   */
  readonly views: {
    /**
     * @summary The state of Consent: the policy version, the categories and the records.
     */
    readonly state: IView<IConsentData>;
    /**
     * @summary The current gate of each category: `true` when it is granted.
     */
    readonly grants: IView<Readonly<Record<string, boolean>>>;
    /**
     * @summary The categories to ask the user about.
     * @description A category is pending when it has no decision under the current policy version.
     */
    readonly pending: IView<readonly string[]>;
    /**
     * @summary The state of each browser permission in the option `permissions`.
     */
    readonly permissions: IView<Readonly<Record<string, TPermissionState>>>;
  };
}
