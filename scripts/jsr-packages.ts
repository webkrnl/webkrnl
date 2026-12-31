/**
 * @fileoverview
 * @summary Writes the packages in the form that JSR takes, from the same build that npm gets.
 * @description
 * ```text
 *   packages/<name>/dist  (pnpm build)
 *          |
 *          v
 *   stageForJsr() --> <folder>/<name>/dist, README.md, deno.json --> deno publish --> JSR
 *                                                                          |
 *          +---------------------------------------------------------------+
 *          v
 *   npm.jsr.io makes an npm package from it: @jsr/webkrnl__<name>
 * ```
 *
 * JSR takes TypeScript or JavaScript. It gets the build, and not the source, for one reason: a unit
 * starts its worker with `new URL('./x.worker.ts', import.meta.url)`. JSR turns TypeScript into
 * JavaScript, but it does not change this address. In the build, the address is correct.
 *
 * These things are different from npm:
 *
 * - **The imports.** JSR finds the dependencies in the imports, and not in a manifest. So the config has
 *   an import map with the address of each package. Without it, Deno writes `./@webkrnl/core/worker`
 *   for `@webkrnl/core/worker`, and the package does not load.
 * - **The types.** Each JavaScript file names its declaration file in a `@ts-self-types` comment.
 * - **The entry points.** JSR corrects the imports of a file only when an entry point reaches it. So a
 *   worker must be an entry point, and the command is the entry point `./bin`.
 * - **The code that is only data.** Deno changes the imports of every code file, also of the templates of
 *   the scaffolder. So these files get a second ending ({@linkcode DATA_FOLDERS}).
 * - **No commands.** An npm package of JSR has no `bin`.
 * @author MathAid
 */

import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, posix } from 'node:path';

import { DATA_ENDING } from '../packages/create/src/create.const.ts';

import { ROOT, type IManifest, type IWorkspacePackage } from './workspace-packages.ts';

/** The address of the repository, for the links of a README. */
const REPOSITORY = 'https://github.com/webkrnl/webkrnl';

/** The comment that names the declaration file of a JavaScript file. */
const SELF_TYPES = '@ts-self-types';

/**
 * The folders with code files that the package reads as text, and never runs. The scaffolder removes the
 * second ending when it copies a file (`DATA_ENDING` of `@webkrnl/create`).
 */
export const DATA_FOLDERS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  create: Object.freeze(['templates']),
});

/**
 * @summary The fields of a manifest that only this script and the package check read.
 */
export interface IPublishManifest extends IManifest {
  /** The files of the package. */
  readonly files: readonly string[];
  /** The fields that pnpm puts in the published manifest. */
  readonly publishConfig: {
    /** The programs: the file of each command. */
    readonly bin?: Readonly<Record<string, string>>;
    /** The entry points: a file, or the files for the types and for the code. */
    readonly exports: Readonly<
      Record<
        string,
        | string
        | {
            /** The declaration file. */
            readonly types: string;
            /** The JavaScript file. */
            readonly import: string;
          }
      >
    >;
  };
}

/**
 * @summary The config that JSR reads for a package.
 */
export interface IJsrConfig {
  /** The name, with the scope. */
  readonly name: string;
  /** The version. */
  readonly version: string;
  /** The license, as an SPDX name. */
  readonly license: string;
  /** The JavaScript file of each entry point. */
  readonly exports: Readonly<Record<string, string>>;
  /** The address of each package that the code imports. */
  readonly imports: Readonly<Record<string, string>>;
}

/**
 * @summary Writes the config of a package for JSR.
 *
 * @example
 * Example 1: A package with a command
 * ```ts
 * jsrConfig(manifest).exports; // { '.': './dist/index.js', './bin': './dist/cli/cli.js' }
 * ```
 *
 * @example
 * Example 2: The dependencies
 * ```ts
 * jsrConfig(manifest).imports['@webkrnl/core']; // 'jsr:@webkrnl/core@0.1.0'
 * ```
 *
 * All the packages have one version, so a package names the exact version of another one, as on npm.
 *
 * @param {IPublishManifest} manifest The `package.json`.
 * @returns {IJsrConfig} The config.
 */
