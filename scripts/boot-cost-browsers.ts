/**
 * @fileoverview
 * @summary The boot cost in the browsers: a bundled page, and a new load for each boot.
 * @description
 * Bundles `tests/boot/page/` with Vite, as an application does, and serves the
 * files. Then each run of a case opens the page two times in a new browser
 * profile:
 *
 * ```text
 *   first visit     no database exists: the platform makes its keys and its databases
 *   second visit    the same profile loads the page again (a reload, or the next day)
 *   ```
 *
 * The page of a development server does not show the cost of an application,
 * because it loads each module of each worker as a file of its own.
 *
 * With `BOOT_COST_REFS`, the script measures the case `catalogue` of other
 * commits next to the working tree, in turn, on the same machine. Use it to
 * find the change that made a boot slower: two CI runs can have two machines.
 *
 * ```text
 *   node scripts/boot-cost-browsers.ts                       every browser of playwright.config.ts
 *   BROWSERS=chrome BOOT_COST_RUNS=10 node scripts/...       one browser, 10 runs
 *   BOOT_COST_CASES=base,catalogue node scripts/...          these cases only
 *   BOOT_COST_REFS=b3b19a3,062dc19 node scripts/...          these commits and the working tree
 *   ```
 *
 * `scripts/boot-cost-report.ts` makes the tables from the report lines.
 *
 * @author MathAid
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';

import * as playwright from 'playwright';
import type { Page } from 'playwright';
import { build, type Plugin } from 'vite';

import { contextOptionsFor, launchOptionsFor, selectInstallations } from '../playwright.config.ts';
import {
  BOOT_CASES,
  BOOT_COST_MARKER,
  summarize,
  type IBootCaseResult,
  type IBootReport,
  type IBootSample,
} from '../tests/boot/report.ts';

const VISITS = ['first visit', 'second visit'] as const;
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript' };

const root = resolve(import.meta.dirname, '..');
const list = (value: string | undefined) => (value ?? '').split(',').filter(Boolean);
const runs = Number(process.env.BOOT_COST_RUNS ?? 30);
const refs = list(process.env.BOOT_COST_REFS);
const wanted = list(process.env.BOOT_COST_CASES);
const names: readonly string[] = BOOT_CASES;
const unknown = wanted.filter((name) => !names.includes(name));
if (unknown.length > 0) throw new Error(`No boot case has the name ${unknown.join(', ')}.`);
// The options of the other cases changed with the regrouping, so an old commit has the catalogue only.
const cases = refs.length > 0 ? ['catalogue'] : wanted.length > 0 ? wanted : names;
const work = mkdtempSync(join(tmpdir(), 'webkrnl-boot-cost-'));

/** The packages of a commit, in a temporary folder. */
function checkout(ref: string): string {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
  try {
    git('cat-file', '-e', `${ref}^{commit}`);
  } catch {
    git('fetch', '--depth=1', 'origin', ref); // CI has the last commit only. Give the full id there.
  }
  const folder = join(work, `ref-${ref}`);
  mkdirSync(folder);
  git('archive', '--format=tar', '-o', join(folder, 'packages.tar'), ref, 'packages');
  execFileSync('tar', ['-xf', 'packages.tar'], { cwd: folder });
  return folder;
}

/** Resolves the packages of the workspace, and the platform of `boot.ts`, in the folder `from`. */
function workspace(from: string): Plugin {
  const folders = new Map<string, string>();
  for (const name of readdirSync(join(from, 'packages'))) {
    const manifest = join(from, 'packages', name, 'package.json');
    if (!existsSync(manifest)) continue;
    const { name: id } = JSON.parse(readFileSync(manifest, 'utf8')) as { name: string };
    folders.set(id, join(from, 'packages', name));
  }
  return {
    name: 'webkrnl-workspace',
    enforce: 'pre',
    resolveId(source) {
      if (source.endsWith('/packages/platform/src/index.ts')) {
        return join(from, 'packages/platform/src/index.ts');
      }
      const [scope, name, ...path] = source.split('/');
      const folder = folders.get(`${scope}/${name}`);
      if (!folder) return null;
      const { exports } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as {
        exports: Record<string, unknown>;
      };
      let target = exports[path.length > 0 ? `./${path.join('/')}` : '.'];
      while (typeof target === 'object' && target !== null) {
        const conditions = target as { default?: unknown; import?: unknown };
        target = conditions.default ?? conditions.import;
      }
      return typeof target === 'string' ? join(folder, target) : null;
    },
  };
}

/** Bundles the page with the packages of `from`, serves it, and returns its address. */
async function serve(name: string, from: string) {
  const outDir = join(work, `page-${name}`);
  await build({
    root: join(root, 'tests/boot/page'),
    configFile: false,
    logLevel: 'error',
    base: './',
    plugins: [workspace(from)],
    worker: { format: 'es', plugins: () => [workspace(from)] },
    build: { outDir, emptyOutDir: true, target: 'esnext' },
  });
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://localhost');
    const file = pathname === '/' ? '/index.html' : pathname;
    readFile(join(outDir, file)).then(
      (body) => {
        const type = TYPES[extname(file)] ?? 'application/octet-stream';
        response.writeHead(200, { 'content-type': type }).end(body);
      },
      () => response.writeHead(404).end(),
    );
  });
  await new Promise<void>((ready) => server.listen(0, ready));
  const { port } = server.address() as AddressInfo;
  return { name, url: `http://localhost:${port}/`, close: () => server.close() };
}

/** Opens the page, boots one case, and returns its timings. */
async function visit(page: Page, url: string, name: string): Promise<IBootSample> {
  await page.goto(url);
  await page.waitForFunction(() => 'bootCost' in globalThis);
  return page.evaluate(
    (one) =>
      (globalThis as unknown as { bootCost: (name: string) => Promise<IBootSample> }).bootCost(one),
    name,
  );
}

const variants = [];
try {
  for (const ref of refs) variants.push(await serve(ref.slice(0, 7), checkout(ref)));
  variants.push(await serve('working tree', root));

  for (const installation of selectInstallations()) {
    const browser = await playwright[installation.engine].launch(launchOptionsFor(installation));
    const results = new Map<string, Record<string, IBootCaseResult>>();
    for (const name of cases) {
      console.log(`${installation.id}: ${name}...`);
      const samples = new Map<string, IBootSample[]>();
      for (let run = -1; run < runs; run++) {
        // The first variant of each run changes, so that no variant is always the first one.
        for (let i = 0; i < variants.length; i++) {
          const variant = variants[(i + run + 1) % variants.length]!;
          const context = await browser.newContext(contextOptionsFor(installation));
          const page = await context.newPage();
          for (const which of VISITS) {
            const sample = await visit(page, variant.url, name);
            if (run < 0) continue; // The warm-up.
            const key = refs.length > 0 ? `${variant.name}, ${which}` : which;
            samples.set(key, [...(samples.get(key) ?? []), sample]);
          }
          await context.close();
        }
      }
      for (const [key, of] of samples) {
        results.set(key, { ...results.get(key), [name]: summarize(of) });
      }
    }
    for (const [key, result] of results) {
      const report: IBootReport = {
        runtime: `${installation.id} ${browser.version()} (${key})`,
        runs,
        date: new Date().toISOString(),
        cases: result,
      };
      console.log(BOOT_COST_MARKER + JSON.stringify(report));
    }
    await browser.close();
  }
} finally {
  for (const variant of variants) variant.close();
  rmSync(work, { recursive: true, force: true });
}
