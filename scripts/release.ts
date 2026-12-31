/**
 * @fileoverview
 * @summary Keeps the packages ready for a release: one version, publish fields that point at `dist/`, clean packages.
 * @description
 * ```text
 *   node scripts/release.ts sync             writes publishConfig, files, repository, author, homepage and bugs in each package.json
 *   node scripts/release.ts check            one version, the fields above in sync, dist/ is built, and npm pack has dist/ and no tests
 *   node scripts/release.ts version 0.1.0    sets the version of every package, the note and the install block in each README, and the part of the changelog
 *   ```
 *
 * All the packages have one version. This script publishes nothing. `scripts/publish.ts` does it, and
 * `.github/workflows/release.yml` starts it.
 *
 * `check` also reads the declarations in `dist/`: a relative import must
 * name the built file (`./x.js`), or a project with `nodenext` resolution
 * gets no types.
 *
 * @example
 * Before a release
 * ```ts
 * // pnpm build && pnpm release:check
 * ```
 *
 * @author MathAid
 */

import { exec } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { promisify } from 'node:util';

const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const packagesDir = join(root, 'packages');
const repository = 'https://github.com/webkrnl/webkrnl';

/** How many packages `check` packs at the same time. */
const PACKS_AT_ONCE = 6;

/** The answer of `npm pack --json`. */
type TPack = ReadonlyArray<{ readonly files: ReadonlyArray<{ readonly path: string }> }>;

type Manifest = Record<string, unknown> & {
  name: string;
  version: string;
  author?: string;
  exports?: Record<string, string>;
  bin?: Record<string, string>;
  files?: string[];
  publishConfig?: Record<string, unknown>;
};

const packages = readdirSync(packagesDir)
  .map((name) => join(packagesDir, name, 'package.json'))
  .filter((path) => existsSync(path))
  .map((path) => ({ path, manifest: JSON.parse(readFileSync(path, 'utf8')) as Manifest }));

