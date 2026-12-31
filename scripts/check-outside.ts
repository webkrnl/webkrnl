/**
 * @fileoverview
 * @summary Runs the conformance suites outside the repository, as a third party does.
 * @description
 * Run with `pnpm check:outside`, after `pnpm build`. The script packs `core` and the five subsystem packages
 * as for a release, and installs the tarballs in a temporary folder. It copies `tests/outside` to this
 * folder, and runs it with plain Node. This runs the suite of any unit on two units, the suite of the kernel,
 * and the suite of each subsystem.
 *
 * The script fails when:
 *
 * - a suite does not start, for example because an entry point is not in the
 *   package.
 * - the unit `cart` or a suite has a rule of the level `must` that fails.
 * - the report of the unit `notes` does not name the four rules that it breaks.
 * - a rule of `docs/CONFORMANCE.md` is in no report. The rules for a realtime server are not in the check,
 *   because `pnpm check:templates` runs them against each server.
 *
 * Keep the folder with `KEEP=1`.
 */
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import type { IConformanceReport } from '../packages/core/src/conformance/index.ts';

const root = resolve(import.meta.dirname, '..');
const PACKAGES = ['core', 'state', 'security', 'transport', 'diagnostics', 'branding'];
const DOCUMENT_RULE = /^#### ([A-Z]{2,8}-\d{2}) \((?:must|should)\)\s*$/gm;
/** The rules that need a realtime server: `runConformance` of `@webkrnl/transport/conformance`. */
const SERVER_RULE = /^TRN-4[2-8]$/;
/** The rules that the unit `notes` breaks. */
const BROKEN = ['UNIT-06', 'UNIT-11', 'UNIT-12', 'UNIT-13'];

/**
 * Runs a command in a folder, and returns what it prints.
 * @throws {Error} When the command fails.
 */
function run(command: string, cwd: string): string {
  // One command string: Node deprecates separate arguments with `shell: true` (DEP0190).
  const result = spawnSync(command, { cwd, shell: true, encoding: 'utf8', timeout: 300_000 });
  if (result.status !== 0) {
    throw new Error(`"${command}" failed.\n${result.stdout}\n${result.stderr}`);
  }
  return result.stdout;
}

const idsOf = (report: IConformanceReport, outcome: string) =>
  report.results.filter((result) => result.outcome === outcome).map((result) => result.id);

/** Checks the reports, prints one line for each one, and returns the problems. */
function problemsOf(reports: readonly IConformanceReport[]): string[] {
  const problems: string[] = [];
  for (const report of reports) {
    const failed = idsOf(report, 'fail');
    const skipped = idsOf(report, 'skip');
    const list = (name: string, ids: readonly string[]) =>
      ids.length > 0 ? `, ${name}: ${ids.join(' ')}` : '';
    console.log(
      `${report.suite}: ${report.results.length} rules${list('fail', failed)}${list('skip', skipped)}`,
    );
    if (report.suite === 'unit:notes') {
      if (failed.join() !== BROKEN.join()) problems.push(`notes must fail ${BROKEN.join(' ')}`);
    } else if (!report.passed) {
      for (const { id, outcome, detail } of report.results)
        if (outcome === 'fail') problems.push(`${report.suite}: ${id}: ${detail}`);
    }
  }
  const seen = new Set(reports.flatMap((report) => report.results.map((result) => result.id)));
  const text = readFileSync(join(root, 'docs', 'CONFORMANCE.md'), 'utf8');
  for (const [, id] of text.matchAll(DOCUMENT_RULE))
    if (!seen.has(id!) && !SERVER_RULE.test(id!)) problems.push(`${id}: no report has it`);
  return problems;
}

const missing = PACKAGES.filter((name) => !existsSync(join(root, 'packages', name, 'dist')));
if (missing.length > 0) {
  console.error(`No dist/ in: ${missing.join(', ')}. Run pnpm build first.`);
  process.exit(1);
}

const folder = mkdtempSync(join(tmpdir(), 'webkrnl-outside-'));
try {
  const tarballs = join(folder, 'tarballs');
  const app = join(folder, 'app');
  mkdirSync(tarballs);
  cpSync(join(root, 'tests', 'outside'), app, { recursive: true });
  for (const name of PACKAGES)
    run(`pnpm pack --pack-destination "${tarballs}"`, join(root, 'packages', name));
  const files = readdirSync(tarballs);
  const dependencies = Object.fromEntries(
    PACKAGES.map((name) => [
      `@webkrnl/${name}`,
      `file:../tarballs/${files.find((file) => file.startsWith(`webkrnl-${name}-`))}`,
    ]),
  );
  writeFileSync(
    join(app, 'package.json'),
    JSON.stringify({ name: 'outside', private: true, type: 'module', dependencies }, null, 2),
  );
  run('pnpm install', app);
  run('node main.ts reports.json', app);
  const reports = JSON.parse(readFileSync(join(app, 'reports.json'), 'utf8'));
  const problems = problemsOf(reports as IConformanceReport[]);
  for (const problem of problems) console.error(problem);
  console.log(`${problems.length} problem(s) outside the repository.`);
  if (problems.length > 0) process.exitCode = 1;
} finally {
  if (process.env.KEEP === '1') console.log(folder);
  else rmSync(folder, { recursive: true, force: true });
}
