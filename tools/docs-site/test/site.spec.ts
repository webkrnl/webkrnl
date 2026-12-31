/**
 * @fileoverview
 * @summary Tests of the public Worker: the sign-in with GitHub, the readers, and the internal files.
 * @author MathAid
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { open, seal, SettingError } from '../src/session.ts';
import { answer } from '../src/site.ts';
import type { IFetcher, ISiteEnv } from '../src/site.types.ts';

/** The origin of the site. */
const SITE = 'https://docs.test';

/** The key of the signatures. */
const KEY = 'a key for the tests with 32 characters or more';

/** The internal page. */
const PAGE = '0.1.0/en/resources/docs/internal/PLAN.html';

/** The time of the tests. */
const NOW = Date.UTC(2026, 11, 28, 12);

/** The path of each request that reached the private Worker. */
let asked: string[] = [];

/** The account that GitHub knows. */
let account = { id: 4242, login: 'reader' };

/**
 * @summary Makes a folder of a Worker.
 * @param {Readonly<Record<string, string>>} files The text of each file, by its path.
 * @param {(path: string) => void} [onRequest] Gets each path.
 * @returns {IFetcher} The folder.
 */
function folderOf(
  files: Readonly<Record<string, string>>,
  onRequest?: (path: string) => void,
): IFetcher {
  return {
    fetch: (request) => {
      const path = new URL(request.url).pathname;
      onRequest?.(path);
      const text = files[path];
      return Promise.resolve(
        text === undefined
          ? new Response(null, { status: 404 })
          : new Response(text, { headers: { 'content-type': 'text/html', etag: '"1"' } }),
      );
    },
  };
}

/** The settings of the Worker. */
const ENV: ISiteEnv = {
  ASSETS: folderOf({ '/index.html': 'start', '/0.1.0/en/index.html': 'overview' }),
  INTERNAL: folderOf({ [`/${PAGE}`]: 'internal text' }, (path) => asked.push(path)),
  GITHUB_CLIENT_ID: 'client',
  GITHUB_CLIENT_SECRET: 'client secret',
  SESSION_KEY: KEY,
  READERS: '17, 4242',
};

/**
 * @summary Sends a request to the Worker.
 * @param {string} path The path.
 * @param {RequestInit} [init] The request.
 * @param {ISiteEnv} [env] The settings.
 * @returns {Promise<Response>} The answer.
 */
function ask(path: string, init: RequestInit = {}, env: ISiteEnv = ENV): Promise<Response> {
  return answer(new Request(`${SITE}${path}`, init), env);
}

/**
 * @summary Returns the cookies that an answer sets, as a browser sends them back.
 * @param {Response} response The answer.
 * @returns {string} The value of the header `cookie`. A cookie that the answer removes is not in it.
 */
function cookies(response: Response): string {
  return response.headers
    .getSetCookie()
    .filter((line) => !line.includes('Max-Age=0'))
    .map((line) => line.split(';')[0])
    .join('; ');
}

/**
 * @summary Signs in: the login, the answer of GitHub, and the callback.
 * @param {string} [back] The page to go back to.
 * @param {ISiteEnv} [env] The settings.
 * @returns {Promise<Response>} The answer of the callback.
 */
async function signIn(back = `/${PAGE}`, env: ISiteEnv = ENV): Promise<Response> {
  const login = await ask(`/auth/login?back=${encodeURIComponent(back)}`, {}, env);
  const state = new URL(login.headers.get('location') ?? '').searchParams.get('state') ?? '';
  return ask(
    `/auth/callback?code=good&state=${state}`,
    { headers: { cookie: cookies(login) } },
    env,
  );
}

/**
 * @summary Signs in, and asks for the token of a page.
 * @returns {Promise<string>} The access token.
 */
async function accessToken(): Promise<string> {
  const response = await ask('/auth/session', { headers: { cookie: cookies(await signIn()) } });
  return ((await response.json()) as Record<'accessToken', string>).accessToken;
}

