/**
 * @fileoverview
 * @summary Writes the files `_headers` and `_redirects` of the website of WebKrnl.
 * @description
 * The policy in `_headers` lets a page run the scripts of the site, and no script that is in the page.
 * Three texts must be in a page. The policy names each one by its hash:
 *
 * ```text
 *   the script of a redirect    one text, on all pages of "latest"
 *   the style of a redirect     one text, on the same pages and on the root page
 *   the import map of base.js   one text for each version, build and depth of a page
 * ```
 *
 * A line of `_headers` has a limit, so each folder of the site has a policy of its own.
 *
 * The pages of a version also have a `Link` header with their fonts. A browser finds a font only when it
 * has the style sheet, and then the text changes its look on the screen. With the header, the browser
 * loads both at the same time. The header is not in the pages, because Chrome refuses such a link in a
 * page from the disk.
 * @author MathAid
 */

import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';

/** The longest line that Cloudflare takes. */
const LINE_LIMIT = 2_000;

/** The places for the hashes in the policy of the template: the one of the scripts, and the one of the styles. */
const PLACES = Object.freeze({ script: "script-src 'self'", style: "style-src 'self'" } as const);

/** The name of the policy. */
const POLICY = 'Content-Security-Policy';

/**
 * @summary The headers of a site.
 */
export interface ISiteHeaders {
  /** The text of the file `_headers`. */
  readonly text: string;
  /** What the policy does not allow, and what Cloudflare does not take. */
  readonly problems: readonly string[];
}

/**
 * @summary Returns the import map that `base.js` writes in a page.
 * @description
 * It runs the function `importMap` of that file, so the text is the same, character for character.
 * @param {string} script The text of `base.js`.
 * @param {string} folder The address of the version folder, from the page. For example, `../../1.0.0/`.
 * @param {string} stamp The end of the address of a script, such as `?v=2fb770ad`.
 * @returns {string} The text of the import map.
 * @throws {Error} When the file has no such function.
 */
export function importMapOf(script: string, folder: string, stamp: string): string {
  const [source] = /^ {2}function importMap\([^]*?^ {2}\}$/m.exec(script) ?? [];
  if (source === undefined) {
    throw new Error('The file base.js has no function "importMap".');
  }
  return String(runInNewContext(`(${source})(folder, stamp)`, { folder, stamp }));
}

/**
 * @summary Returns the name of a script in a policy.
 * @param {string} text The text between the tags.
 * @returns {string} The hash, with its quotes.
 */
export function hashOf(text: string): string {
  return `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
}

/**
 * @summary Reads an attribute of the first tag `html` of a page.
 * @param {string} html The page.
 * @param {string} name The name of the attribute.
 * @returns {string} The value, or `''`.
 */
function rootAttribute(html: string, name: string): string {
  const [tag = ''] = /<html\b[^>]*>/.exec(html) ?? [];
  return new RegExp(` ${name}="([^"]*)"`).exec(tag)?.[1] ?? '';
}

/**
 * @summary Lists the other servers that a page loads something from.
 * @param {string} html The page.
 * @returns {string[]} The origins.
 */
function originsOf(html: string): string[] {
  const tags = html.match(/<(?:script|img|iframe|source|video|audio|embed)\b[^>]*>/g) ?? [];
  const sheets = html.match(/<link\b[^>]*\brel="(?:stylesheet|icon)"[^>]*>/g) ?? [];
  return [...tags, ...sheets].flatMap((tag) => {
    const [, address = ''] = / (?:src|href)="(https?:\/\/[^"]+)"/.exec(tag) ?? [];
    return URL.canParse(address) ? [new URL(address).origin] : [];
  });
}

/**
 * @summary Writes the `Link` header with the fonts that each page of a version shows at once.
 * @description
 * They are the upright faces with the Latin letters: one for the headings, one for the text and one for the code.
 * @param {string} css The style sheet of the version.
 * @param {string} folder The folder of the version, with its `/`.
 * @returns {string} The value of the header, or `''` for a style sheet with no fonts.
 */
export function fontLinks(css: string, folder: string): string {
  return [...css.matchAll(/@font-face\{([^}]*)\}/g)]
    .map(([, rule = '']) => rule)
    .filter((rule) => rule.includes('font-style:normal') && rule.includes('unicode-range:U+0000-'))
    .map((rule) => /url\(\.\.\/([^)]+)\)/.exec(rule)?.[1] ?? '')
    .map(
      (file) =>
        `</${encodeURI(folder)}assets/${file}>; rel=preload; as=font; type="font/woff2"; crossorigin`,
    )
    .join(', ');
}

