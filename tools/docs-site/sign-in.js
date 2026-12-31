/**
 * @fileoverview
 * @summary The sign-in handlers of the site of WebKrnl. They run in the browser, so they hold no secret.
 * @description
 * The Worker in `src/site.ts` answers. The session is in a cookie that no script can read, and the page
 * keeps a token for 10 minutes in its memory.
 * @author MathAid
 */

const ask = async () => {
  const response = await fetch('/auth/session', { headers: { accept: 'application/json' } });
  if (response.status === 401) {
    return null;
  }
  if (!response.ok) {
    throw new Error(`The sign-in answers ${response.status}.`);
  }
  return response.json();
};

export const handlers = {
  login: () => {
    const { pathname, search, hash } = location;
    location.assign(`/auth/login?back=${encodeURIComponent(pathname + search + hash)}`);
    // The browser leaves this page, so there is no answer to wait for.
    return new Promise(() => {});
  },
  refresh: async () => {
    const session = await ask();
    if (session === null) {
      throw new Error('The session has ended.');
    }
    return session;
  },
  restore: ask,
  logout: () => fetch('/auth/logout', { method: 'POST' }),
};
