/**
 * @fileoverview
 * @summary The Consent feature: per-category grants, policy versions, and the gate telemetry checks.
 * @description
 * Consent records what the user agreed
 * to, per category, under a policy version, and answers `isGranted`. It
 * **fails closed**: a category without a current grant is off.
 *
 * ```text
 *   grant / revoke / set / grantAll / revokeAll
 *     --> records (persisted through the kernel's persistence, such as Storage)
 *     --> broadcast 'consent:changed' (HIGH) with every change
 *
 *   isGranted(category)
 *     necessary                                   --> true, always
 *     record granted under the current policy     --> true
 *     anything else (none, revoked, stale policy) --> false
 *
 *   views.grants   effective grant per category
 *   views.pending  categories to ask the user about (no decision under the current policy)
 *
 *   Window scope: every tab of the site shares the decisions
 *     a change here      --> 'consent:changed' reaches the Consent of every other tab --> merged
 *     this tab starts    --> 'consent:sync' --> other tabs answer 'consent:state' (their records) --> merged
 *     merge              per category, the newer decision wins
 *
 *   Browser permissions, for the names in the option `permissions`
 *     the start, a change, the page is shown again --> state.permissions
 *     they never change a grant, and Consent never asks the user for one
 *   ```
 *
 * Retention rules and data-subject requests (export, erase) are the work of the application.
 *
 * @example
 * Gating analytics
 * ```ts
 * const consent = ctx.dependency<IConsentControl>('security/consent');
 * if (consent?.commands.isGranted('analytics')) track(event);
 * ```
 *
 * @example
 * Showing the banner when a decision is needed
 * ```ts
 * const { views } = kernel.unit<IConsentControl>('security/consent').control!;
 * views.pending.subscribe(() => (banner.hidden = views.pending.getSnapshot().length === 0));
 * ```
 *
 * @author MathAid
 */

import {
  defineSubsystem,
  deriveView,
  type ISubsystemDefinition,
  withFeatures,
} from '@webkrnl/core';
import { DEPENDENCY_KIND, IMPORTANCE, SCOPE, SUBSYSTEM_KIND } from '@webkrnl/core';

import {
  NECESSARY,
  CONSENT_ID,
  CONSENT_CHANGED,
  CONSENT_SYNC,
  CONSENT_STATE,
  WINDOW_TRANSPORT_ID,
} from './consent.const';
import { ConsentCategoryError } from './consent.error';
import { createBrowserPermissions } from './consent.io';
import { isConsentGranted } from './consent.schema';
import type {
  IConsentRecord,
  IConsentOptions,
  IConsentData,
  IConsentControl,
  IPermissionStatus,
  TConsentChange,
  TPermissionState,
} from './consent.types';

/**
 * @summary The default categories.
 * @constant {readonly string[]}
 * @public
 */
export const DEFAULT_CATEGORIES: readonly string[] = Object.freeze([
  NECESSARY,
  'functional',
  'analytics',
  'marketing',
]);

/**
 * @summary Merges decisions from another tab: per category, the newer decision wins.
 *
 * @description
 * Returns the merged records and the incoming records that won. Records for
 * `necessary` and for categories not in `categories` are ignored. On equal
 * timestamps the local decision stays.
 *
 * @example
 * Example 1: A newer grant from another tab
 * ```ts
 * mergeConsentRecords({}, [{ category: 'analytics', granted: true, timestamp: 2, policyVersion: 1 }], ['analytics']);
 * // { records: { analytics: {...} }, applied: [{ category: 'analytics', ... }] }
 * ```
 *
 * @example
 * Example 2: An older one loses
 * ```ts
 * mergeConsentRecords({ analytics: newer }, [older], ['analytics']).applied; // []
 * ```
 *
 * @param {Readonly<Record<string, IConsentRecord>>} local This tab's records.
 * @param {readonly IConsentRecord[]} incoming Records from another tab.
 * @param {readonly string[]} categories The known categories.
 * @returns {{ records: Record<string, IConsentRecord>; applied: IConsentRecord[] }} The merge and the records that won.
 *
 * @public
 */
