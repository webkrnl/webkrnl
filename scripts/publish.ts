/**
 * @fileoverview
 * @summary Publishes the packages to GitHub Packages, npm or JSR, with a token that never goes into the repository.
 * @description
 * ```text
 *   checks --> build --> token --> an npmrc in a temporary folder --> pnpm publish -r --> remove the folder
 *                          |
 *                          +-- the environment: GITHUB_TOKEN in GitHub Actions
 *                          +-- "gh auth token" on your computer
 *
 *   checks --> build --> stageForJsr(), in a temporary folder --> deno publish --> remove the folder
 * ```
 *
 * **Why not the secrets of GitHub?** GitHub gives a secret only to a workflow. `gh secret list`
 * shows names, and nothing shows a value. So a program on your computer cannot read `NPM_TOKEN`
 * from there. To publish with the secrets of the repository, start the workflow from your computer:
 *
 * ```bash
 * gh workflow run release.yml -f registry=all -f dry-run=true
 * ```
 *
 * **Why not `.npmrc` in the repository?** pnpm does not put a variable in the token of that file,
 * so the file must then have the token as text. The temporary file holds only the name of a
 * variable, and the token is in the environment of `pnpm publish`.
 *
 * **JSR** gets the same build in another form (`jsr-packages.ts`), from the `publish` command of Deno.
 * There is no token here either. JSR trusts the workflow, and on a computer Deno opens the browser.
 *
 * @example
 * See the plan of a publish
 * ```bash
 * pnpm release:publish --registry github --dry-run
 * ```
 *
 * @example
 * Publish to npm with your own login (`pnpm login`)
 * ```bash
 * pnpm release:publish --registry npm
 * ```
 *
 * @example
 * Run the checks of JSR. This needs Deno
 * ```bash
 * pnpm release:publish --registry jsr --dry-run
 * ```
 * @author MathAid
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { stageForJsr } from './jsr-packages.ts';
import { isReadyFor } from './release-notes.ts';
import {
  denoProgram,
  releasePackages,
  ROOT,
  runProgram,
  type IWorkspacePackage,
} from './workspace-packages.ts';

/** The scope of the packages. On GitHub Packages, it is the name of the organization. */
const SCOPE = '@webkrnl';

/** The variable that holds the token for `pnpm publish`. The npmrc has only its name. */
const TOKEN_VARIABLE = 'WEBKRNL_PUBLISH_TOKEN';

/** The only branch that a release can come from. */
const BRANCH = 'main';

/**
 * @summary A registry that the packages go to.
 */
export interface IRegistry {
  /** `test` is a registry on this computer, for a test. */
  readonly kind: 'github' | 'npm' | 'jsr' | 'test';
  /** The address, with a `/` at its end. */
  readonly url: string;
}

/**
 * @summary Reads the option `--registry`.
 * @param {string | undefined} name `github`, `npm`, `jsr`, or the address of a registry on this computer.
 * @returns {IRegistry} The registry.
 * @throws {Error} When the name is something else.
 */
export function registryOf(name: string | undefined): IRegistry {
  if (name === 'github') {
    return { kind: 'github', url: 'https://npm.pkg.github.com/' };
  }
  if (name === 'npm') {
    return { kind: 'npm', url: 'https://registry.npmjs.org/' };
  }
  if (name === 'jsr') {
    return { kind: 'jsr', url: 'https://jsr.io/' };
  }
  if (name !== undefined && /^http:\/\/127\.0\.0\.1:\d+\/$/.test(name)) {
    return { kind: 'test', url: name };
  }
  throw new Error('Name the registry: --registry github, --registry npm, or --registry jsr.');
}

/**
 * @summary The answer of `gh`.
 */
export interface IProgramAnswer {
  /** The exit code, or `null` when the program did not start. */
  readonly status: number | null;
  /** The output. */
  readonly stdout: string;
}

/**
 * @summary Runs `gh` with arguments, and returns its answer.
 */
export type TRunGh = (args: readonly string[]) => IProgramAnswer;