export function jsrConfig(manifest: IPublishManifest): IJsrConfig {
  const { bin = {}, exports } = manifest.publishConfig;
  const imports: Record<string, string> = {};
  for (const [name, range] of Object.entries({
    ...manifest.peerDependencies,
    ...manifest.dependencies,
  })) {
    if (range.startsWith('workspace:')) {
      imports[name] = `jsr:${name}@${manifest.version}`;
    } else {
      // An address takes one range. JSR has no peer dependencies, so it is the newest one.
      const newest = range.split('||').at(-1)?.trim() ?? range;
      imports[name] = `npm:${name}@${newest}`;
      // The address of a file in the package needs the first slash.
      imports[`${name}/`] = `npm:/${name}@${newest}/`;
    }
  }
  return {
    name: manifest.name,
    version: manifest.version,
    license: manifest.license ?? 'UNLICENSED',
    exports: {
      ...Object.fromEntries(
        Object.entries(exports).flatMap(([path, target]) =>
          typeof target === 'string' ? [] : [[path, target.import]],
        ),
      ),
      ...Object.fromEntries(Object.values(bin).map((file) => ['./bin', file])),
    },
    imports,
  };
}

/**
 * @summary Makes the links and the pictures of a README work outside the repository. npm does this itself, and JSR does not.
 * @param {string} text The README.
 * @param {string} folder The name of the folder of the package.
 * @param {string} version The version, for the tag in the address.
 * @returns {string} The README with full addresses.
 */
export function absoluteLinks(text: string, folder: string, version: string): string {
  const page = `${REPOSITORY}/blob/v${version}/packages/${folder}/`;
  // The page of a file is HTML. A picture needs the file.
  const file = `${REPOSITORY.replace('//github.com/', '//raw.githubusercontent.com/')}/v${version}/packages/${folder}/`;
  return text
    .replace(
      /\]\((?![a-z][\w+.-]*:|#|\/)([^)\s]+)/gi,
      (_all, path: string) => `](${new URL(path, page).href}`,
    )
    .replace(
      /\b(src|srcset)="(?![a-z][\w+.-]*:|\/)([^"\s]+)"/gi,
      (_all, name: string, path: string) => `${name}="${new URL(path, file).href}"`,
    );
}

/**
 * @summary Adds the comment that names the declaration file to a JavaScript file.
 * @param {string} text The JavaScript.
 * @param {string} types The name of the declaration file, beside the JavaScript file.
 * @returns {string} The JavaScript with the comment. It goes after a `#!` line.
 */
export function withSelfTypes(text: string, types: string): string {
  if (text.includes(SELF_TYPES)) {
    return text;
  }
  const line = `/* ${SELF_TYPES}="./${types}" */\n`;
  const start = text.startsWith('#!') ? text.indexOf('\n') + 1 : 0;
  return `${text.slice(0, start)}${line}${text.slice(start)}`;
}

/**
 * @summary Gives the code files that are only data a second ending, so that Deno leaves them as they are.
 * @param {string} dir The folder of the staged package.
 * @param {readonly string[]} folders The folders with such files, in the package.
 * @param {ReadonlySet<string>} reached The files that an entry point reaches. They keep their names.
 * @returns {void}
 */
function hideData(dir: string, folders: readonly string[], reached: ReadonlySet<string>): void {
  for (const folder of folders) {
    for (const name of readdirSync(join(dir, folder), { recursive: true, encoding: 'utf8' })) {
      const file = join(dir, folder, name);
      if (CODE_FILE.test(name) && !reached.has(file) && statSync(file).isFile()) {
        renameSync(file, `${file}${DATA_ENDING}`);
      }
    }
  }
}

