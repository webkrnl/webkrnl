/**
 * @fileoverview
 * @summary Decides what a run of the release workflow does: which commit, which registries, and if `staging` goes into `main`.
 * @description
 * | What starts the run                    | Commit                | Merge | Registries                                |
 * | -------------------------------------- | --------------------- | ----- | ----------------------------------------- |
 * | A push to `main`                       | The push              | No    | The ones that are on, for a new version   |
 * | The button, `all`                      | The end of `staging`  | Yes   | The ones that are on                      |
 * | The button, `all`, a dry run           | The end of `staging`  | No    | All                                       |
 * | The button, one registry               | The tag of the version | No   | That one                                  |
 *
 * A registry is on when its variable is `true`: `PUBLISH_TO_GITHUB`, `PUBLISH_TO_NPM` or `PUBLISH_TO_JSR`.
 *
 * A version is new when the newest part of `CHANGELOG.md` has the number of the packages, and Git has no
 * tag for it. So a push to `main` with no new version publishes nothing.
 *
 * The run stops when `staging` does not have all of `main`. Else the merge makes files that no test ran on.
 *
 * @example
 * In a job
 * ```bash
 * node scripts/release-plan.ts >> "$GITHUB_OUTPUT"
 * ```
 * @author MathAid
 */

import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { isReadyFor } from './release-notes.ts';
import { ROOT } from './workspace-packages.ts';

/** The registries, in the order of their jobs. */
const REGISTRIES = Object.freeze(['github', 'npm', 'jsr'] as const);

/**
 * @summary A registry of the release.
 */
export type TReleaseRegistry = (typeof REGISTRIES)[number];

/**
 * @summary The state of a commit.
 */
export interface IReleaseCommitState {
  /** The full hash. */
  readonly sha: string;
  /** The version of its packages. */
  readonly version: string;
  /** `true` when its changelog has the part of this version. */
  readonly isReady: boolean;
}

/**
 * @summary What the plan needs to know.
 */
export interface IReleaseSituation {
  /** What the person chose, or `push` for a push to `main`. */
  readonly choice: TReleaseRegistry | 'all' | 'push';
  /** `true` to publish nothing. */
  readonly isDry: boolean;
  /** The registries that are on. */
  readonly enabled: readonly TReleaseRegistry[];
  /** The end of `main`, or the commit of the push. */
  readonly main: IReleaseCommitState;
  /** The end of `staging`. */
  readonly staging: IReleaseCommitState;
  /** The commit of each version tag, by the name of the tag. */
  readonly tags: ReadonlyMap<string, string>;
  /** `true` when `staging` with `main` in it has the same files as `staging`. */
  readonly hasMain: boolean;
}

/**
 * @summary What the run does.
 */
export interface IReleasePlan {
  /** The commit. */
  readonly sha: string;
  /** Its version. */
  readonly version: string;
  /** The registries that get the packages. */
  readonly registries: readonly TReleaseRegistry[];
  /** `true` when CI must check the commit in this run. */
  readonly needsCheck: boolean;
  /** `true` when the commit goes into `main`. */
  readonly needsMerge: boolean;
  /** `true` when the run makes the tag and the release on GitHub. */
  readonly isRelease: boolean;
  /** `true` when the run publishes the documentation site. */
  readonly hasDocs: boolean;
}

/**
 * @summary Decides what a run does.
 *
 * @example
 * Example 1: A push to `main` with no new version
 * ```ts
 * planRelease({ ...situation, choice: 'push' }).registries; // []
 * ```
 *
 * @example
 * Example 2: The button, for a new version
 * ```ts
 * planRelease({ ...situation, choice: 'all' }).needsMerge; // true
 * ```
 *
 * @param {IReleaseSituation} situation What the plan needs to know.
 * @returns {IReleasePlan} The plan.
 * @throws {Error} When a release cannot start. The message says what to do.
 */