export function mergeConsentRecords(
  local: Readonly<Record<string, IConsentRecord>>,
  incoming: readonly IConsentRecord[],
  categories: readonly string[],
): { records: Record<string, IConsentRecord>; applied: IConsentRecord[] } {
  const records = { ...local };
  const applied: IConsentRecord[] = [];
  for (const record of incoming) {
    if (record.category === NECESSARY || !categories.includes(record.category)) continue;
    const current = records[record.category];
    if (current && current.timestamp >= record.timestamp) continue;
    records[record.category] = record;
    applied.push(record);
  }
  return { records, applied };
}

/**
 * @summary Creates the Consent feature.
 *
 * @description
 * Returns the subsystem definition (id {@linkcode CONSENT_ID}, featurized,
 * Window scope). Decisions persist through the kernel's `persistence`. Every
 * change is broadcast as {@linkcode CONSENT_CHANGED}. A failed broadcast is
 * reported, and the change stands. With the Window transport (`window`,
 * `@webkrnl/transport`), every tab of the site shares the decisions. Consent
 * starts after it, so its first `consent:sync` leaves the tab.
 *
 * @example
 * Example 1: Registering
 * ```ts
 * new Kernel([createSecurity({ consent: { policyVersion: 2 } }), analytics], { persistence });
 * ```
 *
 * @example
 * Example 2: Reacting to changes in another subsystem
 * ```ts
 * defineSubsystem({
 *   id: 'analytics',
 *   subscribes: ['consent:changed'],
 *   receive: (packet) => applyConsent(packet.take() as TConsentChange[]),
 *   // ...
 * });
 * ```
 *
 * @param {IConsentOptions} [options] Policy version, categories and clock.
 * @returns {ISubsystemDefinition<IConsentData, IConsentControl>} The subsystem.
 * @throws {ConsentCategoryError} When `categories` does not include `necessary`. It extends `RangeError`.
 *
 * @public
 */
