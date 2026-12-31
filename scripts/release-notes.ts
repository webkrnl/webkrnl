/**
 * @fileoverview
 * @summary Writes the notes of a GitHub release: the part of the changelog, the packages, and the commits since the release before.
 * @description
 * The text is the newest part of `CHANGELOG.md`. `node scripts/release.ts version <version>` gives this part
 * the number of the release:
 *
 * ```text
 *   ## Unreleased          -->  ## 0.2.0 (2027-01-15)
 * ```
 *
 * ```bash
 * node scripts/release-notes.ts v0.2.0
 * ```
 * @author MathAid
 */

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { docsAddress } from './docs-address.ts';
import { releasePackages, ROOT } from './workspace-packages.ts';

/** The repository. */
const REPOSITORY = 'https://github.com/webkrnl/webkrnl';

/** The registries: their names, and the address of a package in each one. */
const REGISTRIES = Object.freeze({
  github: {
    label: 'GitHub Packages',
    address: (name: string): string =>
      `${REPOSITORY}/pkgs/npm/${name.slice(name.indexOf('/') + 1)}`,
  },
  npm: {
    label: 'npm',
    address: (name: string, version: string): string =>
      `https://www.npmjs.com/package/${name}/v/${version}`,
  },
  jsr: {
    label: 'JSR',
    address: (name: string, version: string): string => `https://jsr.io/${name}@${version}`,
  },
});

/**
 * @summary The short name of a registry, as in `--registry` of `publish.ts`.
 */
export type TRegistryName = keyof typeof REGISTRIES;

/** The most commits in the notes. */
const COMMIT_LIMIT = 100;

/**
 * @summary A commit in the notes.
 */
export interface IReleaseCommit {
  /** The short hash. */
  readonly hash: string;
  /** The first line of its message. */
  readonly title: string;
}

/**
 * @summary What the notes say.
 */
export interface IReleaseFacts {
  /** The tag, such as `v0.1.0`. */
  readonly tag: string;
  /** The text of the changelog. Empty when the changelog has no part for the version. */
  readonly message: string;
  /** The names of the packages. */
  readonly packages: readonly string[];
  /** The registries that have the packages. */
  readonly registries: readonly TRegistryName[];
  /** The tag of the release before this one. Missing for the first release. */
  readonly before?: string;
  /** The commits since that release, the newest first. */
  readonly commits: readonly IReleaseCommit[];
  /** The address of the docs, when the release publishes them. */
  readonly docs?: string;
}

/**
 * @summary Makes the title of a commit safe for a page of GitHub.
 *
 * @description
 * GitHub sends a message to each account with an `@` before its name. A title such as "Read the tag
 * @param" must call nobody, so an empty comment goes after the `@`. Text in backticks stays as it is:
 * GitHub calls nobody there, and shows each character.
 *
 * @param {string} title The title.
 * @returns {string} The title with no HTML and no mention.
 */
export function safeTitle(title: string): string {
  return title
    .split(/(`[^`]*`)/)
    .map((part, index) =>
      index % 2 === 1 ? part : part.replaceAll('<', '&lt;').replace(/@(?=\w)/g, '@<!-- -->'),
    )
    .join('');
}

/**
 * @summary Writes the notes.
 * @param {IReleaseFacts} facts What the notes say.
 * @returns {string} The notes in Markdown.
 */
export function releaseNotes(facts: IReleaseFacts): string {
  const { tag, message, packages, registries, before, commits, docs } = facts;
  const version = tag.replace(/^v/, '');
  const list = packages.map((name) => {
    const links = registries.map(
      (registry) =>
        `[${REGISTRIES[registry].label}](${REGISTRIES[registry].address(name, version)})`,
    );
    return `- \`${name}\`: ${links.join(', ')}`;
  });
  const changes =
    before === undefined
      ? ['This is the first release from this repository.']
      : [
          ...commits
            .slice(0, COMMIT_LIMIT)
            .map(({ hash, title }) => `- ${hash} ${safeTitle(title)}`),
          '',
          `[All changes since ${before}](${REPOSITORY}/compare/${encodeURIComponent(before)}...${encodeURIComponent(tag)})`,
        ];
  return [
    ...(message === '' ? [] : [message, '']),
    ...(docs === undefined ? [] : [`[The docs of ${version}](${docs})`, '']),
    `## Packages, ${version}`,
    '',
    ...list,
    '',
    '## Changes',
    '',
    ...changes,
    '',
  ].join('\n');
}

