/**
 * @fileoverview
 * @summary The public Worker: the docs, the sign-in with GitHub, and the internal pages for a signed-in reader.
 * @description
 * Cloudflare gives a public file without this code. The code runs for these addresses:
 *
 * ```text
 *   /auth/login      --> GitHub asks the reader --> /auth/callback --> a cookie --> back to the page
 *   /auth/session    the cookie --> a token for 10 minutes, for the script of the page
 *   /auth/logout     removes the cookie
 *   /protected/...   the token --> the private Worker --> the file
 *   /folder/         index.html of the folder
 * ```
 *
 * The rules of `/protected/` are in `packages/protected/openapi.json`. The site and the content are on
 * one origin, so no answer has a CORS header, and another site cannot read one.
 *
 * GitHub gets no scope, so the token of GitHub can read only what is public. The Worker uses it one time,
 * and keeps it nowhere.
 * @author MathAid
 */

import { open, randomText, seal, SettingError, toBase64Url } from './session.ts';
import type {
  IGitHubAddresses,
  IGitHubAnswers,
  IReader,
  ISignInState,
  ISiteEnv,
} from './site.types.ts';

/** The addresses of GitHub. */
const GITHUB: IGitHubAddresses = Object.freeze({
  authorize: 'https://github.com/login/oauth/authorize',
  token: 'https://github.com/login/oauth/access_token',
  user: 'https://api.github.com/user',
});

/** The start of the addresses of the pictures on GitHub. The number of the account follows. */
const PICTURES = 'https://avatars.githubusercontent.com/u/';

/** The start of the addresses of the internal files. `signIn.content` of the config names it. */
const PROTECTED = '/protected/';

/** The cookie of the session. `__Host-` makes the browser refuse one that another host sets. */
const SESSION_COOKIE = '__Host-webkrnl-session';

/** The cookie of the state. */
const STATE_COOKIE = '__Host-webkrnl-state';

/** The lifetime of a state and of an access token: 10 minutes, in seconds. */
const SHORT = 600;

/** The lifetime of a session: 7 days, in seconds. */
const LONG = 604_800;

/** The longest time for an answer of GitHub, in milliseconds. */
const TIMEOUT = 10_000;

/**
 * The security headers of every answer of this code. `_headers` has the ones of the public files. An answer
 * is never a page with a script, so the policy allows nothing.
 */
const SECURITY = Object.freeze({
  'strict-transport-security': 'max-age=31536000',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'same-origin',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
});

/** The headers of an answer that no cache can keep. */
const HEADERS = Object.freeze({ ...SECURITY, 'cache-control': 'no-store' });

/**
 * @summary Makes an answer with text.
 * @param {number} status The status.
 * @param {string} text The text.
 * @param {Readonly<Record<string, string>>} [headers] More headers.
 * @returns {Response} The answer.
 */
function plain(
  status: number,
  text: string,
  headers: Readonly<Record<string, string>> = {},
): Response {
  return new Response(`${text}\n`, {
    status,
    headers: { ...HEADERS, 'content-type': 'text/plain; charset=utf-8', ...headers },
  });
}

/**
 * @summary Writes a cookie that no script can read.
 * @param {string} name The name.
 * @param {string} value The value.
 * @param {number} seconds The lifetime. 0 removes the cookie.
 * @returns {string} The value of the header `Set-Cookie`.
 */
function cookie(name: string, value: string, seconds: number): string {
  return `${name}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Lax`;
}

/**
 * @summary Reads a cookie of a request.
 * @param {Request} request The request.
 * @param {string} name The name.
 * @returns {string | undefined} The value.
 */