export function planRelease(situation: IReleaseSituation): IReleasePlan {
  const { choice, isDry, enabled, main, staging, tags, hasMain } = situation;
  const isNew = ({ version, isReady }: IReleaseCommitState): boolean =>
    isReady && !tags.has(`v${version}`);

  if (choice === 'push') {
    const registries = isNew(main) ? enabled : [];
    return {
      sha: main.sha,
      version: main.version,
      registries,
      needsCheck: true,
      needsMerge: false,
      isRelease: registries.length > 0,
      hasDocs: true,
    };
  }
  if (choice !== 'all') {
    const tag = tags.get(`v${main.version}`);
    if (tag === undefined && !isDry) {
      throw new Error(
        `One registry gets only a version that is released, and there is no tag v${main.version}. Choose "all" for a new version.`,
      );
    }
    return {
      sha: tag ?? main.sha,
      version: main.version,
      registries: [choice],
      needsCheck: false,
      needsMerge: false,
      isRelease: false,
      hasDocs: false,
    };
  }
  if (!hasMain) {
    throw new Error('main has changes that staging does not have. Merge main into staging first.');
  }
  if (!isDry && !isNew(staging)) {
    throw new Error(
      `staging has no new version: ${staging.version}. Run "pnpm release:version <version>" there, and commit.`,
    );
  }
  if (!isDry && enabled.length === 0) {
    throw new Error(
      'No registry is on. Set the variable PUBLISH_TO_GITHUB, PUBLISH_TO_NPM or PUBLISH_TO_JSR to "true".',
    );
  }
  return {
    sha: staging.sha,
    version: staging.version,
    registries: isDry ? REGISTRIES : enabled,
    needsCheck: true,
    needsMerge: !isDry && staging.sha !== main.sha,
    isRelease: !isDry,
    hasDocs: !isDry,
  };
}

/**
 * @summary Asks Git.
 * @param {readonly string[]} args The arguments.
 * @returns {string} The answer.
 * @throws {Error} When Git reports an error.
 */
function git(...args: readonly string[]): string {
  const { stdout, stderr, status } = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });
  if (status !== 0) {
    throw new Error(`git ${args[0]}: ${stderr.trim()}`);
  }
  return stdout.trim();
}

/**
 * @summary Reads the state of a commit.
 * @param {string} name The name of the commit.
 * @returns {IReleaseCommitState} The state.
 */
function stateOf(name: string): IReleaseCommitState {
  const sha = git('rev-parse', '--verify', `${name}^{commit}`);
  const { version } = JSON.parse(git('show', `${sha}:packages/core/package.json`)) as {
    /** The version. */
    readonly version: string;
  };
  return { sha, version, isReady: isReadyFor(version, git('show', `${sha}:CHANGELOG.md`)) };
}

/**
 * @summary Tells if a merge of `main` into `staging` changes nothing.
 * @param {string} main The commit of `main`.
 * @param {string} staging The commit of `staging`.
 * @returns {boolean} `false` for new changes on `main`, and for a conflict.
 */
function hasAllOf(main: string, staging: string): boolean {
  try {
    const [tree] = git('merge-tree', '--write-tree', main, staging).split('\n');
    return tree === git('rev-parse', `${staging}^{tree}`);
  } catch {
    return false;
  }
}

/**
 * @summary Reads the situation from Git and from the variables of the job.
 * @param {Readonly<Record<string, string | undefined>>} env The variables.
 * @returns {IReleaseSituation} The situation.
 */
function situationOf(env: Readonly<Record<string, string | undefined>>): IReleaseSituation {
  const isPush = env['GITHUB_EVENT_NAME'] === 'push';
  const main = stateOf(isPush ? (env['GITHUB_SHA'] ?? 'HEAD') : 'origin/main');
  const staging = isPush ? main : stateOf('origin/staging');
  return {
    choice: isPush ? 'push' : ((env['REGISTRY'] ?? 'all') as IReleaseSituation['choice']),
    isDry: env['DRY_RUN'] === 'true',
    enabled: REGISTRIES.filter((name) => env[`PUBLISH_TO_${name.toUpperCase()}`] === 'true'),
    main,
    staging,
    tags: new Map(
      git('tag', '--list', 'v*')
        .split('\n')
        .filter((tag) => tag !== '')
        .map((tag) => [tag, git('rev-parse', `${tag}^{commit}`)]),
    ),
    hasMain: hasAllOf(main.sha, staging.sha),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const plan = planRelease(situationOf(process.env));
    const lines = [
      `sha=${plan.sha}`,
      `version=${plan.version}`,
      `registries=${plan.registries.join(' ')}`,
      `needs-check=${plan.needsCheck}`,
      `needs-merge=${plan.needsMerge}`,
      `is-release=${plan.isRelease}`,
      `has-docs=${plan.hasDocs}`,
    ];
    console.log(lines.join('\n'));
    console.error(lines.join('\n'));
  } catch (error) {
    console.error(`::error::${(error as Error).message}`);
    process.exitCode = 1;
  }
}
