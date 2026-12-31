/**
 * @fileoverview
 * @summary Tests of the form that JSR gets, and of the setup on JSR.
 * @author MathAid
 */

import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  absoluteLinks,
  DATA_FOLDERS,
  findBrokenImports,
  jsrConfig,
  stageForJsr,
  withSelfTypes,
  type IPublishManifest,
} from '../../scripts/jsr-packages.ts';
import { askForAccess, RUNTIMES, setupRequests } from '../../scripts/jsr-setup.ts';
import { releasePackages } from '../../scripts/workspace-packages.ts';

/** The manifests of the real packages, by folder. */
const MANIFESTS = new Map(
  releasePackages().map(({ folder, dir }) => [
    folder,
    JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as IPublishManifest,
  ]),
);

/**
 * @summary Returns the config of a real package.
 * @param {string} folder The folder of the package.
 * @returns {ReturnType<typeof jsrConfig>} The config.
 */
function configOf(folder: string): ReturnType<typeof jsrConfig> {
  return jsrConfig(MANIFESTS.get(folder) as IPublishManifest);
}

describe('jsrConfig', () => {
  it('has the entry points of npm, and no JSON file', () => {
    const { exports } = configOf('core');
    expect(exports['.']).toBe('./dist/index.js');
    expect(exports['./worker']).toBe('./dist/processor/processor.worker.js');
    expect(Object.values(exports).every((path) => path.endsWith('.js'))).toBe(true);
  });

  it('makes an entry point of a command, because JSR has no commands', () => {
    expect(configOf('create').exports['./bin']).toBe('./dist/cli/cli.js');
  });

  it('gets the packages of this repository from JSR, and the others from npm', () => {
    const { imports, version } = configOf('vue');
    expect(imports['@webkrnl/core']).toBe(`jsr:@webkrnl/core@${version}`);
    expect(imports['vue']).toMatch(/^npm:vue@\^\d/);
    expect(imports['vue/']).toMatch(/^npm:\/vue@\^\d.*\/$/);
  });

  it('takes the newest range of a peer, because an address has only one', () => {
    expect(configOf('angular').imports['@angular/core']).toMatch(
      /^npm:@angular\/core@\^\d+[\d.]*$/,
    );
  });
});

describe('The files for JSR', () => {
  it('name their declaration file one time, after a "#!" line', () => {
    const line = '/* @ts-self-types="./a.d.ts" */\n';
    expect(withSelfTypes('export {};\n', 'a.d.ts')).toBe(`${line}export {};\n`);
    expect(withSelfTypes('#!/usr/bin/env node\nrun();\n', 'a.d.ts')).toBe(
      `#!/usr/bin/env node\n${line}run();\n`,
    );
    const done = withSelfTypes('export {};\n', 'a.d.ts');
    expect(withSelfTypes(done, 'a.d.ts')).toBe(done);
  });

  it('have full addresses in the README', () => {
    const base = 'https://github.com/webkrnl/webkrnl/blob/v1.0.0';
    expect(
      absoluteLinks('[a](getting-started.md) [b](../../docs/CONFIG.md#x)', 'cli', '1.0.0'),
    ).toBe(`[a](${base}/packages/cli/getting-started.md) [b](${base}/docs/CONFIG.md#x)`);
    const same = '[a](https://pnpm.io) [b](#here) [c](mailto:x@example.com)';
    expect(absoluteLinks(same, 'cli', '1.0.0')).toBe(same);
  });

  it('have the address of the file for a picture in the README', () => {
    const base = 'https://raw.githubusercontent.com/webkrnl/webkrnl/v1.0.0/brand';
    expect(
      absoluteLinks(
        '<source srcset="../../brand/b.svg"><img src="../../brand/a.svg">',
        'cli',
        '1.0.0',
      ),
    ).toBe(`<source srcset="${base}/b.svg"><img src="${base}/a.svg">`);
    const same = '<img src="https://x.test/a.svg">';
    expect(absoluteLinks(same, 'cli', '1.0.0')).toBe(same);
  });
});