/**
 * @summary Writes the packages into a folder, as one Deno workspace that `deno publish` takes.
 *
 * @description
 * The function reads the `dist` folders, so build the packages first. It changes nothing in the
 * repository.
 *
 * @param {string} out The folder. It must be outside the repository, and empty.
 * @param {readonly IWorkspacePackage[]} packages The packages.
 * @returns {void}
 * @throws {Error} When a package is not built, or when no entry point reaches a worker.
 */
export function stageForJsr(out: string, packages: readonly IWorkspacePackage[]): void {
  for (const { folder, dir } of packages) {
    const manifest = JSON.parse(
      readFileSync(join(dir, 'package.json'), 'utf8'),
    ) as IPublishManifest;
    const target = join(out, folder);
    mkdirSync(target, { recursive: true });
    if (!existsSync(join(dir, 'dist'))) {
      throw new Error(`${manifest.name} is not built. Run "pnpm build".`);
    }
    for (const file of manifest.files.filter((name) => existsSync(join(dir, name)))) {
      cpSync(join(dir, file), join(target, file), { recursive: true });
    }
    cpSync(join(ROOT, 'LICENSE'), join(target, 'LICENSE'));
    writeFileSync(
      join(target, 'README.md'),
      absoluteLinks(readFileSync(join(dir, 'README.md'), 'utf8'), folder, manifest.version),
    );
    for (const name of readdirSync(join(target, 'dist'), { recursive: true, encoding: 'utf8' })) {
      const file = join(target, 'dist', name);
      const types = typesOf(file);
      if (file.endsWith('.js') && existsSync(types)) {
        writeFileSync(file, withSelfTypes(readFileSync(file, 'utf8'), basename(types)));
      }
    }
    const config = jsrConfig(manifest);
    writeFileSync(join(target, 'deno.json'), `${JSON.stringify(config, null, 2)}\n`);
    const reached = reachedFiles(target, config);
    const lost = workerFiles(target).filter((file) => !reached.has(file));
    if (lost.length > 0) {
      throw new Error(
        `${manifest.name} opens a file that no entry point reaches: ${lost.join(', ')}. Add it to "exports".`,
      );
    }
    hideData(target, DATA_FOLDERS[folder] ?? [], reached);
  }
  writeFileSync(
    join(out, 'deno.json'),
    `${JSON.stringify(
      {
        workspace: packages.map(({ folder }) => `./${folder}`),
        nodeModulesDir: 'none',
        lock: false,
      },
      null,
      2,
    )}\n`,
  );
}

