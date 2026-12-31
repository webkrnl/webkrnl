/**
 * @fileoverview
 * @summary The conformance rules of Consent: `SEC-14` to `SEC-22`, `SEC-43` and `SEC-44`.
 * @description The text, the source and the procedure of each rule are in `docs/CONFORMANCE.md`.
 * @author MathAid
 */
import {
  assertSame,
  assertThrows,
  waitUntil,
  type IConformanceRule,
} from '@webkrnl/core/conformance';
import { createMemoryPersistence } from '@webkrnl/core/testing';

import { createConsent } from '../../consent/consent';
import { CONSENT_CHANGED, CONSENT_STATE, CONSENT_SYNC } from '../../consent/consent.const';
import { ConsentCategoryError } from '../../consent/consent.error';
import type { IConsentRecord } from '../../consent/consent.types';
import type { IRunningSecurity } from '../conformance.types';
import { withSecurity } from '../conformance.utils';

/** The decisions in the packets with this event id: the category and the answer. */
const decisions = (security: IRunningSecurity, eventId: string) =>
  security
    .sent(eventId)
    .map((envelope) =>
      (envelope.payload as readonly IConsentRecord[]).map((r) => [r.category, r.granted]),
    );

/** A decision of another tab about the policy version 1. */
const decision = (category: string, granted: boolean, timestamp: number): IConsentRecord => ({
  category,
  granted,
  timestamp,
  policyVersion: 1,
});

/** A browser permission that the rule changes, with its listeners. */
const permission = (state: string) => {
  const listeners = new Set<() => void>();
  return {
    state,
    listeners,
    addEventListener: (_type: 'change', listener: () => void) => void listeners.add(listener),
    removeEventListener: (_type: 'change', listener: () => void) => void listeners.delete(listener),
    change(next: string) {
      this.state = next;
      for (const listener of [...listeners]) listener();
    },
  };
};

/**
 * @summary Returns the rules of Consent, in the order of `docs/CONFORMANCE.md`.
 * @returns {readonly IConformanceRule[]} The rules.
 * @internal
 */