describe('findBrokenImports', () => {
  it('accepts the addresses of JSR, npm and Node.js, and the files of the package', () => {
    const files = new Map([
      [
        'dist/index.js',
        [
          "import { a } from 'jsr:@webkrnl/core@0.1.0/worker';",
          "import { z } from 'npm:zod@^4.0.0';",
          "import { join } from 'node:path';",
          "export { b } from './b/index.js';",
          '// import x from "in-a-comment";',
        ].join('\n'),
      ],
      ['dist/b/index.js', "import '../index.js';\n"],
    ]);
    expect(findBrokenImports(files)).toEqual([]);
  });

  it('finds the fault of 0.1.0-rc.2: a package that became a file', () => {
    const files = new Map([['dist/index.js', "import { a } from './@webkrnl/core/worker';\n"]]);
    expect(findBrokenImports(files)).toEqual([
      "dist/index.js: './@webkrnl/core/worker' is not a file of the package",
    ]);
  });

  it('finds a package with no version, and a name with no address', () => {
    const files = new Map([
      ['dist/a.js', "import 'npm:@webkrnl/core';\nconst b = () => import('zod');\n"],
    ]);
    expect(findBrokenImports(files)).toEqual([
      "dist/a.js: 'npm:@webkrnl/core' has no version",
      "dist/a.js: 'zod' has no address",
    ]);
  });
});

describe('The code files that are only data', () => {
  let dir = '';
  const vite = "import { defineConfig } from 'vite';\nexport default defineConfig({});\n";
  const files: Readonly<Record<string, string>> = {
    'README.md': '# App\n',
    'dist/index.js': "import { shared } from '../templates/shared.js';\nexport const a = shared;\n",
    'dist/index.d.ts': 'export declare const a: number;\n',
    'templates/shared.js': 'export const shared = 1;\n',
    'templates/shared.d.ts': 'export declare const shared: number;\n',
    'templates/vue/vite.config.ts': vite,
    'templates/vue/index.html': '<p></p>\n',
    'templates/react/App.tsx': 'export const App = () => <p />;\n',
  };
  const read = (path: string): string => readFileSync(join(dir, 'out/create', path), 'utf8');

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'webkrnl-jsr-data-'));
    const manifest = {
      name: '@s/app',
      version: '1.0.0',
      license: 'ISC',
      files: ['dist', 'templates'],
      publishConfig: {
        exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } },
      },
    };
    const all = { ...files, 'package.json': JSON.stringify(manifest) };
    for (const [path, text] of Object.entries(all)) {
      mkdirSync(dirname(join(dir, 'app', path)), { recursive: true });
      writeFileSync(join(dir, 'app', path), text);
    }
    stageForJsr(join(dir, 'out'), [{ folder: 'create', dir: join(dir, 'app'), manifest }]);
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('get a second ending, when no entry point reaches them', () => {
    const names = readdirSync(join(dir, 'out/create'), { recursive: true, encoding: 'utf8' })
      .map((name) => name.replaceAll('\\', '/'))
      .filter((name) => /^templates\/.*\./.test(name));
    expect(names.sort()).toEqual([
      'templates/react/App.tsx.txt',
      'templates/shared.d.ts',
      'templates/shared.js',
      'templates/vue/index.html',
      'templates/vue/vite.config.ts.txt',
    ]);
  });

  it('keep their text', () => {
    for (const name of ['templates/react/App.tsx', 'templates/vue/vite.config.ts']) {
      expect(read(`${name}.txt`)).toBe(files[name]);
    }
  });

  it('are in folders that the packages publish', () => {
    for (const [folder, folders] of Object.entries(DATA_FOLDERS)) {
      const published = MANIFESTS.get(folder)?.files ?? [];
      for (const path of folders) {
        expect(published).toContain(path.split('/')[0]);
      }
    }
  });
});

