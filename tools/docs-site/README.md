# The website of WebKrnl

The docs of WebKrnl on Cloudflare Workers. Everybody can read the docs. Only the readers in a list can read the internal documents, after a sign-in with GitHub.

```text
                      +-- /1.0.0/en/index.html   the public files. Cloudflare gives them, and no code runs.
  a browser --------->|
                      +-- /auth/...              src/site.ts: the sign-in with GitHub
                      +-- /protected/...         src/site.ts: checks the token
                                                   |
                                                   |  a service binding, inside Cloudflare
                                                   v
                                                 src/internal.ts: the internal files, with no address
```

This folder is not a package that you install. It uses the option `signIn` of [tsdocurator](https://github.com/tsdocurator/tsdocurator).

## Files

| File                               | Does                                                                          |
| ---------------------------------- | ----------------------------------------------------------------------------- |
| `wrangler.jsonc`                   | The public Worker `webkrnl`                                                   |
| `wrangler.internal.jsonc`          | The private Worker `webkrnl-internal`                                         |
| `src/site.ts`                      | The sign-in, and the check before each internal file                          |
| `src/session.ts`                   | The signed tokens                                                             |
| `src/internal.ts`                  | The code of the private Worker                                                |
| `sign-in.js`                       | The handlers of `signIn`. They run in the browser, so they hold no secret.    |
| `_headers`                         | The security headers of the public files                                      |
| `../../scripts/docs-headers.ts`    | Writes the policy of each version, and the redirect of the start page         |
| `../../tsdocurator.site.ts`        | The config of the build: the usual config, and `signIn`                       |
| `../../scripts/docs-site.ts`       | The check for leaks, the deploy, and the check of the live site               |
| `../../.github/workflows/docs.yml` | Does all of it after a push to `main` or to `docs/main`, and for each release |

Each deploy replaces all files of the site. So `docs/main` must have all of `main`, and the workflow stops when it does not.

## What protects the internal documents

- **They are not in the public files.** The build puts them in another folder. `pnpm site:prepare` looks for each long line of them in each public file, and stops the deploy when it finds one.
- **The private Worker has no address.** `workers_dev` and `preview_urls` are off, and it has no route. By a mistake in these settings, a request gets 404, because only the export `files` gives a file.
- **The token comes first.** A request with no valid token gets 401, also for a file that does not exist.
- **The cookie is not for scripts.** It is `HttpOnly`, and the key `SESSION_KEY` signs it. A page gets a token for 10 minutes, and keeps it in its memory.
- **The list has numbers.** The name of a GitHub account can go to another person, and its number cannot. An account that leaves the list loses the access at once.
- **GitHub gives no rights.** The OAuth app asks for no scope, so it can read only the public profile.

The names of the internal files are not a secret. A public page with the same name asks for the sign-in, and the search does not know its text.

## The security headers

Each file has these headers. `_headers` has the ones of the public files, and `src/site.ts` has the ones of its own answers.

- **`Strict-Transport-Security`**: a browser uses only HTTPS for the site.
- **`X-Content-Type-Options`**: a browser does not guess the type of a file.
- **`Referrer-Policy`**: another site gets only the address of the site, and not of the page.
- **`X-Frame-Options`** and `frame-ancestors`: another site cannot show a page in a frame.
- **`Content-Security-Policy`**: a page runs only the scripts of the site. It loads its fonts from Google Fonts, and one picture from GitHub: the one of the signed-in reader.

A page has at most one script and one style in its text. `pnpm site:prepare` puts their hashes in the policy. It stops the deploy when a page loads a file from a server that the policy does not name. The policy has no place for the playground, because this site has none.

The address `/` leads to the newest version. `pnpm site:prepare` writes this redirect in the file `_redirects`, so Cloudflare sends the reader to the page at once. A site with more than one language has no such file, because only the browser knows the language of the reader.

The pages load faster with two more headers. A browser keeps a font for one year (`Cache-Control`), because the address of the font has its version. And a browser loads the fonts of a page at the same time as the style sheet (`Link`). `pnpm site:prepare` writes the second one.

The site has one address, <https://webkrnl.mathaid.dev>. The domain is in the Cloudflare account, and the deploy makes its DNS record.

## Limits of the free plan

| What                      | Limit            | This site                                                       |
| ------------------------- | ---------------- | --------------------------------------------------------------- |
| Requests that run code    | 100,000 each day | Only the sign-in, the internal files, and the start of a folder |
| Requests for public files | No limit         | All other requests                                              |
| Files of one Worker       | 20,000           | About 2,300 for one version, so the site has 5 past releases    |
| Size of one file          | 25 MiB           | `pnpm site:prepare` checks it                                   |

## Try it on your computer

The build needs the clone of the private repository in `docs/internal/`. With no clone, the site has no internal documents.

```bash
pnpm site:build
pnpm site:prepare
```

Then start both Workers in this folder. The sign-in needs an OAuth app of GitHub with the callback `http://localhost:8787/auth/callback`. All other parts work without one:

```bash
pnpm exec wrangler dev -c wrangler.jsonc -c wrangler.internal.jsonc
```

The secrets for this go in the file `.dev.vars`, which Git ignores: `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `SESSION_KEY` and `READERS`. In another terminal:

```bash
pnpm site:live http://localhost:8787
```

The names of the secrets are in the file `.env.example` of the repository.
