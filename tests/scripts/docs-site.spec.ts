/**
 * @fileoverview
 * @summary Tests of the scripts of the website and of the release notes.
 * @author MathAid
 */

import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { docsAddress } from '../../scripts/docs-address.ts';
import {
  fontLinks,
  hashOf,
  importMapOf,
  siteHeaders,
  siteRedirects,
} from '../../scripts/docs-headers.ts';
import {
  findLeaks,
  findTexts,
  plainText,
  privateTexts,
  workerSecrets,
  wranglerEnvironment,
} from '../../scripts/docs-site.ts';
import { releaseNotes, type IReleaseFacts } from '../../scripts/release-notes.ts';

/** A sentence of an internal document. */
const SECRET = 'We sell the "duck" & the pond to nobody else in this year, 5 < 6.';

describe('The check for internal texts', () => {
  const texts = privateTexts('A.md', `# A\n\n1. ${SECRET}\n- short\n`);

  it('takes the long lines of a document, with their number', () => {
    expect(texts).toHaveLength(1);
    expect(texts[0]?.place).toBe('A.md:3');
    expect(SECRET).toContain(texts[0]?.text);
  });

  it.each([
    ['a page', `<p>${SECRET.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</p>`],
    [
      'a page with marks in the text',
      `<p>${SECRET.replace('"duck"', '&quot;<em>duck</em>&quot;')}</p>`,
    ],
    ['the search data', JSON.stringify({ text: SECRET })],
    ['a wrapped text', SECRET.replace(' the pond', '\n   the pond')],
  ])('finds the text in %s', (_, content) => {
    const files = new Map([['x', plainText(content)]]);
    expect(findLeaks(texts, files, '')).toEqual(['A.md:3 is in x']);
  });

  it('accepts a text that everybody can read already, and a file with other text', () => {
    expect(findLeaks(texts, new Map([['x', SECRET]]), SECRET)).toEqual([]);
    expect(findLeaks(texts, new Map([['x', 'Only a part: We sell the duck']]), '')).toEqual([]);
  });
});

describe('The search for many texts', () => {
  it('finds the same texts as a search for each one', () => {
    // A small alphabet gives many places that are almost a text.
    let seed = 7;
    const letters = (length: number): string =>
      Array.from({ length }, () => {
        seed = (Math.imul(seed, 1_103_515_245) + 12_345) >>> 0;
        return 'abc'[(seed >>> 16) % 3];
      }).join('');
    const files = new Map(['x', 'y', 'z'].map((name) => [name, letters(3_000)]));
    const texts = [
      ...Array.from({ length: 300 }, () => letters(6 + (seed % 4))),
      ...[...files.values()].flatMap((file) => [file.slice(0, 40), file.slice(-40)]),
    ];
    const plain = texts.flatMap((text) => {
      const file = [...files].find(([, content]) => content.includes(text));
      return file ? [[text, file[0]] as const] : [];
    });
    expect(plain.length).toBeGreaterThan(20);
    expect(plain.length).toBeLessThan(texts.length);
    expect(findTexts(texts, files)).toEqual(new Map(plain));
  });
});

describe('The secrets of the Worker', () => {
  const env = {
    DOCS_GITHUB_CLIENT_ID: 'id',
    DOCS_GITHUB_CLIENT_SECRET: 'client-secret',
    DOCS_SESSION_KEY: 'k'.repeat(43),
    DOCS_READERS: '17, 4242\n',
  };

  it('get their names in the Worker', () => {
    expect(workerSecrets(env)).toEqual({
      problems: [],
      secrets: {
        GITHUB_CLIENT_ID: 'id',
        GITHUB_CLIENT_SECRET: 'client-secret',
        SESSION_KEY: 'k'.repeat(43),
        READERS: '17, 4242',
      },
    });
  });

  it('stop the deploy when one is missing or wrong, with no value in the message', () => {
    expect(workerSecrets({}).problems).toHaveLength(4);
    const { problems } = workerSecrets({
      ...env,
      DOCS_SESSION_KEY: 'weak',
      DOCS_READERS: 'octocat',
    });
    expect(problems).toHaveLength(2);
    expect(problems.join()).not.toMatch(/weak|octocat/);
  });

  it('do not go to Wrangler, which gets only its own settings', () => {
    const job = {
      ...env,
      PATH: '/bin',
      CLOUDFLARE_API_TOKEN: 'cf\n',
      CLOUDFLARE_ACCOUNT_ID: '1',
    };
    expect(wranglerEnvironment(job)).toEqual({
      PATH: '/bin',
      CLOUDFLARE_API_TOKEN: 'cf',
      CLOUDFLARE_ACCOUNT_ID: '1',
    });
  });
});

