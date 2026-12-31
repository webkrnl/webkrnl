/**
 * @fileoverview
 * @summary Publishes the website of WebKrnl: checks the files, deploys both Workers, and checks the live site.
 * @description
 * ```text
 *   node scripts/docs-site.ts prepare         checks docs-site/site and docs-site/site-protected
 *   node scripts/docs-site.ts deploy          the private Worker first, then the public one with its secrets
 *   node scripts/docs-site.ts live [address]  asks the site, as a reader with no account
 * ```
 *
 * `prepare` stops the deploy when a line of an internal document is in a public file. The build does not
 * put one there. This check is a second one, because nobody can take back a page that was public. Then it
 * writes the security headers and the redirect of the root (`docs-headers.ts`).
 *
 * The script writes only the name of a document and the number of a line, because everybody can read
 * the log of a job.
 * @author MathAid
 */

import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, relative, sep } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

import { docsAddress } from './docs-address.ts';
import { siteHeaders, siteRedirects } from './docs-headers.ts';
import { ROOT, runProgram } from './workspace-packages.ts';

/** The clone of the private repository. */
const INTERNAL = join(ROOT, 'docs', 'internal');

/** The folder of the public files. */
const PUBLIC = join(ROOT, 'docs-site', 'site');

/** The folder of the internal pages. */
const PROTECTED = join(ROOT, 'docs-site', 'site-protected');

/** The most files of a Worker on the free plan of Cloudflare. */
const FILE_LIMIT = 20_000;

/** The largest file of a Worker, in bytes. */
const SIZE_LIMIT = 25 * 1024 * 1024;

/** The fewest characters of a text that the check looks for. A shorter one is also in other places by chance. */
const TEXT_LENGTH = 40;

/** The files with text. */
const TEXT_FILES = new Set(['.html', '.js', '.json', '.css', '.svg', '.txt', '.xml', '.md', '.ts']);

/** The longest time for an answer of the live site, in milliseconds. */
const TIMEOUT = 20_000;

/** How often `live` asks again. A new Worker needs some seconds before every place in the world has it. */
const ATTEMPTS = 6;

/** The time between two tries, in milliseconds. */
const PAUSE = 10_000;

/** The headers that each file of the live site must have. */
const SECURITY_HEADERS = Object.freeze([
  'strict-transport-security',
  'x-content-type-options',
  'referrer-policy',
  'content-security-policy',
]);

/** The base of the hash in {@linkcode findTexts}. */
const HASH_BASE = 0x01000193;

/** The entries of the table in {@linkcode findTexts}, a power of two. */
const FILTER_SIZE = 1 << 20;

/** The secrets of the public Worker, and the secret of GitHub that has each one. A secret of GitHub cannot start with `GITHUB_`. */
const SECRETS = Object.freeze({
  GITHUB_CLIENT_ID: 'DOCS_GITHUB_CLIENT_ID',
  GITHUB_CLIENT_SECRET: 'DOCS_GITHUB_CLIENT_SECRET',
  SESSION_KEY: 'DOCS_SESSION_KEY',
  READERS: 'DOCS_READERS',
} as const);

/** The settings of Wrangler, and the secret of GitHub that has each one. */
const WRANGLER_SETTINGS = Object.freeze({
  CLOUDFLARE_API_TOKEN: 'CLOUDFLARE_API_TOKEN',
  CLOUDFLARE_ACCOUNT_ID: 'CLOUDFLARE_ACCOUNT_ID',
} as const);

/**
 * @summary A part of a line of an internal document.
 */
export interface IPrivateText {
  /** The document and the number of the line, such as `PLAN.md:12`. */
  readonly place: string;
  /** The longest part of the line that has no markup in it. */
  readonly text: string;
}

/**
 * @summary Writes a text in the form that both sides of the comparison have.
 * @param {string} text The text of a file, with or without HTML.
 * @returns {string} The text with no tags and no entities, and one space between the words.
 */