const toDist = (target: string, extension: '.js' | '.d.ts') =>
  target.replace(/^\.\/src\//, './dist/').replace(/\.ts$/, extension);

/** @summary The publish fields of a package, derived from its workspace exports and bin. */
function publishConfigOf(manifest: Manifest): Record<string, unknown> {
  const exports: Record<string, unknown> = {};
  for (const [key, target] of Object.entries(manifest.exports ?? {})) {
    exports[key] = target.endsWith('.ts')
      ? { types: toDist(target, '.d.ts'), import: toDist(target, '.js') }
      : target; // data files, such as the wire fixtures of core
  }
  const config: Record<string, unknown> = {
    main: toDist('./src/index.ts', '.js'),
    types: toDist('./src/index.ts', '.d.ts'),
    exports,
    access: 'public',
  };
  if (manifest.bin) {
    config.bin = Object.fromEntries(
      Object.entries(manifest.bin).map(([k, v]) => [k, toDist(v, '.js')]),
    );
  }
  return config;
}

/** A relative specifier after `from`, `import(` or a side-effect `import`. */
const RELATIVE_SPECIFIER = /(\bfrom\s+|\bimport\s*\(\s*|^import\s+)(['"])(\.{1,2}(?:\/[^'"]*)?)\2/g;
/** A line of a comment: the examples in TSDoc have imports that are not part of the module. */
const COMMENT_LINE = /^\s*(\*|\/\*|\/\/)/;

/** @summary Every declaration file under a folder. */
function declarationsIn(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) return declarationsIn(path);
    return path.endsWith('.d.ts') ? [path] : [];
  });
}

/** @summary The relative imports of the declarations in `dist/` that do not name a `.js` file. */
function bareImportsIn(dir: string): string[] {
  return declarationsIn(join(dir, 'dist')).flatMap((file) =>
    readFileSync(file, 'utf8')
      .split('\n')
      .flatMap((line, index) =>
        COMMENT_LINE.test(line)
          ? []
          : [...line.matchAll(RELATIVE_SPECIFIER)]
              .map((match) => match[3]!)
              .filter((specifier) => !specifier.endsWith('.js'))
              .map((specifier) => `${relative(dir, file)}:${index + 1} '${specifier}'`),
      ),
  );
}

const filesOf = (manifest: Manifest) =>
  (manifest.files ?? ['src']).map((entry) => (entry === 'src' ? 'dist' : entry));

/** @summary The `repository`/`homepage`/`bugs` fields of a package, pointing at its own folder of this repo. */
function metaOf(dir: string): {
  repository: Record<string, string>;
  homepage: string;
  bugs: Record<string, string>;
} {
  const directory = `packages/${basename(dir)}`;
  return {
    // npm wants this form, and it corrects any other one with a warning.
    repository: { type: 'git', url: `git+${repository}.git`, directory },
    homepage: `${repository}/tree/main/${directory}#readme`,
    bugs: { url: `${repository}/issues` },
  };
}

const write = (path: string, manifest: Manifest) =>
  writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`);

/**
 * @summary Asks npm which files each package has. Six packages go at the same time.
 * @param {readonly string[]} paths The paths of the `package.json` files.
 * @returns {Map<string, Promise<TPack>>} The list of each package, by its path.
 */
function packAll(paths: readonly string[]): Map<string, Promise<TPack>> {
  const run = promisify(exec);
  const lanes: Array<Promise<unknown>> = Array.from({ length: PACKS_AT_ONCE }, async () => {});
  return new Map(
    paths.map((path, index) => {
      const lane = index % PACKS_AT_ONCE;
      const pack = lanes[lane]!.then(async () => {
        const { stdout } = await run('npm pack --dry-run --json', {
          cwd: join(path, '..'),
          maxBuffer: 64 * 1024 * 1024,
        });
        return JSON.parse(stdout) as TPack;
      });
      // The check waits for each pack, and reports its error there.
      lanes[lane] = pack.catch(() => undefined);
      return [path, pack];
    }),
  );
}

const [command, ...rest] = process.argv.slice(2);
const argument = rest.find((arg) => !arg.startsWith('--'));
const problems: string[] = [];

if (command === 'sync') {
  for (const { path, manifest } of packages) {
    manifest.files = filesOf(manifest);
    manifest.publishConfig = publishConfigOf(manifest);
    manifest.author ||= 'MathAid';
    Object.assign(manifest, metaOf(join(path, '..')));
    write(path, manifest);
  }
  console.log(`The publish fields are written in ${packages.length} packages.`);
} else if (command === 'version') {
  if (!argument || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(argument)) {
    throw new Error('Give a version, for example: node scripts/release.ts version 0.1.0');
  }
  const isRc = /-rc\.\d+$/.test(argument);
  const kind = isRc ? 'Release candidate' : 'Release';
  for (const { path, manifest } of packages) {
    manifest.version = argument;
    write(path, manifest);
    const readmePath = join(path, '..', 'README.md');
    if (!existsSync(readmePath)) continue;
    const name = manifest.name.replace(/^@webkrnl\//, '');
    const banner =
      `> **${kind} (\`${argument}\`).** Published to [npm](https://www.npmjs.com/package/@webkrnl/${name}), ` +
      `[JSR](https://jsr.io/@webkrnl/${name}) and ` +
      `[GitHub Packages](https://github.com/orgs/webkrnl/packages/npm/package/${name}).`;
    const readme = readFileSync(readmePath, 'utf8');
    // A new package can also say which packages it replaces.
    const replaces = /\breplaces (`.*)$/m.exec(
      /^> \*\*(?:Release candidate|Release)\b.*$/m.exec(readme)?.[0] ?? '',
    )?.[1];
    const updated = readme
      .replace(
        /^> \*\*(Release candidate|Release)\b.*$/m,
        () => banner + (replaces ? ` It replaces ${replaces}` : ''),
      )
      // The install block names the exact version of each package of WebKrnl.
      .replace(/^(\s+"@webkrnl\/[\w-]+": ")\d[\w.-]*(",?)$/gm, `$1${argument}$2`);
    if (updated !== readme) writeFileSync(readmePath, updated);
  }
  const day = new Date().toISOString().slice(0, 10);
  /** Gives the part "Unreleased" its number and its date. */
  const dateIn = (path: string): boolean => {
    const changelog = readFileSync(path, 'utf8');
    const dated = changelog.replace(/^## Unreleased\b.*$/m, `## ${argument} (${day})`);
    writeFileSync(path, dated);
    return dated !== changelog;
  };
  const hasPart = dateIn(join(root, 'CHANGELOG.md'));
  // The changelog with the details is in the clone of the private repository, when there is one.
  const details = join(root, 'docs', 'internal', 'CHANGELOG.md');
  if (existsSync(details) && dateIn(details)) {
    console.log('docs/internal/CHANGELOG.md has the version too. Commit and push it there.');
  }
  console.log(
    hasPart
      ? `Every package is now ${argument}, and the newest part of the changelog too.`
      : `Every package is now ${argument}. The changelog has no "Unreleased" part, so write one for ${argument}.`,
  );
} else if (command === 'check') {
  const versions = new Set(packages.map((p) => p.manifest.version));
  if (versions.size !== 1)
    problems.push(`The packages have different versions: ${[...versions].join(', ')}.`);
  const packing = packAll(packages.map(({ path }) => path));
  for (const { path, manifest } of packages) {
    const dir = join(path, '..');
    const where = relative(root, dir);
    if (JSON.stringify(manifest.publishConfig) !== JSON.stringify(publishConfigOf(manifest))) {
      problems.push(
        `${where}: publishConfig is not in sync with exports (run: node scripts/release.ts sync).`,
      );
    }
    if (JSON.stringify(manifest.repository) !== JSON.stringify(metaOf(dir).repository)) {
      problems.push(`${where}: repository is not in sync (run: node scripts/release.ts sync).`);
    }
    if (!manifest.author) {
      problems.push(`${where}: author is missing (run: node scripts/release.ts sync).`);
    }
    if (
      JSON.stringify(manifest.files) !== JSON.stringify(filesOf(manifest)) ||
      !manifest.files?.includes('dist')
    ) {
      problems.push(`${where}: "files" must list dist instead of src.`);
    }
    for (const [name, spec] of Object.entries({
      ...(manifest.dependencies as Record<string, string> | undefined),
      ...(manifest.peerDependencies as Record<string, string> | undefined),
    })) {
      if (name.startsWith('@webkrnl/') && spec !== 'workspace:*') {
        problems.push(
          `${where}: ${name} must be "workspace:*" (pnpm writes the fixed version on publish).`,
        );
      }
    }
    const targets = Object.values(manifest.publishConfig ?? {}).flatMap((value) =>
      typeof value === 'string'
        ? [value]
        : Object.values(value as Record<string, unknown>).flatMap((v) =>
            typeof v === 'string' ? [v] : Object.values(v as Record<string, string>),
          ),
    );
    for (const target of targets) {
      if (target.startsWith('./dist/') && !existsSync(join(dir, target))) {
        problems.push(`${where}: ${target} is missing (run: pnpm build).`);
      }
    }
    const packed = await packing.get(path)!;
    const files = packed[0]!.files.map((f) => f.path);
    if (!files.some((f) => f.startsWith('dist/')))
      problems.push(`${where}: npm pack has no dist/.`);
    const tests = files.filter(
      (f) => /(^|\/)test\/|\.spec\.|\.test\./.test(f) && !f.startsWith('templates/'),
    );
    if (tests.length > 0) problems.push(`${where}: npm pack has test files: ${tests.join(', ')}.`);
    const bare = bareImportsIn(dir);
    if (bare.length > 0) {
      problems.push(
        `${where}: ${bare.length} relative import(s) in dist/*.d.ts without '.js' (nodenext gets no types; run: pnpm build): ${bare.slice(0, 3).join(', ')}.`,
      );
    }
  }
  if (problems.length > 0) {
    for (const problem of problems) console.error(problem);
    console.error(`${problems.length} problem(s).`);
    process.exitCode = 1;
  } else {
    console.log(`${packages.length} packages at ${[...versions][0]}: ready to publish.`);
  }
} else {
  console.error('Usage: node scripts/release.ts sync | check | version <x.y.z>');
  process.exitCode = 1;
}