/**
 * @summary Finds the token for a registry.
 *
 * @description
 * For GitHub Packages, the token is `GITHUB_TOKEN` or `GH_TOKEN` of the environment, as in a
 * workflow. On a computer with neither, it is the token of `gh`, which needs the scope
 * `write:packages`. For npm, it is `NPM_TOKEN`. With no `NPM_TOKEN`, pnpm uses trusted publishing
 * in GitHub Actions, and your own npm login on a computer. For JSR there is never a token, because
 * Deno signs in itself.
 *
 * @example
 * Example 1: In a workflow
 * ```ts
 * findToken(registryOf('github'), { GITHUB_TOKEN: token }, gh); // token
 * ```
 *
 * @example
 * Example 2: npm, with trusted publishing
 * ```ts
 * findToken(registryOf('npm'), {}, gh); // undefined
 * ```
 *
 * @param {IRegistry} registry The registry.
 * @param {Readonly<Record<string, string | undefined>>} env The environment.
 * @param {TRunGh} gh Runs `gh`.
 * @returns {string | undefined} The token, or `undefined` when pnpm finds the login itself.
 * @throws {Error} When GitHub Packages needs a token and there is none, or when the token of `gh` cannot write packages.
 */
export function findToken(
  registry: IRegistry,
  env: Readonly<Record<string, string | undefined>>,
  gh: TRunGh,
): string | undefined {
  const first = (...names: readonly string[]): string | undefined =>
    names.map((name) => env[name]?.trim()).find((value) => value !== undefined && value !== '');
  if (registry.kind === 'test') {
    return 'a-token-for-the-test';
  }
  if (registry.kind === 'npm') {
    return first('NPM_TOKEN');
  }
  if (registry.kind === 'jsr') {
    return undefined;
  }
  const given = first('GITHUB_TOKEN', 'GH_TOKEN');
  if (given !== undefined) {
    return given;
  }
  const status = gh(['auth', 'status', '--active', '--hostname', 'github.com']);
  if (status.status !== 0) {
    throw new Error(
      'GitHub Packages needs a token. Set GITHUB_TOKEN, or sign in with "gh auth login --scopes write:packages".',
    );
  }
  // A token with fine-grained rights has no list of scopes. The registry then gives the answer.
  if (/Token scopes:/.test(status.stdout) && !/'write:packages'/.test(status.stdout)) {
    throw new Error(
      'The token of gh cannot write packages. Run "gh auth refresh --hostname github.com --scopes write:packages".',
    );
  }
  const token = gh(['auth', 'token', '--hostname', 'github.com']).stdout.trim();
  if (token === '') {
    throw new Error('"gh auth token" gave no token. Run "gh auth login --scopes write:packages".');
  }
  return token;
}

/**
 * @summary Writes the text of the temporary npmrc. It has the name of a variable, never a token.
 * @param {IRegistry} registry The registry.
 * @param {boolean} hasToken `true` to sign in with the variable.
 * @returns {string} The text.
 */
export function npmrcText(registry: IRegistry, hasToken: boolean): string {
  const lines = [`${SCOPE}:registry=${registry.url}`];
  if (hasToken) {
    lines.push(`${registry.url.replace(/^https?:/, '')}:_authToken=\${${TOKEN_VARIABLE}}`);
  }
  return `${lines.join('\n')}\n`;
}

/**
 * @summary What a release needs from the root of the repository.
 */
export interface IRepositoryState {
  /** `true` when the root has a `LICENSE` file. */
  readonly hasLicense: boolean;
  /** `true` when the newest part of `CHANGELOG.md` has the version of the packages. */
  readonly isReady: boolean;
}

/**
 * @summary Finds what is not ready for a release.
 *
 * @example
 * Example 1: Before a publish
 * ```ts
 * findProblems(releasePackages(), registryOf('npm'), process.env, { hasLicense: true, isReady: true });
 * ```
 *
 * @example
 * Example 2: A changelog with no part for the version
 * ```ts
 * findProblems(packages, registry, {}, { hasLicense: true, isReady: false });
 * // ['The newest part of CHANGELOG.md is not the part of version 1.0.0. ...']
 * ```
 *
 * @param {readonly IWorkspacePackage[]} packages The packages.
 * @param {IRegistry} registry The registry.
 * @param {Readonly<Record<string, string | undefined>>} env The environment, with the variables of GitHub Actions.
 * @param {IRepositoryState} state What the repository has.
 * @returns {string[]} One sentence for each problem.
 */