function cookieOf(request: Request, name: string): string | undefined {
  return request.headers
    .get('cookie')
    ?.split(/;\s*/)
    .find((part) => part.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

/**
 * @summary Returns a page of this site to go back to. Another site gives the start page.
 * @param {string | null} back The address that the page sent.
 * @param {URL} url The address of the request.
 * @returns {string} The path, the search and the anchor.
 */
function pageOf(back: string | null, url: URL): string {
  const page = URL.parse(back ?? '/', url.origin);
  // A path such as `/.//name` becomes `//name`, and a browser reads that as another host.
  return page === null || page.origin !== url.origin || page.pathname.startsWith('//')
    ? '/'
    : `${page.pathname}${page.search}${page.hash}`;
}

/**
 * @summary Tells if an account can read the internal pages.
 * @param {string} id The id of the GitHub account.
 * @param {ISiteEnv} env The settings.
 * @returns {boolean} `true` when `READERS` names it. An empty list allows nobody.
 */
function isReader(id: string, env: ISiteEnv): boolean {
  return (env.READERS ?? '').split(/[\s,]+/).includes(id) && id !== '';
}

/** The mark of WebKrnl (brand/), with the colors of the light and the dark theme. */
const MARK =
  '<svg viewBox="0 0 104 104" width="56" height="56" aria-hidden="true">' +
  '<rect width="104" height="104" rx="10" style="fill:light-dark(#1f2124,#e4e5e7)"/>' +
  '<rect x="8" y="8" width="58" height="58" rx="8" style="fill:light-dark(#55585e,#a9adb3)"/>' +
  '<rect x="16" y="16" width="34" height="34" rx="6" style="fill:light-dark(#cdd0d4,#43474d)"/>' +
  '<rect x="24" y="24" width="16" height="16" rx="3" style="fill:light-dark(#3f8a5c,#74b98e)"/></svg>';

/** The style of a page with one message: the colors of the site. */
const MESSAGE_STYLE =
  ':root{color-scheme:light dark}' +
  'body{font:1rem/1.5 system-ui,sans-serif;max-width:40rem;margin:15vh auto;padding:0 1rem;' +
  'background:light-dark(#f3f4f5,#17191c);color:light-dark(#1f2124,#e4e5e7)}' +
  'a{color:light-dark(#1f5a37,#74b98e)}';

/**
 * @summary Shows a page with one message, for a sign-in that did not work.
 * @param {number} status The status.
 * @param {string} message The message.
 * @param {string} back The page to go back to.
 * @returns {Response} The answer.
 */
function messagePage(status: number, message: string, back: string): Response {
  const safe = (text: string): string =>
    text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
  const html = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<meta name="color-scheme" content="light dark">
<title>Sign in · WebKrnl</title>
<style>${MESSAGE_STYLE}</style>
${MARK}
<h1>You are not signed in</h1>
<p>${safe(message)}</p>
<p><a href="${safe(back)}">Go back to the docs</a></p>
</html>
`;
  const answer = new Response(html, {
    status,
    headers: {
      ...HEADERS,
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy':
        "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    },
  });
  answer.headers.append('set-cookie', cookie(STATE_COOKIE, '', 0));
  return answer;
}

/**
 * @summary Sends the reader to GitHub.
 * @param {URL} url The address of the request.
 * @param {ISiteEnv} env The settings.
 * @param {IGitHubAddresses} github The addresses of GitHub.
 * @returns {Promise<Response>} The redirect, with the state in a cookie.
 * @throws {SettingError} When a setting is missing.
 */
async function login(url: URL, env: ISiteEnv, github: IGitHubAddresses): Promise<Response> {
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) {
    throw new SettingError('GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET are necessary.');
  }
  const state: ISignInState = {
    nonce: randomText(),
    verifier: randomText(),
    back: pageOf(url.searchParams.get('back'), url),
  };
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(state.verifier));
  const target = new URL(github.authorize);
  target.search = new URLSearchParams({
    client_id: env.GITHUB_CLIENT_ID,
    redirect_uri: `${url.origin}/auth/callback`,
    state: state.nonce,
    code_challenge: toBase64Url(new Uint8Array(hash)),
    code_challenge_method: 'S256',
  }).toString();
  const sealed = await seal('state', state, Date.now() + SHORT * 1000, env.SESSION_KEY);
  return new Response(null, {
    status: 302,
    headers: {
      ...HEADERS,
      location: target.href,
      'set-cookie': cookie(STATE_COOKIE, sealed, SHORT),
    },
  });
}

/**
 * @summary Asks GitHub who the reader is.
 * @param {string} code The code that GitHub gave.
 * @param {ISignInState} state The state of the sign-in.
 * @param {URL} url The address of the request.
 * @param {ISiteEnv} env The settings.
 * @param {IGitHubAddresses} github The addresses of GitHub.
 * @returns {Promise<IReader | undefined>} The reader, or `undefined` when GitHub refuses.
 */
async function askGitHub(
  code: string,
  state: ISignInState,
  url: URL,
  env: ISiteEnv,
  github: IGitHubAddresses,
): Promise<IReader | undefined> {
  const headers = { accept: 'application/json', 'user-agent': 'webkrnl-docs' };
  const tokenAnswer = await fetch(github.token, {
    method: 'POST',
    headers,
    body: new URLSearchParams({
      client_id: env.GITHUB_CLIENT_ID ?? '',
      client_secret: env.GITHUB_CLIENT_SECRET ?? '',
      code,
      redirect_uri: `${url.origin}/auth/callback`,
      code_verifier: state.verifier,
    }),
    signal: AbortSignal.timeout(TIMEOUT),
  });
  // GitHub answers 200 for a wrong code too, with "error" in place of the token.
  const { access_token: token } = tokenAnswer.ok
    ? ((await tokenAnswer.json()) as IGitHubAnswers)
    : {};
  if (token === undefined) {
    return undefined;
  }
  const userAnswer = await fetch(github.user, {
    headers: { ...headers, authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!userAnswer.ok) {
    return undefined;
  }
  const user = (await userAnswer.json()) as IGitHubAnswers;
  return typeof user.id === 'number' && typeof user.login === 'string'
    ? { id: String(user.id), name: user.login }
    : undefined;
}

/**
 * @summary Ends the sign-in: checks the state, asks GitHub, and sets the cookie of the session.
 * @param {Request} request The request.
 * @param {URL} url Its address.
 * @param {ISiteEnv} env The settings.
 * @param {IGitHubAddresses} github The addresses of GitHub.
 * @returns {Promise<Response>} The redirect to the page, or a page with the reason.
 * @throws {SettingError} When a setting is missing.
 */
async function callback(
  request: Request,
  url: URL,
  env: ISiteEnv,
  github: IGitHubAddresses,
): Promise<Response> {
  const state = await open<ISignInState>('state', cookieOf(request, STATE_COOKIE), env.SESSION_KEY);
  if (state === undefined || url.searchParams.get('state') !== state.nonce) {
    return messagePage(400, 'This sign-in is too old, or it started in another browser.', '/');
  }
  const code = url.searchParams.get('code');
  const reader = code === null ? undefined : await askGitHub(code, state, url, env, github);
  if (reader === undefined) {
    return messagePage(403, 'GitHub did not confirm the sign-in.', state.back);
  }
  if (!isReader(reader.id, env)) {
    return messagePage(
      403,
      `The GitHub account "${reader.name}" cannot read the internal pages. The owner of the site has the list of the readers.`,
      state.back,
    );
  }
  const session = await seal('session', reader, Date.now() + LONG * 1000, env.SESSION_KEY);
  const answer = new Response(null, { status: 302, headers: { ...HEADERS, location: state.back } });
  answer.headers.append('set-cookie', cookie(SESSION_COOKIE, session, LONG));
  answer.headers.append('set-cookie', cookie(STATE_COOKIE, '', 0));
  return answer;
}

/**
 * @summary Gives the script of a page a token for the internal files.
 * @param {Request} request The request.
 * @param {ISiteEnv} env The settings.
 * @returns {Promise<Response>} The session, or 401. A reader who is not in the list any more gets 401 too.
 * @throws {SettingError} When a setting is missing.
 */
async function session(request: Request, env: ISiteEnv): Promise<Response> {
  const reader = await open<IReader>('session', cookieOf(request, SESSION_COOKIE), env.SESSION_KEY);
  if (reader === undefined || !isReader(reader.id, env)) {
    return plain(401, 'There is no session.');
  }
  const { id, name } = reader;
  const end = Date.now() + SHORT * 1000;
  return Response.json(
    {
      // The header shows 24 pixels, so 72 are enough for a screen with a density of 3.
      user: { id, name, picture: `${PICTURES}${id}?s=72`, roles: [], permissions: [], level: 0 },
      accessToken: await seal('access', { id }, end, env.SESSION_KEY),
      // The cookie renews the session, so the page has nothing that can do it.
      refreshToken: 'cookie',
      accessExpiresAt: end,
    },
    { headers: HEADERS },
  );
}

/**
 * @summary Gives an internal file to a reader with a token.
 * @param {Request} request The request.
 * @param {URL} url Its address.
 * @param {ISiteEnv} env The settings.
 * @returns {Promise<Response>} The file, 401 with no valid token, or 404.
 * @throws {SettingError} When a setting is missing.
 */
async function content(request: Request, url: URL, env: ISiteEnv): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return plain(405, 'Method not allowed.', { allow: 'GET, HEAD' });
  }
  const token = /^Bearer +([\w.~+/-]+=*)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  const reader = await open<Pick<IReader, 'id'>>('access', token, env.SESSION_KEY);
  // The check of the token is first, so a stranger does not learn which files exist.
  if (reader === undefined || !isReader(reader.id, env)) {
    const reason = token === undefined ? 'Bearer' : 'Bearer error="invalid_token"';
    return plain(401, 'Sign in to read this file.', { 'www-authenticate': reason });
  }
  const path = url.pathname.slice(PROTECTED.length);
  let parts: string[];
  try {
    parts = decodeURIComponent(path).split('/');
  } catch {
    return plain(404, 'Not found.');
  }
  if (parts.some((part) => part.startsWith('.') || part.includes('\\'))) {
    return plain(404, 'Not found.');
  }
  const tag = request.headers.get('if-none-match');
  const address = new URL('https://internal.invalid');
  address.pathname = `/${path}`;
  const file = await env.INTERNAL.fetch(
    new Request(address, {
      method: request.method,
      ...(tag === null ? {} : { headers: { 'if-none-match': tag } }),
    }),
  );
  if (file.status !== 200 && file.status !== 304) {
    return plain(404, 'Not found.');
  }
  const headers = new Headers({
    ...HEADERS,
    'cache-control': 'private, no-cache',
    vary: 'Authorization',
  });
  for (const name of ['content-type', 'etag']) {
    const value = file.headers.get(name);
    if (value !== null) {
      headers.set(name, value);
    }
  }
  return new Response(file.status === 304 ? null : file.body, { status: file.status, headers });
}

/**
 * @summary Gives the start page of a folder, as a usual web server does.
 * @param {URL} url The address of the request.
 * @param {ISiteEnv} env The settings.
 * @returns {Promise<Response>} `index.html`, a redirect to the folder, or 404.
 */
async function folder(url: URL, env: ISiteEnv): Promise<Response> {
  const isFolder = url.pathname.endsWith('/');
  // Only `pathname` keeps a path such as `//name` as a path. In a new address, it is the name of a host.
  const index = new URL(url.origin);
  index.pathname = `${url.pathname}${isFolder ? '' : '/'}index.html`;
  const page = await env.ASSETS.fetch(new Request(index));
  if (page.status !== 200) {
    return plain(404, 'Not found.');
  }
  // The address has the origin, so a path such as `//name` cannot send the reader to another host.
  return isFolder
    ? page
    : new Response(null, {
        status: 301,
        headers: { ...SECURITY, location: `${url.origin}${url.pathname}/${url.search}` },
      });
}

/**
 * @summary Tells if a request comes from a page of this site, or from a program that is not a browser.
 * @param {Request} request The request.
 * @param {URL} url Its address.
 * @returns {boolean} `false` when a page of another site sent it.
 */
function isOwnPage(request: Request, url: URL): boolean {
  const site = request.headers.get('sec-fetch-site');
  const origin = request.headers.get('origin');
  return (site === null || site === 'same-origin') && (origin === null || origin === url.origin);
}

/**
 * @summary Answers a request that no public file answers.
 * @param {Request} request The request.
 * @param {ISiteEnv} env The settings.
 * @param {IGitHubAddresses} [github] The addresses of GitHub. The tests use others.
 * @returns {Promise<Response>} The answer. It never throws.
 */
export async function answer(
  request: Request,
  env: ISiteEnv,
  github: IGitHubAddresses = GITHUB,
): Promise<Response> {
  const url = new URL(request.url);
  try {
    switch (url.pathname) {
      case '/auth/login':
        return await login(url, env, github);
      case '/auth/callback':
        return await callback(request, url, env, github);
      case '/auth/session':
        return isOwnPage(request, url)
          ? await session(request, env)
          : plain(403, 'Only a page of this site can ask.');
      case '/auth/logout':
        return request.method === 'POST' && isOwnPage(request, url)
          ? new Response(null, {
              status: 204,
              headers: { ...HEADERS, 'set-cookie': cookie(SESSION_COOKIE, '', 0) },
            })
          : plain(405, 'Send POST from a page of this site.', { allow: 'POST' });
      default:
    }
    if (url.pathname.startsWith(PROTECTED)) {
      return await content(request, url, env);
    }
    return await folder(url, env);
  } catch (error) {
    // The log has the kind of the error and a message with no secret. The reader gets neither.
    const kind = error instanceof Error ? error.name : 'unknown';
    const message = error instanceof SettingError ? error.message : '';
    console.error(JSON.stringify({ event: 'error', path: url.pathname, kind, message }));
    return plain(500, 'The server has a problem. Try again later.');
  }
}

export default {
  fetch: (request: Request, env: ISiteEnv): Promise<Response> => answer(request, env),
};