/**
 * @summary The newest part of the changelog.
 */
export interface IChangelogPart {
  /** The words of its heading, such as `0.2.0`, or `Unreleased`. */
  readonly name: string;
  /** The text below the heading, with full addresses in its links. */
  readonly text: string;
}

/**
 * @summary Reads the newest part of a changelog.
 *
 * @example
 * Example 1: A part that is ready
 * ```ts
 * newestPart('# Changelog\n\n## 0.2.0 (2027-01-15)\n\nFaster.\n'); // { name: '0.2.0', text: 'Faster.' }
 * ```
 *
 * @example
 * Example 2: A part with no number
 * ```ts
 * newestPart('## Unreleased (after 0.1.0)\n').name; // 'Unreleased'
 * ```
 *
 * @param {string} changelog The text of `CHANGELOG.md`.
 * @param {string} [ref] The tag for the addresses of the links. Default: `main`.
 * @returns {IChangelogPart} The part. Its name is empty when there is none.
 */
export function newestPart(changelog: string, ref = 'main'): IChangelogPart {
  const [, part = ''] = changelog.replaceAll('\r\n', '\n').split(/^## /m);
  const end = part.indexOf('\n');
  const heading = end === -1 ? part : part.slice(0, end);
  return {
    name: heading.split(' ')[0] ?? '',
    text: (end === -1 ? '' : part.slice(end))
      .trim()
      .replace(
        /\]\((?![a-z][\w+.-]*:|#|\/)([^)\s]+)/gi,
        (_all, path: string) => `](${new URL(path, `${REPOSITORY}/blob/${ref}/`).href}`,
      ),
  };
}

/**
 * @summary Returns the version that the repository has ready for a release.
 *
 * @description
 * The packages keep the version of the last release until the next one. So the version alone does not say
 * that a release must start. The newest part of the changelog must have the same number.
 *
 * @param {string} version The version of the packages.
 * @param {string} changelog The text of `CHANGELOG.md`.
 * @returns {boolean} `true` when a release of this version can start.
 */
export function isReadyFor(version: string, changelog: string): boolean {
  return newestPart(changelog).name === version;
}

/**
 * @summary Asks Git.
 * @param {readonly string[]} args The arguments.
 * @returns {string | undefined} The answer, or `undefined` when Git reports an error.
 */
function git(args: readonly string[]): string | undefined {
  const { stdout, status } = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });
  return status === 0 ? stdout.trim() : undefined;
}

/**
 * @summary Reads what the notes say from Git and from the packages.
 * @param {string} tag The tag.
 * @param {string | undefined} site The address of the site, when the release publishes the docs.
 * @param {string} published The short names of the registries that have the release, with spaces between them.
 * @returns {IReleaseFacts} The facts.
 * @throws {Error} When Git does not have the tag.
 */
function factsOf(tag: string, site: string | undefined, published: string): IReleaseFacts {
  if (git(['rev-parse', '--verify', `refs/tags/${tag}`]) === undefined) {
    throw new Error(`Git has no tag ${tag}.`);
  }
  const part = newestPart(readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8'), tag);
  const message = part.name === tag.replace(/^v/, '') ? part.text : '';
  const before = git(['describe', '--tags', '--abbrev=0', '--match', 'v*', `${tag}^`]);
  const log =
    before === undefined ? '' : git(['log', '--format=%h %s', `refs/tags/${before}..${tag}`]);
  const commits = (log ?? '')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => ({
      hash: line.slice(0, line.indexOf(' ')),
      title: line.slice(line.indexOf(' ') + 1),
    }));
  return {
    tag,
    message,
    packages: releasePackages().map(({ manifest }) => manifest.name),
    registries: (Object.keys(REGISTRIES) as TRegistryName[]).filter((name) =>
      published.split(' ').includes(name),
    ),
    commits,
    ...(before === undefined ? {} : { before }),
    ...(site === undefined
      ? {}
      : { docs: new URL(`/${tag.replace(/^v/, '')}/en/index.html`, site).href }),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [tag = ''] = process.argv.slice(2);
  process.stdout.write(
    releaseNotes(
      factsOf(
        tag,
        process.env['HAS_DOCS'] === 'true' ? docsAddress(process.env) : undefined,
        process.env['REGISTRIES'] ?? 'github',
      ),
    ),
  );
}
