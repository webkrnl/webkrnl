/**
 * @fileoverview
 * @summary Publishes the packages to a small JSR on this computer, and checks the imports of each file that Deno sends.
 * @description
 * A dry run of `deno publish` does not find a wrong import, because JSR gets the files after Deno changes
 * them. So this check runs the real command against a server of its own:
 *
 * ```text
 *   stageForJsr() --> deno publish, with JSR_URL = http://127.0.0.1:<port>/
 *                          |
 *                          v
 *                     the server keeps each archive --> findBrokenImports()
 *                                                   --> loadPackages(): Deno loads each entry point from the server
 * ```
 *
 * Nothing goes to jsr.io. The check needs a build (`pnpm build`) and Deno, in the path or in the variable
 * `DENO`.
 *
 * @example
 * After a build
 * ```bash
 * pnpm check:jsr
 * ```
 * @author MathAid
 */

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';

import { findBrokenImports, stageForJsr, type IJsrConfig } from './jsr-packages.ts';
import { denoProgram, releasePackages, ROOT } from './workspace-packages.ts';

/** The size of a block of a tar archive. */
const BLOCK = 512;

/** The entry points that need a browser or a worker. Deno loads the others. */
const NEEDS_BROWSER = /worker|^@webkrnl\/(?:react|vue|svelte|angular)\b/;

/** The folder of Deno for the npm packages. It stays, so the second check does not get them again. */
const CACHE = join(ROOT, 'node_modules', '.cache', 'check-jsr');

/** A line of Deno that says only what it gets or checks. */
const PROGRESS = /^(?:Download|Initialize|Check) .*$\n?/gm;

/** A package that the server has. */
interface IUpload {
  /** The version. */
  readonly version: string;
  /** The text of each file, by its path. */
  readonly files: ReadonlyMap<string, string>;
  /** The config of the package. */
  readonly config: IJsrConfig;
}

/**
 * @summary Reads the files of a tar archive.
 * @param {Buffer} archive The archive, with no compression.
 * @returns {Map<string, string>} The text of each file, by its path.
 */
function readTar(archive: Buffer): Map<string, string> {
  const files = new Map<string, string>();
  let longName: string | undefined;
  for (let at = 0; at + BLOCK <= archive.length;) {
    const field = (start: number, length: number): string =>
      archive.toString('utf8', at + start, at + start + length).replace(/\0.*$/s, '');
    const name = field(0, 100);
    if (name === '') break;
    const size = Number.parseInt(field(124, 12).trim(), 8);
    const kind = field(156, 1);
    const content = archive.toString('utf8', at + BLOCK, at + BLOCK + size);
    if (kind === 'L') {
      longName = content.replace(/\0.*$/s, '');
    } else {
      const prefix = field(345, 155);
      files.set((longName ?? (prefix ? `${prefix}/${name}` : name)).replace(/^\.?\//, ''), content);
      longName = undefined;
    }
    at += BLOCK + Math.ceil(size / BLOCK) * BLOCK;
  }
  return files;
}

/**
 * @summary Starts a server that takes packages as JSR does, and gives them back.
 * @param {Map<string, IUpload>} uploads Gets each package, by its name.
 * @returns {Promise<Server>} The server.
 */
async function startRegistry(uploads: Map<string, IUpload>): Promise<Server> {
  const server = createServer((request, response) => {
    const send = (status: number, body: unknown): void => {
      response.writeHead(status, {
        'content-type': typeof body === 'string' ? 'text/plain' : 'application/json',
      });
      response.end(typeof body === 'string' ? body : JSON.stringify(body));
    };
    const { pathname } = new URL(request.url ?? '/', 'http://localhost');
    const version = /^\/api\/scopes\/([^/]+)\/packages\/([^/]+)\/versions\/([^/]+)$/.exec(pathname);
    if (request.method === 'POST' && version !== null) {
      const [, scope = '', name = '', number = ''] = version;
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        const files = readTar(gunzipSync(Buffer.concat(chunks)));
        const config = JSON.parse(files.get('deno.json') ?? '{}') as IJsrConfig;
        uploads.set(`@${scope}/${name}`, { version: number, files, config });
        send(200, { id: `${name}-${number}`, status: 'success', error: null });
      });
      return;
    }
    if (version !== null) {
      // The new `jsr` program asks first. The answer 200 means that the version is there, so it skips it.
      const [, scope = '', name = '', number = ''] = version;
      const isThere = uploads.get(`@${scope}/${name}`)?.version === number;
      send(isThere ? 200 : 404, isThere ? { version: number } : { code: 'packageVersionNotFound' });
      return;
    }
    if (pathname.startsWith('/api/')) {
      send(200, { githubRepository: null });
      return;
    }
    const [, name = '', path = ''] = /^\/(@[^/]+\/[^/]+)\/(.+)$/.exec(pathname) ?? [];
    const upload = uploads.get(name);
    if (upload === undefined) {
      send(404, 'Not found');
    } else if (path === 'meta.json') {
      send(200, { scope: name, name, latest: upload.version, versions: { [upload.version]: {} } });
    } else if (path === `${upload.version}_meta.json`) {
      const manifest = Object.fromEntries(
        [...upload.files].map(([file, text]) => [
          `/${file}`,
          {
            size: Buffer.byteLength(text),
            checksum: `sha256-${createHash('sha256').update(text).digest('hex')}`,
          },
        ]),
      );
      send(200, { manifest, exports: upload.config.exports });
    } else {
      const text = upload.files.get(path.slice(upload.version.length + 1));
      send(text === undefined ? 404 : 200, text ?? 'Not found');
    }
  });
  await new Promise<void>((done) => {
    server.listen(0, '127.0.0.1', done);
  });
  return server;
}

