/**
 * @fileoverview
 * @summary Makes the packages on JSR, and links each one to the repository. Run it one time, before the first release there.
 * @description
 * JSR trusts a workflow only for a package that exists and that names the repository. The website of
 * JSR has a form for that, one package at a time. This script does the same through the API:
 *
 * ```text
 *   for each package:  make it, when it is not there
 *                      set its description, its repository and the runtimes that it works on
 * ```
 *
 * Without `--apply`, the script only shows its plan. With it, the script shows an address of
 * jsr.io. A member of the scope opens it, and approves the script there. So nobody makes a token or
 * copies one. JSR gives the script an access of one hour, and the script keeps it in memory only.
 *
 * @example
 * Look at the plan
 * ```bash
 * pnpm release:jsr-setup
 * ```
 *
 * @example
 * Do it
 * ```bash
 * pnpm release:jsr-setup --apply
 * ```
 * @author MathAid
 */

import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

import { releasePackages, type IManifest } from './workspace-packages.ts';

/** The address of the API. */
const API = 'https://api.jsr.io';

/** The repository, in the words of the API. */
const REPOSITORY = Object.freeze({ owner: 'webkrnl', name: 'webkrnl' });

/** The most characters of a description. */
const DESCRIPTION_LIMIT = 250;

/** The runtimes that JSR knows. */
const RUNTIME_NAMES = Object.freeze(['browser', 'deno', 'node', 'workerd', 'bun'] as const);

/**
 * @summary Where a package works, in the order of the names of JSR: browsers, Deno, Node.js, Workers and Bun.
 * @description
 * `true` says that CI runs the package there. `false` says that it cannot work there, because it needs the
 * API of another runtime. `null` says that nobody tested it.
 */
export const RUNTIMES: Readonly<Record<string, readonly (boolean | null)[]>> = Object.freeze({
  core: [true, true, true, true, true],
  state: [true, true, true, null, true],
  security: [true, true, true, null, true],
  transport: [true, true, true, null, true],
  diagnostics: [true, true, true, null, true],
  branding: [true, true, true, null, true],
  platform: [true, true, true, null, true],
  vue: [true, null, true, null, null],
  react: [true, null, true, null, null],
  svelte: [true, null, true, null, null],
  angular: [true, null, true, null, null],
  'server-core': [false, true, true, true, true],
  'server-node': [false, null, true, false, null],
  'server-deno': [false, true, false, false, false],
  'server-bun': [false, false, false, false, true],
  'server-workers': [false, false, false, true, false],
  express: [false, null, true, false, null],
  nest: [false, null, true, false, null],
  next: [false, null, true, null, null],
  create: [false, null, true, false, null],
});

/**
 * @summary A request to the API.
 */
export interface IJsrRequest {
  /** What the request does, for the output. */
  readonly does: string;
  /** The method. */
  readonly method: 'POST' | 'PATCH';
  /** The path. */
  readonly path: string;
  /** The body. */
  readonly body: unknown;
}

/**
 * @summary Lists the requests that prepare one package. The first one makes it.
 *
 * @example
 * Example 1: The number of requests
 * ```ts
 * setupRequests(manifest).length; // 4
 * ```
 *
 * @example
 * Example 2: The first one
 * ```ts
 * setupRequests(manifest)[0]?.body; // { package: 'core' }
 * ```
 *
 * @param {IManifest} manifest The `package.json`.
 * @returns {IJsrRequest[]} The requests, in their order. The API takes one field in each change.
 * @throws {Error} When the description is too long for JSR, or when `RUNTIMES` does not have the package.
 */
export function setupRequests(manifest: IManifest): IJsrRequest[] {
  const [scope = '', name = ''] = manifest.name.slice(1).split('/');
  const { description = '' } = manifest;
  if (description.length > DESCRIPTION_LIMIT) {
    throw new Error(`The description of ${manifest.name} has more than 250 characters.`);
  }
  const runtimes = RUNTIMES[name];
  if (runtimes === undefined) {
    throw new Error(`RUNTIMES has no record for ${manifest.name}.`);
  }
  const path = `/scopes/${scope}/packages/${name}`;
  const change = (does: string, body: unknown): IJsrRequest => ({
    does,
    method: 'PATCH',
    path,
    body,
  });
  return [
    {
      does: 'make the package',
      method: 'POST',
      path: `/scopes/${scope}/packages`,
      body: { package: name },
    },
    change('set the description', { description }),
    change('link the repository', { githubRepository: REPOSITORY }),
    change('set the runtimes', {
      runtimeCompat: Object.fromEntries(
        RUNTIME_NAMES.map((runtime, index) => [runtime, runtimes[index] ?? null]),
      ),
    }),
  ];
}