beforeEach(() => {
  asked = [];
  account = { id: 4242, login: 'reader' };
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    if (url === 'https://github.com/login/oauth/access_token') {
      const isGood = (init.body as URLSearchParams).get('code') === 'good';
      return Promise.resolve(
        Response.json(isGood ? { access_token: 'gho_1' } : { error: 'bad_verification_code' }),
      );
    }
    return Promise.resolve(
      url === 'https://api.github.com/user' && headers.get('authorization') === 'Bearer gho_1'
        ? Response.json(account)
        : new Response(null, { status: 401 }),
    );
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('The sign-in', () => {
  it('sends the reader to GitHub with PKCE and with no scope', async () => {
    const response = await ask('/auth/login?back=/');
    const target = new URL(response.headers.get('location') ?? '');
    expect(response.status).toBe(302);
    expect(target.origin + target.pathname).toBe('https://github.com/login/oauth/authorize');
    expect([...target.searchParams.keys()]).toEqual([
      'client_id',
      'redirect_uri',
      'state',
      'code_challenge',
      'code_challenge_method',
    ]);
    expect(target.searchParams.get('redirect_uri')).toBe(`${SITE}/auth/callback`);
  });

  it('goes back to the page with a cookie that no script can read', async () => {
    const response = await signIn(`/${PAGE}?a=1#top`);
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(`/${PAGE}?a=1#top`);
    expect(response.headers.getSetCookie()[0]).toMatch(
      /^__Host-webkrnl-session=[\w-]+\.[\w-]+; Path=\/; Max-Age=604800; HttpOnly; Secure; SameSite=Lax$/,
    );
  });

  it.each([
    'https://evil.test/',
    '//evil.test/',
    '/\\evil.test/',
    '/.//evil.test/',
    '/a/..//evil.test/',
    'javascript:alert(1)',
  ])('does not send the reader to another site: %s', async (back) => {
    expect((await signIn(back)).headers.get('location')).toBe('/');
  });

  it('refuses a callback with no state, a wrong state, and an old state', async () => {
    const login = await ask('/auth/login');
    const state = new URL(login.headers.get('location') ?? '').searchParams.get('state') ?? '';
    const headers = { cookie: cookies(login) };
    expect((await ask(`/auth/callback?code=good&state=${state}`)).status).toBe(400);
    expect((await ask('/auth/callback?code=good&state=other', { headers })).status).toBe(400);
    vi.setSystemTime(NOW + 601_000);
    expect((await ask(`/auth/callback?code=good&state=${state}`, { headers })).status).toBe(400);
  });

  it('refuses a code that GitHub does not know', async () => {
    const login = await ask('/auth/login');
    const state = new URL(login.headers.get('location') ?? '').searchParams.get('state') ?? '';
    const headers = { cookie: cookies(login) };
    const response = await ask(`/auth/callback?code=bad&state=${state}`, { headers });
    expect(response.status).toBe(403);
    expect(cookies(response)).toBe('');
  });

  it('refuses an account that is not a reader, and shows its name as text', async () => {
    account = { id: 7, login: '<img src=x>' };
    const response = await signIn();
    const text = await response.text();
    expect(response.status).toBe(403);
    expect(cookies(response)).toBe('');
    expect(text).toContain('&lt;img src=x>');
    expect(text).not.toContain('<img');
  });

  it.each([
    ['', 'nobody'],
    [' , ', 'nobody'],
    ['42', 'only a part of the id'],
    ['reader', 'a name'],
  ])('lets nobody in when the list is %j: %s', async (READERS) => {
    expect((await signIn('/', { ...ENV, READERS })).status).toBe(403);
  });
});

describe('The session', () => {
  it('gives the page a token, and refuses a request with no cookie', async () => {
    const response = await ask('/auth/session', { headers: { cookie: cookies(await signIn()) } });
    expect(await response.json()).toMatchObject({
      user: {
        id: '4242',
        name: 'reader',
        picture: 'https://avatars.githubusercontent.com/u/4242?s=72',
      },
      accessExpiresAt: NOW + 600_000,
    });
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect((await ask('/auth/session')).status).toBe(401);
  });

  it('ends after 7 days, and when the reader is not on the list', async () => {
    const headers = { cookie: cookies(await signIn()) };
    expect((await ask('/auth/session', { headers }, { ...ENV, READERS: '17' })).status).toBe(401);
    vi.setSystemTime(NOW + 604_801_000);
    expect((await ask('/auth/session', { headers })).status).toBe(401);
  });

  it('gives another site no token and no way to sign out', async () => {
    const cookie = cookies(await signIn());
    const cross = { cookie, 'sec-fetch-site': 'cross-site' };
    expect((await ask('/auth/session', { headers: cross })).status).toBe(403);
    expect((await ask('/auth/logout', { method: 'POST', headers: cross })).status).toBe(405);
    expect((await ask('/auth/logout', { headers: { cookie } })).status).toBe(405);
    const own = { cookie, 'sec-fetch-site': 'same-origin', origin: SITE };
    const response = await ask('/auth/logout', { method: 'POST', headers: own });
    expect(response.status).toBe(204);
    expect(response.headers.get('set-cookie')).toContain(
      '__Host-webkrnl-session=; Path=/; Max-Age=0',
    );
  });
});

describe('The internal files', () => {
  it('gives a file to a reader, and no cache keeps it for another one', async () => {
    const headers = { authorization: `Bearer ${await accessToken()}` };
    const response = await ask(`/protected/${PAGE}`, { headers });
    expect(await response.text()).toBe('internal text');
    expect(response.headers.get('cache-control')).toBe('private, no-cache');
    expect(response.headers.get('vary')).toBe('Authorization');
    expect(response.headers.get('content-security-policy')).toBe(
      "default-src 'none'; frame-ancestors 'none'",
    );
    expect(response.headers.get('strict-transport-security')).toBe('max-age=31536000');
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('checks the token before the path, so a stranger does not learn which files exist', async () => {
    for (const path of [PAGE, 'no-such-file.html', '%zz', '.assetsignore']) {
      const response = await ask(`/protected/${path}`);
      expect(response.status).toBe(401);
      expect(response.headers.get('www-authenticate')).toBe('Bearer');
    }
    expect(asked).toEqual([]);
  });

  it('refuses a token that is old, changed, or for another use', async () => {
    const token = await accessToken();
    const [, signature] = token.split('.');
    const body = btoa(JSON.stringify({ id: '17', kind: 'access', end: NOW + 1e9 }));
    const later = NOW + 1e6;
    const wrong = [
      `${body}.${signature}`,
      token.slice(0, -2),
      'a.b.c',
      await seal('session', { id: '4242' }, later, KEY),
      await seal('access', { id: '4242' }, later, `${KEY} of another site`),
      await seal('access', { id: '7' }, later, KEY),
    ];
    for (const value of wrong) {
      const headers = { authorization: `Bearer ${value}` };
      expect((await ask(`/protected/${PAGE}`, { headers })).status).toBe(401);
    }
    vi.setSystemTime(NOW + 601_000);
    const headers = { authorization: `Bearer ${token}` };
    expect((await ask(`/protected/${PAGE}`, { headers })).status).toBe(401);
    expect(asked).toEqual([]);
  });

  it.each(['%2e%2e/secret', '..%2fsecret', 'a%5cb', '%zz', '.assetsignore', 'a/.git/config'])(
    'does not ask for a path that leaves the folder or that is hidden: %s',
    async (path) => {
      const headers = { authorization: `Bearer ${await accessToken()}` };
      const response = await ask(`/protected/${path}`, { headers });
      // The parser of the address resolves `%2e%2e/` itself, so that request is not for this folder at all.
      expect(response.status).toBe(404);
      expect(asked).toEqual([]);
    },
  );
});

describe('The public files and the settings', () => {
  it('gives the start page of a folder, and stays on this site', async () => {
    expect(await (await ask('/')).text()).toBe('start');
    expect((await ask('/0.1.0/en?a=1')).headers.get('location')).toBe(`${SITE}/0.1.0/en/?a=1`);
    expect((await ask('//evil.test')).status).toBe(404);
  });

  it('stops with no key or with a short one, and does not tell the reader why', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const response = await ask('/auth/login', {}, { ...ENV, SESSION_KEY: 'short' });
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain('SESSION_KEY');
    expect(log.mock.calls.join()).toContain('SESSION_KEY needs 32 characters');
    await expect(open('access', 'a.b', undefined)).rejects.toThrow(SettingError);
  });

  it('keeps the private Worker away from the internet', () => {
    const read = (name: string): Record<string, unknown> =>
      JSON.parse(
        readFileSync(join(import.meta.dirname, '..', name), 'utf8')
          .replace(/^\s*\/\/.*$/gm, '')
          .replace(/,(?=\s*[}\]])/g, ''),
      ) as Record<string, unknown>;
    const internal = read('wrangler.internal.jsonc');
    expect(internal).toMatchObject({
      workers_dev: false,
      preview_urls: false,
      assets: { directory: '../../docs-site/site-protected', run_worker_first: true },
    });
    expect(internal).not.toHaveProperty('routes');
    expect(read('wrangler.jsonc')).toMatchObject({
      preview_urls: false,
      assets: { directory: '../../docs-site/site', run_worker_first: ['/auth/*', '/protected/*'] },
      services: [{ binding: 'INTERNAL', service: internal['name'], entrypoint: 'files' }],
    });
  });
});