export function findProblems(
  packages: readonly IWorkspacePackage[],
  registry: IRegistry,
  env: Readonly<Record<string, string | undefined>>,
  { hasLicense, isReady }: IRepositoryState,
): string[] {
  const problems: string[] = [];
  const versions = [...new Set(packages.map(({ manifest }) => manifest.version))];
  const [version = ''] = versions;
  if (versions.length > 1) {
    problems.push(`The packages have more than one version: ${versions.join(', ')}.`);
  } else if (version === '0.0.0') {
    problems.push(
      'The version is 0.0.0. Set it with "pnpm release:version <version>", and commit.',
    );
  }
  const closed = packages.filter(
    ({ manifest }) => (manifest.license ?? 'UNLICENSED') === 'UNLICENSED',
  );
  if (closed.length > 0) {
    problems.push(
      `There is no license, so nobody can use the packages. Choose one, and write it in "license" of ${closed.length} packages.`,
    );
  } else if (!hasLicense) {
    problems.push('The root has no LICENSE file.');
  }
  const addresses = new Set(packages.map(({ manifest }) => manifest.repository?.url ?? 'none'));
  const [address = 'none'] = addresses;
  const repository = /github\.com\/([^/]+\/[^/]+?)(?:\.git)?$/.exec(address)?.[1] ?? '';
  if (addresses.size > 1 || repository === '') {
    problems.push(`The packages do not name one GitHub repository: ${[...addresses].join(', ')}.`);
  }
  if (registry.kind === 'github' && `@${repository.split('/')[0]?.toLowerCase()}` !== SCOPE) {
    problems.push(
      `GitHub Packages takes ${SCOPE}/* only from the owner "${SCOPE.slice(1)}", and the repository is ${repository}.`,
    );
  }
  const actual = env.GITHUB_REPOSITORY;
  if (actual !== undefined && actual.toLowerCase() !== repository.toLowerCase()) {
    problems.push(
      `This workflow runs in ${actual}, and "repository" of the packages says ${repository}. They must be the same.`,
    );
  }
  if (!isReady) {
    problems.push(
      `The newest part of CHANGELOG.md is not the part of version ${version}. Set the next version with "pnpm release:version <version>".`,
    );
  }
  return problems;
}

/**
 * @summary Returns the npm tag of a version.
 *
 * @description
 * A prerelease gets `next`, and every other version gets `latest`. But before `0.1.0` there is no stable
 * version, so its release candidates get `latest` too. Else `npm install` takes different versions of the
 * packages, because a new package has only the newest one.
 *
 * @param {string} version The version.
 * @returns {string} The tag.
 */
export function tagOf(version: string): string {
  return version.includes('-') && !version.startsWith('0.1.0-') ? 'next' : 'latest';
}

/**
 * @summary Builds every package, and checks what goes into it.
 * @returns {boolean} `true` when both programs passed.
 */
function buildPackages(): boolean {
  return [['scripts/build.ts'], ['scripts/release.ts', 'check']].every(
    (args) => runProgram(process.execPath, args).status === 0,
  );
}

/**
 * @summary Publishes the built packages to JSR.
 * @param {string} folder An empty folder outside the repository.
 * @param {readonly IWorkspacePackage[]} packages The packages.
 * @param {boolean} isDry `true` to run the checks of JSR and send nothing.
 * @returns {number} The exit code.
 */
function publishToJsr(
  folder: string,
  packages: readonly IWorkspacePackage[],
  isDry: boolean,
): number {
  stageForJsr(folder, packages);
  const { status, error } = runProgram(
    denoProgram(),
    // The compiler checked the types in the build. The folder is not in Git, so Deno cannot see that
    // it is clean.
    ['publish', '--no-check', '--allow-dirty', ...(isDry ? ['--dry-run'] : [])],
    { cwd: folder },
  );
  if (error !== undefined) {
    console.error(
      'problem: Deno did not start. Install it, or run "gh workflow run release.yml -f registry=jsr".',
    );
    return 1;
  }
  if (status !== 0) {
    console.error(
      'The publish failed. You can run it again: it skips the versions that are there.',
    );
    return 1;
  }
  return 0;
}

/**
 * @summary Finds why the files of the repository are not ready for a release.
 *
 * @example
 * Example 1: A branch for work
 * ```ts
 * findTreeProblem('', { GITHUB_REF_NAME: 'staging' });
 * // 'This is the branch "staging". A release goes from "main".'
 * ```
 *
 * @example
 * Example 2: The branch of a release
 * ```ts
 * findTreeProblem('', { GITHUB_REF_NAME: 'main' }); // undefined
 * ```
 *
 * @param {string} changes The output of `git status --porcelain`.
 * @param {Readonly<Record<string, string | undefined>>} env The branch, in the variables of GitHub Actions.
 * @returns {string | undefined} One sentence. `undefined` when a release can start.
 */
