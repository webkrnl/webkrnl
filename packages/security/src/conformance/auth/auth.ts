/**
 * @fileoverview
 * @summary The conformance rules of Auth: `SEC-23` to `SEC-42`.
 * @description The text, the source and the procedure of each rule are in `docs/CONFORMANCE.md`.
 * @author MathAid
 */
import { sleep } from '@webkrnl/core';
import {
  assertRule,
  assertSame,
  assertThrows,
  waitUntil,
  type IConformanceRule,
} from '@webkrnl/core/conformance';

import { AUTH_CHANGED, AUTH_ID, SESSION_COLLECTION } from '../../auth/auth.const';
import {
  AuthElevationUnavailableError,
  AuthLockedError,
  AuthNotSignedInError,
} from '../../auth/auth.error';
import type {
  IAuthChanged,
  IAuthHandlers,
  IAuthOptions,
  IAuthSession,
  IAuthUser,
  IElevation,
} from '../../auth/auth.types';
import { CONFORMANCE_ORIGIN } from '../conformance.const';
import { needWebLocks } from '../conformance.io';
import type { IRunningSecurity, IServerRequest, TSessionEntries } from '../conformance.types';
import { fullId, withSecurity } from '../conformance.utils';

/** One day in milliseconds. */
const DAY_MS = 86_400_000;

/** A user of the rules, with one role and one permission. */
const userOf = (id: string, extra: Partial<IAuthUser> = {}): IAuthUser => ({
  id,
  roles: ['EDITOR'],
  permissions: ['notes:read'],
  level: 10,
  ...extra,
});

/** A session of a user. The access token has the number of the session, for example `access-Ada-1`. */
const sessionOf = (id: string, count = 1, extra: Partial<IAuthSession> = {}): IAuthSession => ({
  user: userOf(id),
  accessToken: `access-${id}-${count}`,
  refreshToken: `refresh-${id}-${count}`,
  accessExpiresAt: null,
  ...extra,
});

/** The options of an Auth whose server signs each name in, and gives the session 2 for a refresh. The clock is the real one. */
const authOf = (
  handlers: Partial<IAuthHandlers<string>> = {},
  options: Omit<IAuthOptions<string>, 'handlers'> = {},
): IAuthOptions<string> => ({
  retry: { baseMs: 1 },
  now: () => Date.now(),
  ...options,
  handlers: {
    login: async (name) => sessionOf(name),
    refresh: async ({ user }) => sessionOf(user.id, 2),
    ...handlers,
  },
});

/** An error with the status of an answer of the server. */
const httpError = (status: number) => Object.assign(new Error(`HTTP ${status}`), { status });

/** An answer of the server that the rule gives later. */
function later<T>() {
  let give!: (value: T) => void;
  let asked = false;
  const answer = new Promise<T>((resolve) => (give = resolve));
  return {
    ask: () => {
      asked = true;
      return answer;
    },
    asked: () => waitUntil(() => asked, 'The question to the server'),
    give: (value: T) => give(value),
  };
}

/** The view of Auth now. */
const stateOf = ({ auth }: IRunningSecurity) => auth.views.state.getSnapshot();

/** The reasons of the broadcasts `auth:changed`, in order. */
const reasons = (security: IRunningSecurity) =>
  security.sent(AUTH_CHANGED).map((envelope) => (envelope.payload as IAuthChanged).reason);

/** The packet that another tab sends after a sign-in or a sign-out. */
const change = (
  status: 'AUTHENTICATED' | 'UNAUTHENTICATED',
  userId: string | null,
): IAuthChanged => ({
  status,
  userId,
  reason: status === 'AUTHENTICATED' ? 'login' : 'logout',
});

/** The session in the stand-in for Storage. */
const storedSession = (entries: TSessionEntries) => entries.get(`${SESSION_COLLECTION}:current`);

/** Puts a session in the stand-in for Storage, as an earlier visit does. */
const visited = (session: IAuthSession): TSessionEntries =>
  new Map([[`${SESSION_COLLECTION}:current`, { value: session, encrypt: true }]]);