/**
 * @summary Runs Deno, while the server of this process answers it.
 * @param {readonly string[]} args The arguments.
 * @param {string} cwd The folder.
 * @param {string} registry The address of the server.
 * @returns {Promise<{ isDone: boolean, text: string }>} The result, and what Deno wrote.
 */
function runDeno(
  args: readonly string[],
  cwd: string,
  registry: string,
): Promise<{ isDone: boolean; text: string }> {
  return new Promise((done) => {
    const child = spawn(denoProgram(), args, {
      cwd,
      env: { ...process.env, JSR_URL: registry, DENO_DIR: CACHE, NO_COLOR: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const lines: string[] = [];
    for (const stream of [child.stdout, child.stderr]) {
      stream.on('data', (chunk: Buffer) => lines.push(chunk.toString()));
    }
    child.on('error', () =>
      done({ isDone: false, text: 'Deno did not start. Install it, or set the variable DENO.' }),
    );
    child.on('close', (code) =>
      done({ isDone: code === 0, text: lines.join('').replace(PROGRESS, '') }),
    );
  });
}

/**
 * @summary Loads the entry points of the packages from the server, as an app on Deno does.
 * @param {ReadonlyMap<string, IUpload>} uploads The packages.
 * @param {string} folder A folder outside the repository.
 * @param {string} registry The address of the server.
 * @returns {Promise<string[]>} The problems.
 */
async function loadPackages(
  uploads: ReadonlyMap<string, IUpload>,
  folder: string,
  registry: string,
): Promise<string[]> {
  const entries = [...uploads].flatMap(([name, { version, config }]) =>
    Object.keys(config.exports)
      .filter((path) => path !== './bin' && !NEEDS_BROWSER.test(name + path.slice(1)))
      .map((path) => `jsr:${name}@${version}${path.slice(1)}`),
  );
  writeFileSync(
    join(folder, 'load.js'),
    `const entries = ${JSON.stringify(entries)};
for (const entry of entries) {
  try {
    if (Object.keys(await import(entry)).length === 0) console.log(entry + ': has no exports');
  } catch (error) {
    console.log(entry + ': ' + error.message);
  }
}
Deno.exit(0);
`,
  );
  const { isDone, text } = await runDeno(
    ['run', '--allow-all', '--no-lock', '--no-config', 'load.js'],
    folder,
    registry,
  );
  console.log(`${entries.length} entry points for Deno`);
  return isDone ? [] : [text];
}

const folder = mkdtempSync(join(tmpdir(), 'webkrnl-check-jsr-'));
const uploads = new Map<string, IUpload>();
const server = await startRegistry(uploads);
const registry = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
const problems: string[] = [];
try {
  const packages = releasePackages();
  const staged = join(folder, 'packages');
  stageForJsr(staged, packages);
  const { isDone, text } = await runDeno(
    ['publish', '--no-check', '--allow-dirty', '--token', 'a-token-for-the-check'],
    staged,
    registry,
  );
  for (const { manifest } of packages) {
    const upload = uploads.get(manifest.name);
    if (upload === undefined) {
      problems.push(`${manifest.name} did not arrive.`);
      continue;
    }
    problems.push(...findBrokenImports(upload.files).map((line) => `${manifest.name} ${line}`));
  }
  console.log(`${uploads.size} packages arrived`);
  // Deno can also end with no error and send nothing. Its text gives the reason.
  if (!isDone || uploads.size < packages.length) problems.unshift(text);
  if (problems.length === 0) problems.push(...(await loadPackages(uploads, folder, registry)));
} finally {
  server.close();
  rmSync(folder, { recursive: true, force: true });
}
for (const problem of problems) console.error(problem);
console.log(
  problems.length === 0 ? 'JSR gets correct packages.' : `${problems.length} problem(s).`,
);
process.exitCode = problems.length === 0 ? 0 : 1;