/** The specifier of an import, an export or an `import()`, in JavaScript or in TypeScript. */
const MODULE_SPECIFIER =
  /(^[ \t]*(?:import|export)\s+(?:[^"';]*?\sfrom\s+)?|^[ \t]*\}\s*from\s+|\bimport\(\s*)(["'])([^"'\n]+)\2/gm;

/** A file that Deno reads as code: JavaScript, TypeScript, or a declaration file. */
const CODE_FILE = /\.(?:[cm]?[jt]s|[jt]sx)$/;

/**
 * @summary Changes the specifier of each import in a file, and not the examples in its comments.
 * @param {string} text The code.
 * @param {(specifier: string) => string} change Returns the new specifier.
 * @returns {string} The code with the new specifiers.
 */
function changeSpecifiers(text: string, change: (specifier: string) => string): string {
  return text.replace(
    MODULE_SPECIFIER,
    (all: string, start: string, quote: string, specifier: string, offset: number) => {
      const line = text.slice(text.lastIndexOf('\n', offset) + 1, offset);
      return /^\s*(?:\*|\/[/*])/.test(line) ? all : `${start}${quote}${change(specifier)}${quote}`;
    },
  );
}

/**
 * @summary Finds the files that the entry points of a staged package reach. The search follows the declaration files too.
 * @param {string} dir The folder of the staged package.
 * @param {IJsrConfig} config Its config.
 * @returns {Set<string>} The paths of the files.
 */
function reachedFiles(dir: string, config: IJsrConfig): Set<string> {
  const seen = new Set(Object.values(config.exports).map((path) => join(dir, path)));
  // A set gives the values that the loop adds too.
  for (const file of seen) {
    const text = readFileSync(file, 'utf8');
    const isTypes = file.endsWith('.d.ts');
    const add = (path: string): void => {
      if (existsSync(path)) {
        seen.add(path);
      }
    };
    if (!isTypes && text.includes(SELF_TYPES)) {
      add(typesOf(file));
    }
    changeSpecifiers(text, (specifier) => {
      if (specifier.startsWith('.')) {
        const target = join(dirname(file), specifier);
        add(isTypes ? typesOf(target) : target);
        // A script with no comment for its types can have a declaration file beside it.
        add(isTypes ? target : typesOf(target));
      }
      return specifier;
    });
  }
  return seen;
}

/**
 * @summary Returns the path of the declaration file of a JavaScript file.
 * @param {string} file The path of the JavaScript file.
 * @returns {string} The path.
 */
function typesOf(file: string): string {
  return file.replace(/\.js$/, '.d.ts');
}

/** An address of a package in the form of Deno: the registry, the name, the range, and the path in it. */
const PACKAGE_ADDRESS = /^(?:jsr|npm):\/?(?:@[^/@]+\/)?[^/@]+@[^/]+(?:\/.*)?$/;

/** The lines of a comment. An example in a comment is not code. */
const COMMENTS = /^\s*(?:\/\*|\*|\/\/).*$/gm;

/** The address of a file beside the code, as a unit gives it to a worker. */
const FILE_ADDRESS = /new URL\(\s*(["'])(\.[^"'\n]+\.js)\1,\s*import\.meta\.url/g;

/**
 * @summary Finds the files that the code opens by their address. These are the workers.
 * @param {string} dir The folder of the staged package.
 * @returns {string[]} The paths of the files.
 */
function workerFiles(dir: string): string[] {
  return readdirSync(join(dir, 'dist'), { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.js'))
    .flatMap((name) => {
      const file = join(dir, 'dist', name);
      const code = readFileSync(file, 'utf8').replace(COMMENTS, '');
      return [...code.matchAll(FILE_ADDRESS)].map(([, , path = '']) => join(dirname(file), path));
    });
}

/**
 * @summary Finds the imports that do not load from JSR, in the files that Deno sends.
 *
 * @example
 * Example 1: A correct file
 * ```ts
 * findBrokenImports(new Map([['dist/a.js', "import 'jsr:@webkrnl/core@0.1.0/worker';"]])); // []
 * ```
 *
 * @example
 * Example 2: A package that is not in the import map
 * ```ts
 * findBrokenImports(new Map([['dist/a.js', "import './@webkrnl/core/worker';"]]));
 * // ["dist/a.js: './@webkrnl/core/worker' is not a file of the package"]
 * ```
 *
 * @param {ReadonlyMap<string, string>} files The text of each file, by its path in the package, with `/` separators.
 * @returns {string[]} One sentence for each import.
 */
export function findBrokenImports(files: ReadonlyMap<string, string>): string[] {
  const problems: string[] = [];
  for (const [path, text] of files) {
    if (!CODE_FILE.test(path)) continue;
    changeSpecifiers(text, (specifier) => {
      if (specifier.startsWith('.')) {
        const target = posix.join(posix.dirname(path), specifier);
        if (!files.has(target)) {
          problems.push(`${path}: '${specifier}' is not a file of the package`);
        }
      } else if (!/^(?:jsr:|npm:|node:)/.test(specifier)) {
        problems.push(`${path}: '${specifier}' has no address`);
      } else if (!specifier.startsWith('node:') && !PACKAGE_ADDRESS.test(specifier)) {
        problems.push(`${path}: '${specifier}' has no version`);
      }
      return specifier;
    });
  }
  return problems;
}