export function findTreeProblem(
  changes: string,
  env: Readonly<Record<string, string | undefined>>,
): string | undefined {
  if (env.GITHUB_REF_NAME !== BRANCH) {
    return `This is the branch "${env.GITHUB_REF_NAME ?? ''}". A release goes from "${BRANCH}".`;
  }
  return changes === ''
    ? undefined
    : 'There are changes that are not committed. Commit them first, so that the packages are the same as a commit.';
}

/**
 * @summary Runs the command.
 * @param {readonly string[]} args The arguments.
 * @returns {number} The exit code.
 */
function main(args: readonly string[]): number {
  const { values } = parseArgs({
    args: [...args],
    options: {
      registry: { type: 'string' },
      tag: { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
    },
  });
  const registry = registryOf(values.registry);
  const isDry = values['dry-run'];
  const isTest = registry.kind === 'test';
  const packages = releasePackages();
  const version = packages[0]?.manifest.version ?? '';
  const problems = findProblems(packages, registry, process.env, {
    hasLicense: existsSync(join(ROOT, 'LICENSE')),
    isReady: isReadyFor(version, readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8')),
  });
  for (const problem of problems) {
    console.error(`${isTest || isDry ? 'note' : 'problem'}: ${problem}`);
  }
  if (problems.length > 0 && !isDry && !isTest) {
    console.error('Nothing was published.');
    return 1;
  }
  const isAction = process.env.GITHUB_ACTIONS === 'true';
  if (!isDry && !isTest) {
    // pnpm looks at this too, but only after the build and only on a computer. Deno does not see it.
    const git = (...words: string[]): string =>
      runProgram('git', words, { isQuiet: true }).stdout.trim();
    const problem = findTreeProblem(
      isAction ? '' : git('status', '--porcelain'),
      isAction ? process.env : { GITHUB_REF_NAME: git('branch', '--show-current') },
    );
    if (problem !== undefined) {
      console.error(`problem: ${problem}\nNothing was published.`);
      return 1;
    }
  }
  const token = findToken(registry, process.env, (words) => {
    const { status, stdout } = spawnSync('gh', words, { encoding: 'utf8' });
    return { status, stdout: stdout ?? '' };
  });
  if (!buildPackages()) {
    console.error('problem: The packages are not ready. Nothing was published.');
    return 1;
  }

  const tag = values.tag ?? tagOf(version);
  const folder = mkdtempSync(join(tmpdir(), 'webkrnl-publish-'));
  try {
    if (registry.kind === 'jsr') {
      console.log(`${isDry ? 'Dry run' : 'Publish'}: ${registry.url}`);
      return publishToJsr(folder, packages, isDry);
    }
    const env: NodeJS.ProcessEnv = { ...process.env };
    // With no token on a computer, pnpm uses the npm login of the person, so their npmrc stays.
    if (token !== undefined || isAction) {
      const file = join(folder, 'npmrc');
      writeFileSync(file, npmrcText(registry, token !== undefined), { mode: 0o600 });
      env.NPM_CONFIG_USERCONFIG = file;
      env[TOKEN_VARIABLE] = token ?? '';
    }
    const place = runProgram('pnpm', ['config', 'get', `${SCOPE}:registry`], {
      env,
      isQuiet: true,
    }).stdout.trim();
    if (
      place.replace(/\/?$/, '/') !== registry.url &&
      !(registry.kind === 'npm' && !/^https?:/.test(place))
    ) {
      console.error(
        `problem: an npmrc sends ${SCOPE} to ${place}, not to ${registry.url}. Remove the line "${SCOPE}:registry" from .npmrc.`,
      );
      return 1;
    }
    console.log(`${isDry ? 'Dry run' : 'Publish'}: ${registry.url}, tag "${tag}"`);
    const result = runProgram(
      'pnpm',
      [
        ...['-r', 'publish', '--access', 'public', '--tag', tag],
        // A workflow has a commit and no branch. A test and a dry run change nothing outside.
        ...(isAction || isDry || isTest ? ['--no-git-checks'] : ['--publish-branch', BRANCH]),
        ...(isDry ? ['--dry-run'] : []),
      ],
      { env },
    );
    if (result.status !== 0) {
      console.error(
        'The publish failed. You can run it again: it skips the versions that are there.',
      );
      return 1;
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(`problem: ${(error as Error).message}`);
    process.exitCode = 1;
  }
}