/**
 * @summary What {@linkcode askForAccess} needs from outside.
 */
export interface IAccessTools {
  /** Sends a request. */
  readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
  /** Waits for a number of milliseconds. */
  readonly wait: (milliseconds: number) => Promise<unknown>;
  /** Shows a line to the person. */
  readonly tell: (line: string) => void;
}

/**
 * @summary Asks the person to approve this script on jsr.io, and returns the access.
 * @description
 * This is the sign-in that `deno publish` uses too:
 *
 * ```text
 *   script  -- hash of a secret -->  JSR        JSR answers with a code
 *   person  -- approves the code ->  jsr.io     in the browser, in 10 minutes
 *   script  -- the secret -------->  JSR        JSR answers with an access of one hour
 * ```
 *
 * The page on jsr.io says "Full access". JSR has no smaller permission that can make a package.
 *
 * @example
 * Example 1: In the terminal
 * ```ts
 * const access = await askForAccess({ fetch, wait: sleep, tell: console.log });
 * ```
 *
 * @example
 * Example 2: In a test, with a JSR that approves at once
 * ```ts
 * await askForAccess({ fetch: fakeJsr, wait: async () => {}, tell: () => {} });
 * ```
 *
 * @param {IAccessTools} tools The network, the clock and the terminal.
 * @returns {Promise<string>} The access, for the `authorization` header. Do not show it or write it to a file.
 * @throws {Error} When the person says no, or does not answer in time.
 */
export async function askForAccess({ fetch, wait, tell }: IAccessTools): Promise<string> {
  const send = (path: string, body: unknown): Promise<Response> =>
    fetch(API + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  const verifier = randomUUID();
  const challenge = createHash('sha256').update(verifier).digest('base64');
  const start = await send('/authorizations', { challenge });
  if (!start.ok) {
    throw new Error(`JSR did not start the sign-in (${start.status}).`);
  }
  const { verificationUrl, code, exchangeToken, pollInterval, expiresAt } =
    (await start.json()) as Readonly<Record<string, string>>;
  tell('Open this address, and approve the script:');
  tell(`  ${verificationUrl}?code=${code}`);
  tell('The page says "Full access". The access ends after one hour.');
  while (Date.now() < Date.parse(expiresAt ?? '')) {
    await wait(Number(pollInterval) * 1000);
    const answer = await send('/authorizations/exchange', { exchangeToken, verifier });
    const body = (await answer.json()) as Readonly<Record<string, string>>;
    if (answer.ok && body['token'] !== undefined) {
      return body['token'];
    }
    if (body['code'] !== 'authorizationPending') {
      throw new Error(`JSR did not give the access: ${body['message'] ?? answer.status}`);
    }
  }
  throw new Error('Nobody approved the script in time. Run it again.');
}

/**
 * @summary Runs the command.
 * @param {readonly string[]} args The arguments.
 * @returns {Promise<number>} The exit code.
 */
async function main(args: readonly string[]): Promise<number> {
  const isApply = args.includes('--apply');
  const packages = releasePackages();
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (isApply) {
    const scope = packages[0]?.manifest.name.slice(1).split('/')[0] ?? '';
    if ((await fetch(`${API}/scopes/${scope}`)).status === 404) {
      console.error(`problem: Make the scope "${scope}" first, at https://jsr.io/new.`);
      return 1;
    }
    const access = await askForAccess({ fetch, wait: sleep, tell: (line) => console.log(line) });
    headers['authorization'] = `Bearer ${access}`;
  }
  let failed = 0;
  for (const { manifest } of packages) {
    console.log(manifest.name);
    const requests = setupRequests(manifest);
    const page = requests[1]?.path ?? '';
    const isThere = isApply && (await fetch(API + page)).ok;
    for (const { does, method, path, body } of requests) {
      if (!isApply) {
        console.log(`  would ${does}: ${method} ${path} ${JSON.stringify(body)}`);
        continue;
      }
      if (method === 'POST' && isThere) {
        console.log('  the package is there already');
        continue;
      }
      const answer = await fetch(API + path, { method, headers, body: JSON.stringify(body) });
      console.log(`  ${answer.ok ? 'ok  ' : 'FAIL'} ${does}`);
      if (!answer.ok) {
        failed += 1;
        console.error(`       ${answer.status} ${(await answer.text()).slice(0, 300)}`);
      }
    }
  }
  if (!isApply) {
    console.log('\nNothing was changed. Add --apply to do it.');
  } else if (failed > 0) {
    console.error(`\n${failed} steps failed. You can run it again, or use the settings on jsr.io.`);
  }
  return failed === 0 ? 0 : 1;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    console.error(`problem: ${(error as Error).message}`);
    process.exitCode = 1;
  }
}