describe('The address of the website', () => {
  it('is the domain of the site, and DOCS_URL gives another one', () => {
    expect(docsAddress({})).toBe('https://webkrnl.mathaid.dev');
    expect(docsAddress({ DOCS_URL: 'not an address' })).toBe('https://webkrnl.mathaid.dev');
    expect(docsAddress({ DOCS_URL: 'https://docs.test' })).toBe('https://docs.test');
  });

  it('is the domain of the Worker too', () => {
    const file = join(import.meta.dirname, '../../tools/docs-site/wrangler.jsonc');
    expect(readFileSync(file, 'utf8')).toContain(`"pattern": "${new URL(docsAddress({})).host}"`);
  });
});

describe('The security headers', () => {
  const root = join(import.meta.dirname, '..', '..');
  const template = readFileSync(join(root, 'tools/docs-site/_headers'), 'utf8');
  // The documentation generator writes this script in each page.
  const cli = realpathSync(join(root, 'node_modules/@tsdocurator/cli'));
  const base = readFileSync(join(cli, '../site/assets/js/base.js'), 'utf8');
  const face = (name: string, style: string, range: string): string =>
    `@font-face{font-family:'A';font-style:${style};src:url(../fonts/${name}.woff2?v=1.0.0) format('woff2');unicode-range:${range}}`;
  const pageAt = (depth: string): string =>
    `<html lang="en" data-root="${depth}" data-version="1.0.0" data-build="ab12"><script src="x.js"></script>`;

  it('name the import map of each depth, and the script of a redirect', () => {
    const { text, problems } = siteHeaders(
      template,
      new Map([
        ['1.0.0/assets/js/base.js', base],
        ['1.0.0/assets/css/site.css', face('a', 'normal', 'U+0000-00FF')],
        ['1.0.0/en/index.html', pageAt('../../')],
        ['1.0.0/en/tree.html', pageAt('../../')],
        ['1.0.0/en/guide/local-server.html', pageAt('../../../')],
        ['latest/en/index.html', '<style>a{}</style><a href="b.html">b</a><script>go()</script>'],
        ['index.html', '<style>b{}</style><a href="1.0.0/en/index.html">Open</a>'],
        ['versions.html', '<html lang="en"><a href="1.0.0/en/index.html">1.0.0</a>'],
      ]),
    );
    expect(problems).toEqual([]);
    expect(text.startsWith(template.trimEnd())).toBe(true);
    const rules = text.slice(template.trimEnd().length).trim().split('\n\n');
    expect(rules.map((rule) => rule.split('\n')[0])).toEqual([
      '/1.0.0/*',
      '/index.html',
      '/latest/*',
      '/1.0.0/en/*',
    ]);
    expect(rules[3]).toContain(
      '\n  Link: </1.0.0/assets/fonts/a.woff2?v=1.0.0>; rel=preload; as=font;',
    );
    for (const rule of rules.slice(0, 3)) {
      expect(rule.split('\n')[1]).toBe('  ! Content-Security-Policy');
    }
    const maps = ['../../', '../../../'].map((depth) =>
      hashOf(importMapOf(base, `${depth}1.0.0/`, '?v=ab12')),
    );
    expect([...(rules[0] ?? '').matchAll(/'sha256-[^']+'/g)].map(String).sort()).toEqual(
      maps.sort(),
    );
    expect(rules[1]).toContain(`style-src 'self' ${hashOf('b{}')} https://fonts.googleapis.com;`);
    expect(rules[1]).toContain("script-src 'self' blob:;");
    expect(rules[2]).toContain(`style-src 'self' ${hashOf('a{}')} https://fonts.googleapis.com;`);
    expect(rules[2]).toContain(`script-src 'self' ${hashOf('go()')} blob:;`);
  });

  it('load the upright Latin fonts with the page', () => {
    const css = [
      face('a', 'normal', 'U+0000-00FF'),
      face('b', 'italic', 'U+0000-00FF'),
      face('c', 'normal', 'U+0370-0377'),
      face('d', 'normal', 'U+0000-00FF'),
    ].join('\n');
    expect(fontLinks(css, '1.0.0/')).toBe(
      ['a', 'd']
        .map(
          (name) =>
            `</1.0.0/assets/fonts/${name}.woff2?v=1.0.0>; rel=preload; as=font; type="font/woff2"; crossorigin`,
        )
        .join(', '),
    );
    expect(fontLinks('a{}', '1.0.0/')).toBe('');
  });

  it('let a page load its fonts from the site and from Google, and keep the ones of the site', () => {
    expect(template).toContain("font-src 'self' https://fonts.gstatic.com;");
    expect(template).toContain("style-src 'self' https://fonts.googleapis.com;");
    expect(template).toMatch(
      /\n\/:version\/assets\/fonts\/\*\n {2}Cache-Control: public, max-age=31536000, immutable\n/,
    );
  });

  it('have the import map that the page writes', () => {
    expect(JSON.parse(importMapOf(base, '../../1.0.0/', '?v=ab12'))).toMatchObject({
      imports: {
        '@webkrnl/core': '../../1.0.0/assets/js/vendor/webkrnl/core/index.js',
        '../../1.0.0/assets/js/news.js': '../../1.0.0/assets/js/news.js?v=ab12',
      },
    });
    expect(() => importMapOf('var a;', '', '')).toThrow('importMap');
  });

  it('stop the deploy for a file of another server, and for a line that is too long', () => {
    const image = '<img alt="" src="https://img.test/badge.svg">';
    const script = (index: number): string => `<script>go(${index})</script>`;
    const { problems } = siteHeaders(
      template,
      new Map([
        ['1.0.0/en/a.html', image],
        ['1.0.0/en/b.html', Array.from({ length: 40 }, (_, index) => script(index)).join('')],
      ]),
    );
    expect(problems).toHaveLength(2);
    expect(problems[0]).toContain('1.0.0/en/a.html loads from https://img.test');
    expect(problems[1]).toContain('Cloudflare takes 2000');
  });
});

describe('The redirect of the start page', () => {
  const root = '<meta http-equiv="refresh" content="0; url=1.0.0/en/index.html"><title>x</title>';

  it('goes to the newest version', () => {
    expect(siteRedirects(root)).toBe(
      '/ /1.0.0/en/index.html 302\n/index.html /1.0.0/en/index.html 302\n',
    );
  });

  it('stays in the page when the browser picks the language', () => {
    expect(siteRedirects(`<script>pick()</script>${root}`)).toBe('');
    expect(siteRedirects('<title>x</title>')).toBe('');
  });
});

describe('The release notes', () => {
  const facts: IReleaseFacts = {
    tag: 'v0.2.0',
    message: 'Private code has pages.',
    packages: ['@s/core'],
    registries: ['github'],
    before: 'v0.1.0',
    commits: [{ hash: 'abc1234', title: 'Read `@param <T>` and @throws in <T> (Q-1)' }],
    docs: 'https://docs.test/0.2.0/en/index.html',
  };

  it('have the text of the changelog, the docs, the packages and the commits', () => {
    expect(releaseNotes(facts)).toBe(
      [
        'Private code has pages.',
        '',
        '[The docs of 0.2.0](https://docs.test/0.2.0/en/index.html)',
        '',
        '## Packages, 0.2.0',
        '',
        '- `@s/core`: [GitHub Packages](https://github.com/webkrnl/webkrnl/pkgs/npm/core)',
        '',
        '## Changes',
        '',
        '- abc1234 Read `@param <T>` and @<!-- -->throws in &lt;T> (Q-1)',
        '',
        '[All changes since v0.1.0](https://github.com/webkrnl/webkrnl/compare/v0.1.0...v0.2.0)',
        '',
      ].join('\n'),
    );
  });

  it('link each package to every registry that has it', () => {
    expect(releaseNotes({ ...facts, registries: ['github', 'npm', 'jsr'] })).toContain(
      ', [npm](https://www.npmjs.com/package/@s/core/v/0.2.0), [JSR](https://jsr.io/@s/core@0.2.0)\n',
    );
  });

  it('are short for the first release', () => {
    const { before: _, docs: __, ...first } = facts;
    const text = releaseNotes({ ...first, message: '', commits: [] });
    expect(text.startsWith('## Packages')).toBe(true);
    expect(text).toContain('This is the first release from this repository.');
  });
});