export function consentRules(): readonly IConformanceRule[] {
  const consent = { categories: ['necessary', 'analytics', 'marketing'] };
  return [
    {
      id: 'SEC-14',
      level: 'must',
      title:
        'Without a decision only the category necessary has the grant, and nobody can revoke this one.',
      run: () =>
        withSecurity({ consent }, ({ consent: { commands, views } }) => {
          const start = { necessary: true, analytics: false, marketing: false };
          assertSame(views.grants.getSnapshot(), start, 'The grants at the start');
          assertSame(views.pending.getSnapshot(), ['analytics', 'marketing'], 'The open questions');
          assertSame(commands.isGranted('unknown'), false, 'The grant of an unknown category');
          commands.grantAll();
          commands.revoke('necessary');
          commands.revokeAll();
          assertSame(views.grants.getSnapshot(), start, 'The grants after revokeAll');
        }),
    },
    {
      id: 'SEC-15',
      level: 'must',
      title:
        'A decision changes the grant at once and answers the question. A decision about an unknown category throws, and changes nothing.',
      run: () =>
        withSecurity({ consent }, async ({ consent: { commands, views } }) => {
          assertSame(commands.grant('analytics'), true, 'The answer of grant');
          assertSame(commands.isGranted('analytics'), true, 'The grant');
          assertSame(commands.grant('analytics'), false, 'The answer of the same grant');
          assertSame(views.pending.getSnapshot(), ['marketing'], 'The open questions');
          assertSame(commands.revoke('analytics'), true, 'The answer of revoke');
          assertSame(commands.isGranted('analytics'), false, 'The grant after revoke');
          await assertThrows(
            () => commands.set({ marketing: true, unknown: true }),
            ConsentCategoryError,
            'An unknown category',
          );
          assertSame(
            commands.isGranted('marketing'),
            false,
            'The grant next to the unknown category',
          );
        }),
    },
    {
      id: 'SEC-16',
      level: 'must',
      title: 'Consent refuses a list of categories without necessary.',
      run: () =>
        assertThrows(
          () => createConsent({ categories: ['analytics'] }),
          ConsentCategoryError,
          'A list without necessary',
        ),
    },
    {
      id: 'SEC-17',
      level: 'must',
      title:
        'consent:changed has only the decisions that change a grant. A first "no" is a decision, but it changes no grant.',
      run: () =>
        withSecurity({ consent }, async (security) => {
          const { commands, views } = security.consent;
          commands.set({ analytics: false });
          assertSame(views.pending.getSnapshot(), ['marketing'], 'The open questions after "no"');
          commands.set({ analytics: false, marketing: true });
          commands.revokeAll();
          await security.platform.settle();
          assertSame(
            decisions(security, CONSENT_CHANGED),
            [[['marketing', true]], [['marketing', false]]],
            'The list of broadcasts',
          );
        }),
    },
    {
      id: 'SEC-18',
      level: 'must',
      title: 'The decisions come back after a restart.',
      async run() {
        const persistence = createMemoryPersistence();
        await withSecurity({ consent, persistence }, (security) => {
          security.consent.commands.set({ analytics: true, marketing: false });
        });
        await withSecurity({ consent, persistence }, ({ consent: { views } }) => {
          assertSame(
            views.grants.getSnapshot(),
            { necessary: true, analytics: true, marketing: false },
            'The grants after the restart',
          );
          assertSame(views.pending.getSnapshot(), [], 'The open questions after the restart');
        });
      },
    },
    {
      id: 'SEC-19',
      level: 'must',
      title: 'A decision about an older policy version does not count, and Consent asks again.',
      async run() {
        const persistence = createMemoryPersistence();
        await withSecurity({ consent, persistence }, (security) => {
          security.consent.commands.grantAll();
        });
        const next = { ...consent, policyVersion: 2 };
        await withSecurity({ consent: next, persistence }, ({ consent: { commands, views } }) => {
          assertSame(
            views.grants.getSnapshot(),
            { necessary: true, analytics: false, marketing: false },
            'The grants with the new policy',
          );
          assertSame(views.pending.getSnapshot(), ['analytics', 'marketing'], 'The open questions');
          commands.grant('analytics');
          assertSame(commands.isGranted('analytics'), true, 'The new grant');
        });
      },
    },
    {
      id: 'SEC-20',
      level: 'must',
      title:
        'The newer decision of two tabs wins. A decision about necessary or an unknown category never applies.',
      run: () =>
        withSecurity({ consent: { ...consent, now: () => 1000 } }, async (security) => {
          const { commands, views } = security.consent;
          commands.grant('analytics');
          await security.fromOtherTab(CONSENT_CHANGED, [decision('analytics', false, 999)]);
          assertSame(commands.isGranted('analytics'), true, 'The grant after an older decision');
          await security.fromOtherTab(CONSENT_CHANGED, [
            decision('analytics', false, 1001),
            decision('marketing', true, 1001),
            decision('necessary', false, 1001),
            decision('unknown', true, 1001),
          ]);
          assertSame(
            views.grants.getSnapshot(),
            { necessary: true, analytics: false, marketing: true },
            'The grants after the newer decisions',
          );
          assertSame(
            Object.keys(views.state.getSnapshot().records).sort(),
            ['analytics', 'marketing'],
            'The list of recorded categories',
          );
        }),
    },
    {
      id: 'SEC-21',
      level: 'must',
      title:
        'A tab that starts asks the open tabs with consent:sync. A tab with decisions answers with consent:state.',
      run: () =>
        withSecurity({ consent }, async (security) => {
          await waitUntil(
            () => security.sent(CONSENT_SYNC).length === 1,
            'The packet consent:sync',
          );
          await security.fromOtherTab(CONSENT_SYNC, null);
          assertSame(
            security.sent(CONSENT_STATE).length,
            0,
            'The number of answers without decisions',
          );
          security.consent.commands.set({ analytics: true, marketing: false });
          await security.fromOtherTab(CONSENT_SYNC, null);
          await waitUntil(
            () => security.sent(CONSENT_STATE).length > 0,
            'The packet consent:state',
          );
          assertSame(
            decisions(security, CONSENT_STATE),
            [
              [
                ['analytics', true],
                ['marketing', false],
              ],
            ],
            'The answer',
          );
        }),
    },
    {
      id: 'SEC-22',
      level: 'must',
      title: 'The decisions belong to the device, so they stay after a sign-out.',
      run: () => {
        const session = {
          user: { id: 'conformance-user-1', roles: [], permissions: [], level: 1 },
          accessToken: 'access-1',
          refreshToken: null,
          accessExpiresAt: null,
        };
        const auth = { handlers: { login: async () => session, refresh: async () => session } };
        return withSecurity({ consent, auth }, async (security) => {
          await security.auth.commands.login('user');
          security.consent.commands.grant('analytics');
          await security.auth.commands.logout();
          await security.platform.settle();
          assertSame(security.consent.commands.isGranted('analytics'), true, 'The grant');
        });
      },
    },
    {
      id: 'SEC-43',
      level: 'must',
      title:
        'Consent shows the state of each browser permission that it follows, also after a change. A permission that the browser does not know is unsupported.',
      run: async () => {
        const camera = permission('prompt');
        await withSecurity(
          {
            consent: {
              ...consent,
              permissions: ['camera', 'nonsense'],
              permissionSource: {
                async query({ name }) {
                  if (name !== 'camera') throw new TypeError(`Unknown permission ${name}.`);
                  return camera;
                },
              },
            },
          },
          async (security) => {
            const { commands, views } = security.consent;
            await waitUntil(
              () => commands.permission('nonsense') === 'unsupported',
              'The unknown permission did not become unsupported',
            );
            assertSame(commands.permission('camera'), 'prompt', 'The state at the start');
            assertSame(commands.permission('midi'), 'unknown', 'A permission that is not followed');
            camera.change('denied');
            assertSame(
              views.permissions.getSnapshot(),
              { camera: 'denied', nonsense: 'unsupported' },
              'The states after the change',
            );
            assertSame(security.errorsOf('security/consent'), [], 'The reported errors');
          },
        );
        assertSame(camera.listeners.size, 0, 'The listeners after the stop');
      },
    },
    {
      id: 'SEC-44',
      level: 'must',
      title: 'A browser permission never changes a grant, and a grant never changes a permission.',
      run: async () => {
        const camera = permission('granted');
        await withSecurity(
          {
            consent: {
              ...consent,
              permissions: ['camera'],
              permissionSource: { query: async () => camera },
            },
          },
          async (security) => {
            const { commands, views } = security.consent;
            await waitUntil(
              () => commands.permission('camera') === 'granted',
              'Consent did not read the permission',
            );
            const start = { necessary: true, analytics: false, marketing: false };
            assertSame(views.grants.getSnapshot(), start, 'The grants with a granted permission');
            camera.change('denied');
            commands.grantAll();
            assertSame(commands.isGranted('analytics'), true, 'The grant with a denied permission');
            assertSame(commands.permission('camera'), 'denied', 'The permission after grantAll');
          },
        );
      },
    },
  ];
}
