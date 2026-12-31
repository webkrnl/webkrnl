/**
 * @fileoverview
 * @summary The address of the documentation site.
 * @description
 * The deploy, the messages and the release notes need the same address. The variable `DOCS_URL` gives another
 * one, for a test site.
 * @author MathAid
 */

/** The address of the site. `tools/docs-site/wrangler.jsonc` has the same domain. */
const SITE = 'https://webkrnl.mathaid.dev';

/**
 * @summary Returns the address of the site.
 * @param {Readonly<Record<string, string | undefined>>} env The settings.
 * @returns {string} `DOCS_URL` when it is an address, else the address of the site.
 */
export function docsAddress(env: Readonly<Record<string, string | undefined>>): string {
  const url = (env['DOCS_URL'] ?? '').trim();
  return URL.canParse(url) ? url : SITE;
}