/**
 * @summary Writes the headers of a site.
 * @param {string} template The file `_headers` with the headers of all files. Its policy allows no script in a page.
 * @param {ReadonlyMap<string, string>} files The pages, and `assets/js/base.js` and `assets/css/site.css` of each version. The names have `/`.
 * @returns {ISiteHeaders} The complete file, and the problems.
 */
export function siteHeaders(template: string, files: ReadonlyMap<string, string>): ISiteHeaders {
  const problems = new Set<string>();
  const policy = new RegExp(`^ +${POLICY}: (.*)$`, 'm').exec(template)?.[1] ?? '';
  for (const place of Object.values(PLACES).filter((each) => !policy.includes(each))) {
    problems.add(`The file _headers has no ${POLICY} with "${place}".`);
  }
  const hashes = new Map<string, Record<keyof typeof PLACES, Set<string>>>();
  const maps = new Set<string>();
  const locales = new Set<string>();
  for (const [path, html] of files) {
    if (!path.endsWith('.html')) {
      continue;
    }
    // A page of the root has a rule of its own, and a folder has one rule for all of its pages.
    const folder = path.slice(0, path.indexOf('/') + 1) || path;
    const own = hashes.get(folder) ?? { script: new Set(), style: new Set() };
    hashes.set(folder, own);
    for (const [, tag, text = ''] of html.matchAll(/<(script|style)>([^]*?)<\/\1>/g)) {
      own[tag as keyof typeof PLACES].add(hashOf(text));
    }
    const build = rootAttribute(html, 'data-build');
    const root = rootAttribute(html, 'data-root');
    if (root !== '') {
      locales.add(path.split('/').slice(0, 2).join('/'));
    }
    if (build !== '' && !maps.has(`${folder}|${root}|${build}`)) {
      maps.add(`${folder}|${root}|${build}`);
      const base = files.get(`${folder}assets/js/base.js`) ?? '';
      own.script.add(hashOf(importMapOf(base, `${root}${encodeURI(folder)}`, `?v=${build}`)));
    }
    for (const origin of originsOf(html).filter((each) => !policy.includes(each))) {
      problems.add(`${path} loads from ${origin}, and the policy in _headers does not allow it.`);
    }
  }
  const rules = [...hashes]
    .filter(([, own]) => own.script.size + own.style.size > 0)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([folder, own]) => {
      const complete = (['script', 'style'] as const).reduce(
        (text, tag) =>
          text.replace(PLACES[tag], () => [PLACES[tag], ...[...own[tag]].sort()].join(' ')),
        policy,
      );
      // "!" removes the policy of the template. With two policies, a browser obeys both.
      return `/${folder}${folder.endsWith('/') ? '*' : ''}\n  ! ${POLICY}\n  ${POLICY}: ${complete}`;
    });
  const fonts = [...locales].sort().flatMap((locale) => {
    const folder = locale.slice(0, locale.indexOf('/') + 1);
    const links = fontLinks(files.get(`${folder}assets/css/site.css`) ?? '', folder);
    return links === '' ? [] : [`/${locale}/*\n  Link: ${links}`];
  });
  const text = `${[template.trimEnd(), ...rules, ...fonts].join('\n\n')}\n`;
  for (const line of text.split('\n').filter((each) => each.length > LINE_LIMIT)) {
    problems.add(
      `A line of _headers has ${line.length} characters, and Cloudflare takes ${LINE_LIMIT}.`,
    );
  }
  return { text, problems: [...problems] };
}

/**
 * @summary Writes the redirects of a site.
 * @description
 * The root page of a site sends the browser to the newest release, so the reader waits for two pages.
 * On this website, Cloudflare does it, and the reader waits for one.
 * @param {string} root The root page, `index.html`.
 * @returns {string} The text of the file `_redirects`, or `''` for a site with some languages. Only the browser knows the language of the reader.
 */
export function siteRedirects(root: string): string {
  const [, to] = /<meta http-equiv="refresh" content="0; url=([^"\s]+)">/.exec(root) ?? [];
  return to === undefined || root.includes('<script>')
    ? ''
    : ['/', '/index.html'].map((from) => `${from} /${to} 302\n`).join('');
}
