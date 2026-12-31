/**
 * @fileoverview
 * @summary Tests of the publish script: where the token comes from, what the npmrc has, and which releases it refuses.
 * @author MathAid
 */

import { describe, expect, it } from 'vitest';

import {
  findProblems,
  findTreeProblem,
  findToken,
  npmrcText,
  registryOf,
  tagOf,
  type IProgramAnswer,
  type TRunGh,
} from '../../scripts/publish.ts';
import type { IManifest, IWorkspacePackage } from '../../scripts/workspace-packages.ts';

/** GitHub Packages. */
const GITHUB = registryOf('github');

/** npm. */
const NPM = registryOf('npm');

/** A repository that is ready for a release. */
const READY = { hasLicense: true, isReady: true };

/**
 * @summary Makes a `gh` that is signed in, or not.
 * @param {string} scopes The line with the scopes.
 * @param {number} [status] The exit code of `gh auth status`.
 * @returns {{ gh: TRunGh, calls: string[] }} The program, and the calls that it got.
 */
function fakeGh(
  scopes: string,
  status = 0,
): Readonly<{
  /** The program. */
  gh: TRunGh;
  /** The calls. */
  calls: string[];
}> {
  const calls: string[] = [];
  return {
    calls,
    gh: (args): IProgramAnswer => {
      calls.push(args.join(' '));
      return args[1] === 'token'
        ? { status: 0, stdout: 'token-of-gh\n' }
        : { status, stdout: scopes };
    },
  };
}

/**
 * @summary Makes a package.
 * @param {Partial<IManifest>} [changes] The fields that are not the normal ones.
 * @returns {IWorkspacePackage} The package.
 */
function pack(changes: Partial<IManifest> = {}): IWorkspacePackage {
  return {
    folder: 'core',
    dir: '/repo/packages/core',
    manifest: {
      name: '@webkrnl/core',
      version: '1.0.0',
      license: 'ISC',
      repository: { url: 'git+https://github.com/webkrnl/webkrnl.git' },
      ...changes,
    },
  };
}

describe('findToken', () => {
  it('takes GITHUB_TOKEN of a workflow, and does not ask gh', () => {
    const { gh, calls } = fakeGh('');
    expect(findToken(GITHUB, { GITHUB_TOKEN: 'token-of-actions' }, gh)).toBe('token-of-actions');
    expect(calls).toEqual([]);
  });

  it('takes the token of gh on a computer, when it can write packages', () => {
    const { gh } = fakeGh("  - Token scopes: 'repo', 'write:packages'");
    expect(findToken(GITHUB, { GITHUB_TOKEN: '' }, gh)).toBe('token-of-gh');
  });

  it('says how to correct gh, and does not read a token that cannot write packages', () => {
    const { gh, calls } = fakeGh("  - Token scopes: 'repo', 'read:packages'");
    expect(() => findToken(GITHUB, {}, gh)).toThrow(/gh auth refresh .*write:packages/);
    expect(calls).toHaveLength(1);
    expect(() => findToken(GITHUB, {}, fakeGh('', 1).gh)).toThrow(/gh auth login/);
  });

  it('for npm, takes NPM_TOKEN, or lets pnpm find the login, and never sends a token to another registry', () => {
    const { gh, calls } = fakeGh('');
    expect(findToken(NPM, { NPM_TOKEN: 'token-of-npm' }, gh)).toBe('token-of-npm');
    expect(findToken(NPM, { GITHUB_TOKEN: 'token-of-actions' }, gh)).toBeUndefined();
    expect(findToken(registryOf('jsr'), { NPM_TOKEN: 'token-of-npm' }, gh)).toBeUndefined();
    expect(calls).toEqual([]);
  });
});

describe('npmrcText', () => {
  it('has the name of a variable, and no token', () => {
    expect(npmrcText(GITHUB, true)).toBe(
      '@webkrnl:registry=https://npm.pkg.github.com/\n//npm.pkg.github.com/:_authToken=${WEBKRNL_PUBLISH_TOKEN}\n',
    );
    expect(npmrcText(NPM, false)).toBe('@webkrnl:registry=https://registry.npmjs.org/\n');
  });
});

describe('registryOf and tagOf', () => {
  it('take only GitHub Packages, npm, JSR and a registry on this computer', () => {
    expect(registryOf('http://127.0.0.1:4873/').kind).toBe('test');
    expect(registryOf('jsr')).toEqual({ kind: 'jsr', url: 'https://jsr.io/' });
    for (const name of [
      undefined,
      'yarn',
      'https://registry.example.com/',
      'http://127.0.0.1.x:1/',
    ]) {
      expect(() => registryOf(name)).toThrow(/--registry github/);
    }
  });

  it('put a prerelease under "next", after the first stable version', () => {
    expect(['1.0.0', '1.0.0-rc.1', '0.2.0-rc.1', '0.1.0-rc.3'].map(tagOf)).toEqual([
      'latest',
      'next',
      'next',
      'latest',
    ]);
  });
});

describe('findProblems', () => {
  it('finds nothing in a release that is ready', () => {
    const env = { GITHUB_REPOSITORY: 'WebKrnl/webkrnl' };
    expect(findProblems([pack()], GITHUB, env, READY)).toEqual([]);
  });

  it.each<[string, IWorkspacePackage[], RegExp]>([
    ['no version', [pack({ version: '0.0.0' })], /The version is 0\.0\.0/],
    [
      'two versions',
      [pack(), pack({ version: '1.1.0' })],
      /more than one version: 1\.0\.0, 1\.1\.0/,
    ],
    ['no license', [pack({ license: 'UNLICENSED' })], /There is no license/],
    [
      'another owner',
      [pack({ repository: { url: 'https://github.com/someone/webkrnl.git' } })],
      /only from the owner "webkrnl"/,
    ],
  ])('refuses a release with %s', (_name, packages, message) => {
    const problems = findProblems(packages, GITHUB, {}, READY);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(message);
  });

  it('refuses a missing LICENSE file, a fork, and a version that the changelog does not have', () => {
    expect(findProblems([pack()], NPM, {}, { ...READY, hasLicense: false })).toEqual([
      'The root has no LICENSE file.',
    ]);
    expect(findProblems([pack()], NPM, { GITHUB_REPOSITORY: 'fork/webkrnl' }, READY)).toEqual([
      expect.stringMatching(/runs in fork\/webkrnl/),
    ]);
    expect(findProblems([pack()], NPM, {}, { ...READY, isReady: false })).toEqual([
      expect.stringMatching(/not the part of version 1\.0\.0/),
    ]);
  });
});

describe('findTreeProblem', () => {
  it('lets a release go only from main', () => {
    expect(findTreeProblem('', { GITHUB_REF_NAME: 'main' })).toBeUndefined();
    expect(findTreeProblem('', { GITHUB_REF_NAME: 'staging' })).toMatch(/"staging".*from "main"/);
    expect(findTreeProblem('', { GITHUB_REF_NAME: '' })).toMatch(/from "main"/);
  });

  it('needs a commit of each change', () => {
    expect(findTreeProblem(' M README.md', { GITHUB_REF_NAME: 'main' })).toMatch(/not committed/);
  });
});