describe('setupRequests', () => {
  it('makes the package first, and changes one field at a time', () => {
    const manifest = MANIFESTS.get('core') as IPublishManifest;
    const requests = setupRequests(manifest);
    expect(requests.map(({ method, path }) => `${method} ${path}`)).toEqual([
      'POST /scopes/webkrnl/packages',
      ...Array.from({ length: 3 }, () => 'PATCH /scopes/webkrnl/packages/core'),
    ]);
    expect(requests[0]?.body).toEqual({ package: 'core' });
    expect(requests[2]?.body).toEqual({
      githubRepository: { owner: 'webkrnl', name: 'webkrnl' },
    });
  });

  it('sends the runtimes in the words of JSR, and has a record for each package', () => {
    const { body } = setupRequests(MANIFESTS.get('server-node') as IPublishManifest)[3] ?? {};
    expect(body).toEqual({
      runtimeCompat: { browser: false, deno: null, node: true, workerd: false, bun: null },
    });
    expect(Object.keys(RUNTIMES).sort()).toEqual([...MANIFESTS.keys()].sort());
  });

  it('works for every package, and refuses a description that is too long', () => {
    for (const manifest of MANIFESTS.values()) {
      expect(setupRequests(manifest)).toHaveLength(4);
    }
    const long = { name: '@s/core', version: '1.0.0', description: 'x'.repeat(251) };
    expect(() => setupRequests(long)).toThrow(/more than 250/);
  });
});

/** An answer of the JSR of the test. */
interface IAnswer {
  /** The status. */
  readonly status: number;
  /** The body. */
  readonly body: unknown;
}

/** What {@linkcode askForAccess} did in a test. */
interface IAsked {
  /** The access, later. */
  readonly access: Promise<string>;
  /** The bodies of the requests. */
  readonly sent: Record<string, string>[];
  /** The lines that the person saw. */
  readonly lines: string[];
}

describe('askForAccess', () => {
  /**
   * @summary Asks a JSR that is not real, and records what the script sends and shows.
   * @param {readonly IAnswer[]} answers The answers after the first one.
   * @param {number} [minutes=10] The minutes until the code ends.
   * @returns {IAsked} The result.
   */
  function ask(answers: readonly IAnswer[], minutes = 10): IAsked {
    const sent: Record<string, string>[] = [];
    const lines: string[] = [];
    const start = {
      status: 200,
      body: {
        verificationUrl: 'https://jsr.io/auth',
        code: 'ABCD-EFGH',
        exchangeToken: 'exchange',
        pollInterval: 2,
        expiresAt: new Date(Date.now() + minutes * 60_000).toISOString(),
      },
    };
    const access = askForAccess({
      fetch: (_url, init) => {
        sent.push(JSON.parse(String(init.body)) as Record<string, string>);
        const { status, body } = [start, ...answers][sent.length - 1] ?? start;
        return Promise.resolve(Response.json(body, { status }));
      },
      wait: () => Promise.resolve(),
      tell: (line) => lines.push(line),
    });
    return { access, sent, lines };
  }
  const pending = { status: 400, body: { code: 'authorizationPending', message: 'Pending.' } };

  it('shows the address, waits for the person, and never shows the access', async () => {
    const { access, sent, lines } = ask([
      pending,
      pending,
      { status: 200, body: { token: 'jsrd_secret' } },
    ]);
    expect(await access).toBe('jsrd_secret');
    expect(sent).toHaveLength(4);
    expect(lines.join('\n')).toContain('https://jsr.io/auth?code=ABCD-EFGH');
    expect(lines.join('\n')).not.toMatch(/jsrd_secret|exchange/);
  });

  it('sends the hash of its secret first, and the secret only at the end', async () => {
    const { access, sent } = ask([{ status: 200, body: { token: 'x' } }]);
    await access;
    const verifier = sent[1]?.['verifier'] ?? '';
    expect(sent[0]).toEqual({
      challenge: createHash('sha256').update(verifier).digest('base64'),
    });
  });

  it('stops when the person says no, or when the time ends', async () => {
    const denied = { code: 'authorizationDenied', message: 'It was denied.' };
    await expect(ask([{ status: 400, body: denied }]).access).rejects.toThrow('It was denied.');
    await expect(ask([], 0).access).rejects.toThrow('Run it again');
  });
});