/**
 * @summary Returns the rules of Auth, in the order of `docs/CONFORMANCE.md`.
 * @returns {readonly IConformanceRule[]} The rules.
 * @internal
 */
export function authRules(): readonly IConformanceRule[] {
  return [
    {
      id: 'SEC-23',
      level: 'must',
      title:
        'login signs the user of the handler in. A failed login throws the error of the handler, and nobody is signed in.',
      run: () => {
        const refused = httpError(401);
        const auth = authOf({
          login: (name) =>
            name === 'Ada' ? Promise.resolve(sessionOf(name)) : Promise.reject(refused),
        });
        return withSecurity({ auth }, async (security) => {
          const { commands } = security.auth;
          let thrown: unknown;
          await commands.login('Eve').catch((error: unknown) => (thrown = error));
          assertRule(
            thrown === refused,
            `login threw ${String(thrown)}, not the error of the handler.`,
          );
          assertSame(
            [stateOf(security).status, stateOf(security).user, commands.accessToken()],
            ['UNAUTHENTICATED', null, null],
            'The status, the user and the token after a failed login',
          );
          assertSame((await commands.login('Ada')).id, 'Ada', 'The answer of login');
          assertSame(
            [stateOf(security).status, stateOf(security).user?.id, commands.accessToken()],
            ['AUTHENTICATED', 'Ada', 'access-Ada-1'],
            'The status, the user and the token after the login',
          );
        });
      },
    },
    {
      id: 'SEC-24',
      level: 'must',
      title: 'No token is in the view of Auth or in a packet.',
      run: () => {
        const elevation: IElevation = {
          token: 'elevation-Ada',
          permissions: ['notes:delete'],
          expiresAt: Date.now() + 60_000,
          reason: 'test',
        };
        const auth = authOf({ elevate: async () => elevation });
        return withSecurity({ auth, entries: new Map() }, async (security) => {
          const { commands, views } = security.auth;
          const seen: string[] = [];
          const look = () => void seen.push(JSON.stringify(views.state.getSnapshot()));
          const stop = views.state.subscribe(look);
          await commands.login('Ada');
          const answer = await commands.elevate(['notes:delete'], 60_000, 'test');
          await commands.refresh();
          look();
          await commands.logout();
          await security.platform.settle();
          stop();
          const text = [
            ...seen,
            JSON.stringify(answer),
            ...security.platform.routed.map((envelope) => JSON.stringify(envelope)),
          ].join('\n');
          assertRule(
            seen.some((state) => state.includes('Ada')),
            'The view never had the user.',
          );
          for (const token of ['access-Ada', 'refresh-Ada', 'elevation-Ada']) {
            assertRule(!text.includes(token), `The token ${token} is in the view or in a packet.`);
          }
        });
      },
    },
    {
      id: 'SEC-25',
      level: 'must',
      title:
        'After too many failed logins, login throws AuthLockedError without a call of the handler, until the lock ends.',
      run: () => {
        let now = 1000;
        let calls = 0;
        const auth = authOf(
          {
            login: (name) => {
              calls++;
              return name === 'Ada'
                ? Promise.resolve(sessionOf(name))
                : Promise.reject(httpError(401));
            },
          },
          { now: () => now, lockout: { maxAttempts: 2, durationMs: 500 } },
        );
        return withSecurity({ auth }, async (security) => {
          const { commands } = security.auth;
          for (let i = 0; i < 2; i++) await commands.login('Eve').catch(() => undefined);
          assertSame(stateOf(security).lockedUntil, 1500, 'The end of the lock');
          await assertThrows(
            () => commands.login('Ada'),
            AuthLockedError,
            'A login during the lock',
          );
          assertSame(calls, 2, 'The number of calls of the handler');
          now = 1501;
          await commands.login('Ada');
          const { status, failedAttempts, lockedUntil } = stateOf(security);
          assertSame(
            [status, failedAttempts, lockedUntil],
            ['AUTHENTICATED', 0, null],
            'The status, the failed logins and the lock after a good login',
          );
        });
      },
    },
    {
      id: 'SEC-26',
      level: 'must',
      title:
        'With Storage, the session is in an encrypted collection, and the user stays signed in after a restart.',
      async run() {
        const entries: TSessionEntries = new Map();
        await withSecurity({ auth: authOf(), entries }, async (security) => {
          assertSame(stateOf(security).persistent, true, 'The value of persistent');
          await security.auth.commands.login('Ada');
        });
        assertSame(storedSession(entries)?.encrypt, true, 'The encryption of the collection');
        const auth = authOf({ login: () => Promise.reject(new Error('There must be no login.')) });
        await withSecurity({ auth, entries }, async (security) => {
          await waitUntil(() => stateOf(security).status === 'AUTHENTICATED', 'The stored session');
          assertSame(stateOf(security).user?.id, 'Ada', 'The user after the restart');
          assertSame(security.auth.commands.accessToken(), 'access-Ada-1', 'The token');
        });
      },
    },
    {
      id: 'SEC-27',
      level: 'must',
      title: 'With persist: false, Auth stores no session.',
      run: () => {
        const entries: TSessionEntries = new Map();
        return withSecurity({ auth: authOf({}, { persist: false }), entries }, async (security) => {
          await security.auth.commands.login('Ada');
          await security.auth.commands.refresh();
          assertSame(stateOf(security).persistent, false, 'The value of persistent');
          assertSame(entries.size, 0, 'The number of entries in Storage');
        });
      },
    },
    {
      id: 'SEC-28',
      level: 'must',
      title:
        'Auth refreshes the access token a short time before it expires, not earlier, and at the start when the stored one expired.',
      async run() {
        const soon = authOf(
          {
            login: async (name) => sessionOf(name, 1, { accessExpiresAt: Date.now() + 10_020 }),
          },
          { refreshBeforeMs: 10_000 },
        );
        await withSecurity({ auth: soon }, async (security) => {
          await security.auth.commands.login('Ada');
          assertSame(security.auth.commands.accessToken(), 'access-Ada-1', 'The first token');
          await waitUntil(
            () => security.auth.commands.accessToken() === 'access-Ada-2',
            'The token of the refresh',
          );
          assertSame(stateOf(security).status, 'AUTHENTICATED', 'The status');
        });
        // More days than one timer can wait (24.8).
        const month = authOf({
          login: async (name) => sessionOf(name, 1, { accessExpiresAt: Date.now() + 30 * DAY_MS }),
        });
        await withSecurity({ auth: month }, async (security) => {
          await security.auth.commands.login('Ada');
          await sleep(30);
          assertSame(security.auth.commands.accessToken(), 'access-Ada-1', 'The token of 30 days');
        });
        const entries = visited(sessionOf('Ada', 1, { accessExpiresAt: Date.now() - 1 }));
        await withSecurity({ auth: authOf(), entries }, async (security) => {
          await waitUntil(
            () => security.auth.commands.accessToken() === 'access-Ada-2',
            'The refresh of the stored session',
          );
          await waitUntil(
            () => storedSession(entries)?.value.accessToken === 'access-Ada-2',
            'The new session in Storage',
          );
        });
      },
    },
    {
      id: 'SEC-29',
      level: 'must',
      title: 'One refresh runs at a time, and all callers get its result.',
      run: () => {
        let calls = 0;
        const auth = authOf({
          refresh: async ({ user }) => sessionOf(user.id, 1 + ++calls),
        });
        return withSecurity({ auth }, async (security) => {
          const { commands } = security.auth;
          assertSame(await commands.refresh(), false, 'The answer without a session');
          await commands.login('Ada');
          const answers = await Promise.all([
            commands.refresh(),
            commands.refresh(),
            commands.refresh(),
          ]);
          assertSame(answers, [true, true, true], 'The answers');
          assertSame(calls, 1, 'The number of calls of the handler');
        });
      },
    },
    {
      id: 'SEC-30',
      level: 'must',
      title: 'Two tabs with one stored session send one refresh, and both use its token.',
      run: () => {
        needWebLocks();
        let calls = 0;
        const at = Date.now();
        const auth = authOf({
          refresh: async ({ user }) =>
            sessionOf(user.id, 1 + ++calls, { accessExpiresAt: at + 900_000 }),
        });
        const entries = visited(sessionOf('Ada', 1, { accessExpiresAt: at + 600_000 }));
        const tab = <T>(body: (security: IRunningSecurity) => Promise<T>) =>
          withSecurity({ auth, entries }, async (security) => {
            await waitUntil(
              () => stateOf(security).status === 'AUTHENTICATED',
              'The stored session',
            );
            return body(security);
          });
        return tab((first) =>
          tab(async (second) => {
            await Promise.all([first.auth.commands.refresh(), second.auth.commands.refresh()]);
            assertSame(calls, 1, 'The number of calls of the handler');
            assertSame(
              [first.auth.commands.accessToken(), second.auth.commands.accessToken()],
              ['access-Ada-2', 'access-Ada-2'],
              'The tokens of the two tabs',
            );
          }),
        );
      },
    },
    {
      id: 'SEC-31',
      level: 'must',
      title:
        'A refresh tries again after a transient failure. After a refusal of the server or the last try, the status is EXPIRED, and Auth reports the error.',
      async run() {
        let calls = 0;
        const flaky = authOf({
          refresh: async ({ user }) => {
            if (++calls < 3) throw calls === 1 ? new TypeError('offline') : httpError(503);
            return sessionOf(user.id, 2);
          },
        });
        await withSecurity({ auth: flaky }, async (security) => {
          await security.auth.commands.login('Ada');
          assertSame(await security.auth.commands.refresh(), true, 'The answer after two failures');
          assertSame(calls, 3, 'The number of calls after two failures');
        });
        for (const [status, expected] of [
          [401, 1],
          [503, 3],
        ] as const) {
          calls = 0;
          const error = httpError(status);
          const auth = authOf(
            { refresh: () => (calls++, Promise.reject(error)) },
            { retry: { baseMs: 1, retries: 2 } },
          );
          await withSecurity({ auth }, async (security) => {
            await security.auth.commands.login('Ada');
            assertSame(await security.auth.commands.refresh(), false, `The answer after ${status}`);
            assertSame(calls, expected, `The number of calls after ${status}`);
            assertSame(stateOf(security).status, 'EXPIRED', `The status after ${status}`);
            await security.platform.settle();
            assertSame(reasons(security).at(-1), 'expired', `The last broadcast after ${status}`);
            assertRule(
              security.errorsOf(fullId(AUTH_ID)).includes(error),
              `Auth did not report the error with the status ${status}.`,
            );
          });
        }
      },
    },
    {
      id: 'SEC-32',
      level: 'must',
      title:
        'logout removes the session from memory and from Storage and tells the other tabs, also when the logout handler fails.',
      run: () => {
        const entries: TSessionEntries = new Map();
        const error = new Error('The server does not answer.');
        let ended: string | null = null;
        const auth = authOf({
          logout: (session) => {
            ended = session.refreshToken;
            return Promise.reject(error);
          },
        });
        return withSecurity({ auth, entries }, async (security) => {
          const { commands } = security.auth;
          await commands.login('Ada');
          await commands.logout();
          assertSame(ended, 'refresh-Ada-1', 'The refresh token that the handler got');
          assertSame(
            [
              stateOf(security).status,
              stateOf(security).user,
              commands.accessToken(),
              commands.hasPermission('notes:read'),
              entries.size,
            ],
            ['UNAUTHENTICATED', null, null, false, 0],
            'The status, the user, the token, the permission and the entries in Storage',
          );
          await security.platform.settle();
          assertSame(reasons(security), ['login', 'logout'], 'The list of broadcasts');
          assertRule(
            security.errorsOf(fullId(AUTH_ID)).includes(error),
            'Auth did not report the error of the handler.',
          );
        });
      },
    },
    {
      id: 'SEC-33',
      level: 'must',
      title:
        'An answer to a refresh that comes after a sign-out or after a new login does not change the session.',
      async run() {
        for (const next of [null, 'Bob']) {
          const entries: TSessionEntries = new Map();
          const answer = later<IAuthSession>();
          const auth = authOf({ refresh: () => answer.ask() });
          await withSecurity({ auth, entries }, async (security) => {
            const { commands } = security.auth;
            await commands.login('Ada');
            const refreshed = commands.refresh();
            await answer.asked();
            await commands.logout();
            if (next) await commands.login(next);
            answer.give(sessionOf('Ada', 2));
            await refreshed;
            await security.platform.settle();
            assertSame(
              [
                stateOf(security).user?.id ?? null,
                commands.accessToken(),
                storedSession(entries)?.value.accessToken ?? null,
              ],
              next ? [next, `access-${next}-1`, `access-${next}-1`] : [null, null, null],
              `The user, the token and the stored token after ${next ? 'a new login' : 'the sign-out'}`,
            );
          });
        }
      },
    },
    {
      id: 'SEC-34',
      level: 'must',
      title:
        'A sign-out in another tab signs this tab out. A sign-in in another tab loads its session from Storage.',
      run: () => {
        const entries: TSessionEntries = new Map();
        return withSecurity({ auth: authOf(), entries }, async (security) => {
          const { commands } = security.auth;
          await commands.login('Ada');
          await security.fromOtherTab(AUTH_CHANGED, change('UNAUTHENTICATED', null));
          assertSame(
            [stateOf(security).status, commands.accessToken()],
            ['UNAUTHENTICATED', null],
            'The status and the token after the sign-out in the other tab',
          );
          for (const [key, entry] of visited(sessionOf('Bob'))) entries.set(key, entry);
          await security.fromOtherTab(AUTH_CHANGED, change('AUTHENTICATED', 'Bob'));
          await waitUntil(() => stateOf(security).user?.id === 'Bob', 'The user of the other tab');
          assertSame(commands.accessToken(), 'access-Bob-1', 'The token of the other tab');
        });
      },
    },
    {
      id: 'SEC-35',
      level: 'must',
      title:
        'Without a stored session, Auth asks the restore handler at the start. A stored session comes first.',
      async run() {
        let calls = 0;
        const auth = authOf({ restore: async () => (calls++, sessionOf('Ada')) });
        const entries: TSessionEntries = new Map();
        await withSecurity({ auth, entries }, async (security) => {
          await waitUntil(() => stateOf(security).user?.id === 'Ada', 'The restored user');
          await waitUntil(() => entries.size === 1, 'The restored session in Storage');
          assertSame(calls, 1, 'The number of calls without a stored session');
        });
        await withSecurity({ auth, entries: visited(sessionOf('Bob')) }, async (security) => {
          await waitUntil(() => stateOf(security).user !== null, 'The stored user');
          await security.platform.settle();
          assertSame(stateOf(security).user?.id, 'Bob', 'The user with a stored session');
          assertSame(calls, 1, 'The number of calls with a stored session');
        });
      },
    },
    {
      id: 'SEC-36',
      level: 'must',
      title:
        'When restore gives null or fails, or when a sign-out comes before its answer, the user stays signed out. It does not count as a failed login.',
      async run() {
        const error = new Error('The server does not answer.');
        const answers = [() => Promise.resolve(null), () => Promise.reject(error)];
        let calls = 0;
        const auth = authOf(
          { restore: () => answers[calls++ % 2]!() },
          { restoreOnStart: false, lockout: { maxAttempts: 1 } },
        );
        await withSecurity({ auth }, async (security) => {
          const { commands } = security.auth;
          assertSame(
            [await commands.restore(), await commands.restore()],
            [false, false],
            'The answers of restore',
          );
          const { status, failedAttempts, lockedUntil } = stateOf(security);
          assertSame(
            [status, failedAttempts, lockedUntil],
            ['UNAUTHENTICATED', 0, null],
            'The status, the failed logins and the lock',
          );
          assertRule(
            security.errorsOf(fullId(AUTH_ID)).includes(error),
            'Auth did not report the error of the handler.',
          );
        });
        const answer = later<IAuthSession | null>();
        const slow = authOf({ restore: () => answer.ask() }, { restoreOnStart: false });
        await withSecurity({ auth: slow }, async (security) => {
          const restored = security.auth.commands.restore();
          await answer.asked();
          await security.fromOtherTab(AUTH_CHANGED, change('UNAUTHENTICATED', null));
          answer.give(sessionOf('Ada'));
          assertSame(await restored, false, 'The answer of restore after a sign-out');
          assertSame(
            [stateOf(security).status, security.auth.commands.accessToken()],
            ['UNAUTHENTICATED', null],
            'The status and the token after a sign-out',
          );
        });
      },
    },
    {
      id: 'SEC-37',
      level: 'must',
      title:
        'Network sends the access token only to the protected origins, and only while a user is signed in.',
      run: () => {
        const got: IServerRequest[] = [];
        const auth = authOf({}, { protectedOrigins: [CONFORMANCE_ORIGIN] });
        const server = (request: IServerRequest) => (got.push(request), { status: 200 });
        return withSecurity({ auth, server }, async (security) => {
          const urls = [
            `${CONFORMANCE_ORIGIN}/notes`,
            'https://other.conformance.test/notes',
            `${CONFORMANCE_ORIGIN}.evil.test/notes`,
            `https://evil.test/?next=${CONFORMANCE_ORIGIN}`,
          ];
          await security.request(urls[0]!);
          await security.auth.commands.login('Ada');
          for (const url of urls) await security.request(url);
          await security.auth.commands.logout();
          await security.request(urls[0]!);
          assertSame(
            got.map((request) => request.headers.authorization ?? null),
            [null, 'Bearer access-Ada-1', null, null, null, null],
            'The list of authorization headers',
          );
        });
      },
    },
    {
      id: 'SEC-38',
      level: 'must',
      title:
        'After a 401, Auth refreshes the token one time, and Network sends the request again. A request of a handler never starts a refresh.',
      run: () => {
        const got: (string | null)[] = [];
        let refreshes = 0;
        const server = ({ url, headers }: IServerRequest) => {
          if (url.endsWith('/refresh')) {
            refreshes++;
            got.push(`refresh with ${headers.authorization ?? 'no token'}`);
            return { status: refreshes === 1 ? 200 : 401 };
          }
          got.push(headers.authorization ?? null);
          return { status: headers.authorization === 'Bearer access-Ada-2' ? 200 : 401 };
        };
        const auth = authOf(
          {
            refresh: async ({ user }, { network }) => {
              const { status } = await network!.commands.post(
                `${CONFORMANCE_ORIGIN}/refresh`,
                null,
              );
              if (status !== 200) throw httpError(status);
              return sessionOf(user.id, 1 + refreshes);
            },
          },
          { protectedOrigins: [CONFORMANCE_ORIGIN] },
        );
        return withSecurity({ auth, server }, async (security) => {
          await security.auth.commands.login('Ada');
          assertSame(await security.request(`${CONFORMANCE_ORIGIN}/notes`), 200, 'The status');
          assertSame(
            got,
            ['Bearer access-Ada-1', 'refresh with no token', 'Bearer access-Ada-2'],
            'The list of requests',
          );
          assertSame(
            await security.auth.commands.refresh(),
            false,
            'The answer of a refused refresh',
          );
          assertSame(refreshes, 2, 'The number of requests to the refresh address');
        });
      },
    },
    {
      id: 'SEC-39',
      level: 'must',
      title:
        'The checks use the user of the session: every permission, one of the roles, and at least the level.',
      run: () => {
        const auth = authOf({
          login: async (name) =>
            sessionOf(name, 1, {
              user: userOf(name, name === 'Root' ? { permissions: ['*'] } : {}),
            }),
        });
        return withSecurity({ auth }, async ({ auth: { commands } }) => {
          assertSame(commands.check({}), false, 'The check without a user');
          await commands.login('Ada');
          assertSame(
            [
              commands.check({}),
              commands.check({
                permissions: ['notes:read'],
                roles: ['ADMIN', 'EDITOR'],
                level: 10,
              }),
              commands.check({ permissions: ['notes:read', 'notes:delete'] }),
              commands.check({ roles: ['ADMIN'] }),
              commands.check({ level: 11 }),
            ],
            [true, true, false, false, false],
            'The checks: nothing, all, a missing permission, a missing role and a higher level',
          );
          assertSame(
            [commands.hasRole('EDITOR'), commands.hasRole('ADMIN')],
            [true, false],
            'The roles',
          );
          await commands.login('Root');
          assertSame(commands.hasPermission('notes:delete'), true, 'The permission "*"');
          assertSame(
            commands.check({ roles: ['ADMIN'] }),
            false,
            'The role with the permission "*"',
          );
        });
      },
    },
    {
      id: 'SEC-40',
      level: 'must',
      title: 'An elevation gives its permissions until it expires.',
      run: () => {
        let now = 1000;
        const auth = authOf(
          {
            elevate: async ({ permissions, durationMs, reason }) => ({
              token: 'elevation-1',
              permissions,
              expiresAt: now + durationMs,
              reason,
            }),
          },
          { now: () => now },
        );
        return withSecurity({ auth }, async (security) => {
          const { commands } = security.auth;
          await commands.login('Ada');
          await commands.elevate(['notes:delete'], 500, 'Old notes');
          assertSame(
            [
              commands.hasPermission('notes:delete'),
              commands.check({ permissions: ['notes:read', 'notes:delete'] }),
              commands.elevationToken('notes:delete'),
              commands.hasPermission('notes:share'),
            ],
            [true, true, 'elevation-1', false],
            'The permission, the check, the token and another permission',
          );
          assertSame(stateOf(security).elevations.length, 1, 'The number of elevations');
          now = 1500;
          assertSame(
            [commands.hasPermission('notes:delete'), commands.elevationToken('notes:delete')],
            [false, null],
            'The permission and the token at the end',
          );
          assertSame(stateOf(security).elevations, [], 'The list of elevations at the end');
        });
      },
    },
    {
      id: 'SEC-41',
      level: 'must',
      title:
        'An elevation belongs to one user: it ends with a sign-out and with the login of another user, and a late answer is dropped.',
      async run() {
        for (const signOut of [true, false]) {
          const answer = later<IElevation>();
          const given: IElevation = {
            token: 'elevation-1',
            permissions: ['notes:delete'],
            expiresAt: Number.MAX_SAFE_INTEGER,
            reason: 'test',
          };
          let calls = 0;
          const auth = authOf({
            elevate: () => (++calls === 1 ? Promise.resolve(given) : answer.ask()),
          });
          await withSecurity({ auth }, async (security) => {
            const { commands } = security.auth;
            await commands.login('Ada');
            await commands.elevate(['notes:delete'], 60_000, 'test');
            await commands.refresh();
            assertSame(
              commands.hasPermission('notes:delete'),
              true,
              'The permission after a refresh',
            );
            const late = assertThrows(
              () => commands.elevate(['notes:delete'], 60_000, 'test'),
              AuthNotSignedInError,
              'An answer for the user before',
            );
            await answer.asked();
            if (signOut) await commands.logout();
            await commands.login('Bob');
            answer.give(given);
            await late;
            assertSame(
              [commands.hasPermission('notes:delete'), stateOf(security).elevations],
              [false, []],
              `The permission and the elevations of the next user ${signOut ? 'after' : 'without'} a sign-out`,
            );
          });
        }
      },
    },
    {
      id: 'SEC-42',
      level: 'must',
      title:
        'elevate throws AuthNotSignedInError without a user, and AuthElevationUnavailableError without a handler.',
      run: () =>
        withSecurity({ auth: authOf() }, async ({ auth: { commands } }) => {
          const elevate = () => commands.elevate(['notes:delete'], 1000, 'test');
          await assertThrows(elevate, AuthNotSignedInError, 'elevate without a user');
          await commands.login('Ada');
          await assertThrows(elevate, AuthElevationUnavailableError, 'elevate without a handler');
        }),
    },
  ];
}