export function plainText(text: string): string {
  return text
    .replace(/<[^>]*>/g, '')
    .replaceAll('\\u003c', '<')
    .replace(/&(lt|gt|quot|#39|#x27|amp);/g, (_, name: string) =>
      name === 'lt'
        ? '<'
        : name === 'gt'
          ? '>'
          : name === 'quot'
            ? '"'
            : name === 'amp'
              ? '&'
              : "'",
    )
    .replaceAll('\\"', '"')
    .replace(/\s+/g, ' ');
}

/**
 * @summary Finds the texts of a Markdown document that a page shows as they are.
 * @param {string} name The name of the document.
 * @param {string} markdown The document.
 * @returns {IPrivateText[]} The longest part of each line that is long enough.
 */
export function privateTexts(name: string, markdown: string): IPrivateText[] {
  return markdown.split(/\r?\n/).flatMap((line, index) => {
    const parts = line
      .replace(/^\s*(?:\d+\.|[-+*])\s+/, '')
      .split(/\]\([^)]*\)|[[*_`|#<>\\]/)
      .map((part) => part.replace(/\s+/g, ' ').trim())
      .sort((first, second) => second.length - first.length);
    const [text = ''] = parts;
    return text.length < TEXT_LENGTH ? [] : [{ place: `${name}:${index + 1}`, text }];
  });
}

/**
 * @summary Finds the first file that has each text.
 * @description
 * It reads each file one time. A hash of the characters in a window goes through the file, and only a place
 * whose hash is the one of a text is compared. So the time does not grow with the number of texts.
 * @param {readonly string[]} texts The texts. None is empty.
 * @param {Iterable<readonly [string, string]>} files The files: the name and the content.
 * @returns {Map<string, string>} The name of the file, by the text. A text that no file has is not in it.
 */
export function findTexts(
  texts: readonly string[],
  files: Iterable<readonly [string, string]>,
): Map<string, string> {
  const found = new Map<string, string>();
  const width = Math.min(...texts.map((text) => text.length));
  const byHash = new Map<number, string[]>();
  /** Most places of a file fail in this table, and it is faster than the map. */
  const filter = new Uint8Array(FILTER_SIZE);
  for (const text of new Set(texts)) {
    let hash = 0;
    for (let index = 0; index < width; index++) {
      hash = (Math.imul(hash, HASH_BASE) + text.charCodeAt(index)) | 0;
    }
    byHash.set(hash, [...(byHash.get(hash) ?? []), text]);
    filter[hash & (FILTER_SIZE - 1)] = 1;
  }
  let first = 1;
  for (let index = 1; index < width; index++) {
    first = Math.imul(first, HASH_BASE);
  }
  for (const [name, content] of files) {
    let hash = 0;
    for (let end = 0; end < content.length; end++) {
      if (end >= width) {
        hash = (hash - Math.imul(first, content.charCodeAt(end - width))) | 0;
      }
      hash = (Math.imul(hash, HASH_BASE) + content.charCodeAt(end)) | 0;
      if (end < width - 1 || filter[hash & (FILTER_SIZE - 1)] === 0) {
        continue;
      }
      for (const text of byHash.get(hash) ?? []) {
        if (!found.has(text) && content.startsWith(text, end - width + 1)) {
          found.set(text, name);
        }
      }
    }
  }
  return found;
}

/**
 * @summary Finds the private texts that a public file has.
 * @param {readonly IPrivateText[]} texts The private texts.
 * @param {ReadonlyMap<string, string>} files The public files: the path and the text of {@linkcode plainText}.
 * @param {string} known The text that everybody can read already, such as the public repository.
 * @returns {string[]} One line for each leak, with the place in the document and the public file.
 */
export function findLeaks(
  texts: readonly IPrivateText[],
  files: ReadonlyMap<string, string>,
  known: string,
): string[] {
  const all = texts.map(({ text }) => text);
  const open = findTexts(all, [['known', known]]);
  const found = findTexts(all, files);
  return texts.flatMap(({ place, text }) => {
    const file = open.has(text) ? undefined : found.get(text);
    return file === undefined ? [] : [`${place} is in ${file}`];
  });
}

/**
 * @summary Lists the files of a folder and of its folders.
 * @param {string} folder The folder.
 * @returns {string[]} The absolute paths. The folder `.git` is not in the list.
 */
function filesOf(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((path) => !path.includes(`${sep}.git${sep}`));
}

/**
 * @summary Reads the path and the text of every file that Git has in the public repository.
 * @returns {string} The paths and the texts. A comment has no backticks, because a page shows none.
 * @throws {Error} When Git does not answer.
 */
function publicRepository(): string {
  const { stdout, status } = spawnSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' });
  if (status !== 0) {
    throw new Error('Git does not list the files of the repository.');
  }
  const paths = stdout.split('\0');
  const texts = paths
    .filter((path) => TEXT_FILES.has(extname(path)) && existsSync(join(ROOT, path)))
    // A comment that goes over two lines has a star before the second one.
    .map((path) =>
      readFileSync(join(ROOT, path), 'utf8')
        .replace(/\n\s*\* ?/g, ' ')
        .replace(/\s+/g, ' '),
    );
  return [...paths, ...texts, ...texts.map((text) => text.replaceAll('`', ''))].join('\n');
}

/**
 * @summary Checks both folders, and adds the headers and the redirects of the site.
 * @returns {string[]} The problems. An empty list means that the deploy can start.
 */
function prepare(): string[] {
  const missing = [INTERNAL, PUBLIC, PROTECTED].filter((folder) => !existsSync(folder));
  if (missing.length > 0) {
    return missing.map((folder) => `The folder ${relative(ROOT, folder)} is missing.`);
  }
  const documents = filesOf(INTERNAL).filter((path) => path.endsWith('.md'));
  const open = filesOf(PUBLIC);
  const closed = filesOf(PROTECTED);
  const problems: string[] = [];

  for (const [name, list] of [
    ['public', open],
    ['protected', closed],
  ] as const) {
    if (list.length > FILE_LIMIT) {
      problems.push(
        `The ${name} folder has ${list.length} files, and Cloudflare takes ${FILE_LIMIT}. Set a lower "releases.limit" in tsdocurator.site.ts.`,
      );
    }
    for (const path of list.filter((file) => statSync(file).size > SIZE_LIMIT)) {
      problems.push(`${relative(ROOT, path)} is larger than 25 MiB.`);
    }
  }

  const texts = documents.flatMap((path) =>
    privateTexts(relative(INTERNAL, path).replaceAll(sep, '/'), readFileSync(path, 'utf8')),
  );
  const read = (paths: readonly string[]): Map<string, string> =>
    new Map(
      paths
        .filter((path) => TEXT_FILES.has(extname(path)))
        .map((path) => [relative(ROOT, path), plainText(readFileSync(path, 'utf8'))]),
    );
  const known = publicRepository();
  const leaks = findLeaks(texts, read(open), known);
  problems.push(...leaks.slice(0, 20).map((leak) => `An internal text is public: ${leak}`));

  // A check that finds nothing proves something only when it finds the same texts in the other folder.
  const seen = findLeaks(texts, read(closed), known).length;
  const wanted = findLeaks(texts, new Map(texts.map(({ text }) => [text, text])), known).length;
  if (documents.length === 0 || seen < wanted * 0.9) {
    problems.push(`The protected folder has only ${seen} of ${wanted} internal texts.`);
  }
  const headers = siteHeaders(
    readFileSync(join(ROOT, 'tools', 'docs-site', '_headers'), 'utf8'),
    new Map(
      open
        .map((path) => [relative(PUBLIC, path).replaceAll(sep, '/'), path] as const)
        .filter(
          ([name]) =>
            name.endsWith('.html') || /^[^/]+\/assets\/(?:js\/base\.js|css\/site\.css)$/.test(name),
        )
        .map(([name, path]) => [name, readFileSync(path, 'utf8')]),
    ),
  );
  problems.push(...headers.problems.slice(0, 20));
  if (problems.length === 0) {
    writeFileSync(join(PUBLIC, '_headers'), headers.text);
    writeFileSync(
      join(PUBLIC, '_redirects'),
      siteRedirects(readFileSync(join(PUBLIC, 'index.html'), 'utf8')),
    );
    for (const folder of [PUBLIC, PROTECTED]) {
      writeFileSync(join(folder, '.assetsignore'), '.tsdocurator-output\n');
    }
    console.log(
      `${documents.length} internal documents, ${wanted} texts: ${seen} in the protected files, 0 in the ${open.length} public files.`,
    );
  }
  return problems;
}

/**
 * @summary The secrets of the public Worker, and what is wrong with them.
 */
export interface IWorkerSecrets {
  /** The values, by their name in the Worker. */
  readonly secrets: Readonly<Record<string, string>>;
  /** The problems. A problem names a secret, and never shows its value. */
  readonly problems: string[];
}

/**
 * @summary Reads the secrets of the public Worker from the environment.
 * @param {Readonly<Record<string, string | undefined>>} env The environment.
 * @returns {IWorkerSecrets} The secrets, and the problems.
 */
export function workerSecrets(env: Readonly<Record<string, string | undefined>>): IWorkerSecrets {
  const secrets: Record<string, string> = {};
  const problems: string[] = [];
  for (const [name, variable] of Object.entries(SECRETS)) {
    const value = (env[variable] ?? '').trim();
    secrets[name] = value;
    if (value === '') {
      problems.push(`The secret ${variable} is missing.`);
    }
  }
  if (secrets['SESSION_KEY'] !== '' && (secrets['SESSION_KEY'] ?? '').length < 32) {
    problems.push('The secret DOCS_SESSION_KEY needs 32 characters or more.');
  }
  if (secrets['READERS'] !== '' && !/^\d+(?:[\s,]+\d+)*$/.test(secrets['READERS'] ?? '')) {
    problems.push('The secret DOCS_READERS needs the numbers of GitHub accounts, not their names.');
  }
  return { secrets, problems };
}

/**
 * @summary Makes the environment of Wrangler.
 * @param {Readonly<Record<string, string | undefined>>} env The environment of the job.
 * @returns {Record<string, string | undefined>} The settings of Wrangler and all other variables, but none that starts with `DOCS_`.
 */
export function wranglerEnvironment(
  env: Readonly<Record<string, string | undefined>>,
): Record<string, string | undefined> {
  return {
    ...Object.fromEntries(Object.entries(env).filter(([name]) => !name.startsWith('DOCS_'))),
    ...Object.fromEntries(
      Object.entries(WRANGLER_SETTINGS).map(([name, secret]) => [name, (env[secret] ?? '').trim()]),
    ),
  };
}

/**
 * @summary Deploys both Workers with Wrangler.
 *
 * @description
 * The private Worker is first, because the public one names it. The secrets go through a file in a
 * temporary folder, which the function removes. So no command line and no log has them.
 *
 * @returns {string[]} The problems.
 */
function deploy(): string[] {
  const { secrets, problems } = workerSecrets(process.env);
  // Wrangler gets its own settings, and not the secrets of the sign-in.
  const env = wranglerEnvironment(process.env);
  for (const [name, secret] of Object.entries(WRANGLER_SETTINGS)) {
    if (env[name] === '') {
      problems.push(`The secret ${secret} is missing.`);
    }
  }
  if (problems.length > 0) {
    return problems;
  }
  const cwd = join(ROOT, 'tools', 'docs-site');
  const wrangler = join(cwd, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
  const folder = mkdtempSync(join(tmpdir(), 'webkrnl-site-'));
  try {
    const file = join(folder, 'secrets.json');
    writeFileSync(file, JSON.stringify(secrets), { mode: 0o600 });
    for (const args of [
      ['--config', 'wrangler.internal.jsonc'],
      ['--config', 'wrangler.jsonc', '--secrets-file', file],
    ]) {
      const { status } = runProgram(process.execPath, [wrangler, 'deploy', ...args], { cwd, env });
      if (status !== 0) {
        return [`Wrangler did not deploy ${args[1]}.`];
      }
    }
    return [];
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/**
 * @summary Asks the live site, as a reader with no account.
 * @param {string} address The address of the site.
 * @returns {Promise<string[]>} The problems.
 */
async function live(address: string): Promise<string[]> {
  const site = new URL('/', address);
  const page = filesOf(PROTECTED)
    .map((path) => relative(PROTECTED, path).replaceAll(sep, '/'))
    .find((path) => path.endsWith('/internal/ARCHITECTURE.html'));
  if (page === undefined) {
    return ['The protected folder has no page to ask for.'];
  }
  const problems: string[] = [];
  const ask = async (
    path: string,
    status: number,
    isRight: (answer: Response, text: string) => boolean = () => true,
    init: RequestInit = {},
  ): Promise<void> => {
    try {
      const answer = await fetch(new URL(path, site), {
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT),
        ...init,
      });
      const ok = answer.status === status && isRight(answer, await answer.text());
      console.log(`${ok ? 'ok  ' : 'FAIL'} ${path} ${answer.status}`);
      if (!ok) {
        problems.push(`${path} gives ${answer.status}, or a wrong answer.`);
      }
    } catch {
      problems.push(`${path} gives no answer.`);
    }
  };
  const isSafe = (answer: Response): boolean =>
    SECURITY_HEADERS.every((name) => answer.headers.has(name));
  const isRefusal = (answer: Response): boolean =>
    isSafe(answer) && answer.headers.get('www-authenticate')?.startsWith('Bearer') === true;

  await Promise.all([
    ask('/', 302, (answer) => /\/index\.html$/.test(answer.headers.get('location') ?? '')),
    ask('/versions.html', 200, isSafe),
    // The policy of a version has the hashes of its scripts.
    ask(
      `/${page}`,
      200,
      (answer, text) =>
        isSafe(answer) &&
        /'sha256-/.test(answer.headers.get('content-security-policy') ?? '') &&
        text.includes('Sign in to read this page'),
    ),
    ask(`/protected/${page}`, 401, isRefusal),
    ask(`/protected/${page}`, 401, isRefusal, { headers: { authorization: 'Bearer wrong.token' } }),
    ask('/protected/no-such-file.html', 401, isRefusal),
    ask('/auth/session', 401),
    ask('/auth/login', 302, (answer) =>
      (answer.headers.get('location') ?? '').startsWith(
        'https://github.com/login/oauth/authorize?',
      ),
    ),
    ask('/no-such-file.html', 404, isSafe),
  ]);
  return problems;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [command, address = docsAddress(process.env)] = process.argv.slice(2);
  let problems: string[];
  if (command === 'prepare') {
    problems = prepare();
  } else if (command === 'deploy') {
    problems = deploy();
  } else if (command === 'live' && URL.canParse(address)) {
    problems = await live(address);
    for (let attempt = 1; problems.length > 0 && attempt < ATTEMPTS; attempt += 1) {
      console.log('Ask again in 10 seconds.');
      await sleep(PAUSE);
      problems = await live(address);
    }
  } else {
    problems = ['Use "prepare", "deploy", or "live". For "live", you can give another address.'];
  }
  for (const problem of problems) {
    console.error(problem);
  }
  process.exitCode = problems.length === 0 ? 0 : 1;
}