export function createConsent(
  options: IConsentOptions = {},
): ISubsystemDefinition<IConsentData, IConsentControl, keyof IConsentData, typeof CONSENT_ID> {
  // The `now` option wins. Otherwise `init` binds the clock of the kernel.
  let now: () => number = options.now ?? Date.now;
  const policyVersion = options.policyVersion ?? 1;
  const categories = [...(options.categories ?? DEFAULT_CATEGORIES)];
  if (!categories.includes(NECESSARY)) {
    throw new ConsentCategoryError(`Consent categories must include "${NECESSARY}".`);
  }
  const queries = (options.permissions ?? []).map((permission) =>
    typeof permission === 'string' ? { name: permission } : permission,
  );

  return withFeatures(
    defineSubsystem({
      id: CONSENT_ID,
      scope: SCOPE.WINDOW,
      kind: SUBSYSTEM_KIND.FEATURIZED,
      requires: [{ target: WINDOW_TRANSPORT_ID, kind: DEPENDENCY_KIND.OPTIONAL }],
      subscribes: [CONSENT_CHANGED, CONSENT_SYNC, CONSENT_STATE],
      state: {
        initial: {
          policyVersion,
          categories,
          records: {},
          permissions: Object.fromEntries(queries.map(({ name }) => [name, 'unknown'])),
        } as IConsentData,
        policy: {
          policyVersion: { readable: true },
          categories: { readable: true },
          records: { readable: true, persisted: true },
          permissions: { readable: true },
        },
        version: 1,
      },
      init(ctx) {
        now = options.now ?? (() => ctx.now());
        ctx.port
          .send({ eventId: CONSENT_SYNC, payload: null, importance: IMPORTANCE.HIGH })
          .catch((error: unknown) => ctx.report(error));
        if (queries.length === 0) return;

        // The browser permissions. The start does not wait for them.
        const source = options.permissionSource ?? createBrowserPermissions();
        const followed = new Map<string, { status: IPermissionStatus; onChange: () => void }>();
        let stopped = false;
        const show = (name: string, state: string) => {
          if (stopped || ctx.state.get().permissions[name] === state) return;
          ctx.state.update((s) => void (s.permissions[name] = state as TPermissionState));
        };
        const forget = (name: string) => {
          const entry = followed.get(name);
          entry?.status.removeEventListener?.('change', entry.onChange);
          followed.delete(name);
        };
        const read = async (query: (typeof queries)[number]) => {
          const { name } = query;
          try {
            const status = await source.query(query);
            if (stopped) return;
            // Each read gives a new object, and only the last one has the listener.
            forget(name);
            const onChange = () => show(name, status.state);
            status.addEventListener?.('change', onChange);
            followed.set(name, { status, onChange });
            show(name, status.state);
          } catch {
            // The browser does not know this permission. That is a value, and not an error.
            show(name, 'unsupported');
          }
        };
        const readAll = () => {
          for (const query of queries) void read(query);
        };
        readAll();
        const stopShow = source.onShow?.(readAll);
        return () => {
          stopped = true;
          stopShow?.();
          for (const name of [...followed.keys()]) forget(name);
        };
      },
      receive(packet, ctx) {
        const { eventId } = packet.header;
        if (eventId === CONSENT_SYNC) {
          const mine = Object.values(ctx.state.get().records);
          if (mine.length === 0) return;
          ctx.port
            .send({ eventId: CONSENT_STATE, payload: mine, importance: IMPORTANCE.HIGH })
            .catch((error: unknown) => ctx.report(error));
          return;
        }
        // consent:changed or consent:state from another tab (a tab never hears its own).
        const incoming = packet.take();
        if (!Array.isArray(incoming)) return;
        const { records, applied } = mergeConsentRecords(
          ctx.state.get().records,
          incoming as IConsentRecord[],
          categories,
        );
        if (applied.length > 0) ctx.state.update((s) => void (s.records = records));
      },
      control: (ctx) => {
        const records = () => ctx.state.get().records;
        const granted = (category: string) => isConsentGranted(records(), category, policyVersion);

        /**
         * Applies decisions, broadcasts the changes, and returns them.
         * @throws {ConsentCategoryError} For a consent category that the configuration does not allow.
         */
        const decide = (decisions: Readonly<Record<string, boolean>>): TConsentChange[] => {
          for (const category of Object.keys(decisions)) {
            if (!categories.includes(category)) {
              throw new ConsentCategoryError(`Unknown consent category "${category}".`);
            }
          }
          const timestamp = now();
          // Record every decision that is new, different, or made under an older policy:
          // an explicit "no" clears `pending` even though nothing effective changes.
          const recorded: IConsentRecord[] = Object.entries(decisions)
            .filter(([category, value]) => {
              const record = records()[category];
              return (
                category !== NECESSARY &&
                (record?.granted !== value || record?.policyVersion !== policyVersion)
              );
            })
            .map(([category, value]) => ({ category, granted: value, timestamp, policyVersion }));
          // Broadcast only what changes the gate.
          const changes = recorded.filter((r) => granted(r.category) !== r.granted);
          if (recorded.length > 0) {
            ctx.state.update((s) => {
              for (const record of recorded) s.records[record.category] = record;
            });
          }
          if (changes.length > 0) {
            ctx.port
              .send({ eventId: CONSENT_CHANGED, payload: changes, importance: IMPORTANCE.HIGH })
              .catch((error: unknown) => ctx.report(error));
          }
          return changes;
        };
        const every = (value: boolean) =>
          Object.fromEntries(categories.map((category) => [category, value]));

        const records$ = deriveView(ctx.state.readable, (s) => s.records ?? {});
        return {
          commands: {
            isGranted: granted,
            grant: (category: string) => decide({ [category]: true }).length > 0,
            revoke: (category: string) => decide({ [category]: false }).length > 0,
            set: decide,
            grantAll: () => decide(every(true)),
            revokeAll: () => decide(every(false)),
            permission: (name: string): TPermissionState => {
              const { permissions } = ctx.state.get();
              return Object.hasOwn(permissions, name) ? permissions[name]! : 'unknown';
            },
          },
          views: {
            state: ctx.state.readable,
            grants: deriveView(records$, (current) =>
              Object.fromEntries(
                categories.map((c) => [c, isConsentGranted(current, c, policyVersion)]),
              ),
            ),
            pending: deriveView(records$, (current) =>
              categories.filter(
                (c) => c !== NECESSARY && current[c]?.policyVersion !== policyVersion,
              ),
            ),
            permissions: deriveView(ctx.state.readable, (s) => s.permissions ?? {}),
          },
        };
      },
    }),
    options.features,
  );
}
