/**
 * @fileoverview
 * @summary What the scripts of a release know about the packages: their folders, their manifests, and how to start a program.
 * @description
 * ```text
 *   build.ts      --> packages/<name>/dist
 *   check-jsr.ts  --> publishes to a server on this computer, and checks what it gets
 *   publish.ts    --> checks, builds, and publishes to GitHub Packages, npm or JSR
 * ```
 * @author MathAid
 */

import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The root folder of the repository. */
export const ROOT = fileURLToPath(new URL('..', import.meta.url));

/**
 * @summary The parts of a `package.json` that the scripts read.
 */
export interface IManifest {
  /** The name, with the scope. */
  readonly name: string;
  /** The version. */
  readonly version: string;
  /** What the package is, in one sentence. */
  readonly description?: string;
  /** `true` for a package that nobody publishes. */
  readonly private?: boolean;
  /** The license, as an SPDX name, or `UNLICENSED`. */
  readonly license?: string;
  /** The repository. */
  readonly repository?: {
    /** The address of the repository. */
    readonly url: string;
    /** The folder of the package. */
    readonly directory?: string;
  };
  /** The programs: the file of each command. */
  readonly bin?: Readonly<Record<string, string>>;
  /** The packages that a user gets with it. */
  readonly dependencies?: Readonly<Record<string, string>>;
  /** The packages that only the work on the package needs. */
  readonly devDependencies?: Readonly<Record<string, string>>;
  /** The packages that a user must have. */
  readonly peerDependencies?: Readonly<Record<string, string>>;
}

/**
 * @summary A package of the workspace that a release has.
 */
export interface IWorkspacePackage {
  /** The name of the folder in `packages/`. */
  readonly folder: string;
  /** The absolute path of the folder. */
  readonly dir: string;
  /** The `package.json`. */
  readonly manifest: IManifest;
}

/**
 * @summary Returns the packages that a release has, in the order of their folders.
 * @returns {IWorkspacePackage[]} The packages.
 */
export function releasePackages(): IWorkspacePackage[] {
  return readdirSync(join(ROOT, 'packages'))
    .filter((folder) => existsSync(join(ROOT, 'packages', folder, 'package.json')))
    .map((folder) => {
      const dir = join(ROOT, 'packages', folder);
      const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as IManifest;
      return { folder, dir, manifest };
    })
    .filter(({ manifest }) => manifest.private !== true);
}

/**
 * @summary The options of {@linkcode runProgram}.
 */
export interface IRunOptions {
  /** The working folder. Default: the root of the repository. */
  readonly cwd?: string;
  /** The environment. Default: the one of this process. */
  readonly env?: NodeJS.ProcessEnv;
  /** `true` returns the output. Default: `false`, and the program writes to the terminal. */
  readonly isQuiet?: boolean;
}

/**
 * @summary Runs a program to its end.
 * @description
 * On Windows, `pnpm` and `npm` are command files, which only a shell can start. So the
 * arguments must be plain words, with no space and no sign that a shell reads.
 * @param {string} program The program.
 * @param {readonly string[]} args The arguments.
 * @param {IRunOptions} [options] The folder, the environment, and where the output goes.
 * @returns {SpawnSyncReturns<string>} The exit code and the output.
 * @throws {Error} When a command file on Windows gets an argument that a shell can read as more
 * than one word.
 */
export function runProgram(
  program: string,
  args: readonly string[],
  options: IRunOptions = {},
): SpawnSyncReturns<string> {
  const needsShell = process.platform === 'win32' && (program === 'pnpm' || program === 'npm');
  const unsafe = needsShell ? args.find((arg) => !/^[\w@%+=:,./\\~-]+$/.test(arg)) : undefined;
  if (unsafe !== undefined) {
    throw new Error(`The argument "${unsafe}" is not safe for a command file.`);
  }
  return spawnSync(needsShell ? [program, ...args].join(' ') : program, needsShell ? [] : args, {
    cwd: options.cwd ?? ROOT,
    env: options.env ?? process.env,
    encoding: 'utf8',
    stdio: options.isQuiet === true ? 'pipe' : 'inherit',
    shell: needsShell,
    maxBuffer: 64 * 1024 * 1024,
  });
}

/**
 * @summary Returns the program `deno`: the one in the variable `DENO`, or the one in the path.
 * @returns {string} The program.
 */
export function denoProgram(): string {
  return process.env['DENO'] ?? 'deno';
}
