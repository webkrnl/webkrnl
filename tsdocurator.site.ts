/**
 * @fileoverview
 * @summary The config of the documentation site on Cloudflare: the usual config, and the sign-in for the internal documents.
 * @description
 * `pnpm docs:site` uses `tsdocurator.config.yaml`, for one reader on their own computer. This file is only for
 * the site. The clone of the private repository in `docs/internal/` gives the internal documents.
 *
 * ```text
 *   docs-site/site             the public files. An internal document there only asks for a sign-in.
 *   docs-site/site-protected   the internal documents, for the private Worker
 * ```
 *
 * The Workers are in `tools/docs-site`, and `.github/workflows/docs.yml` publishes them.
 * @author MathAid
 */

import { defineConfig, loadConfig } from '@tsdocurator/cli';

/** The usual config. */
const usual = await loadConfig(import.meta.dirname, 'tsdocurator.config.yaml');

export default defineConfig({
  ...usual.config,
  out: 'docs-site/site',
  // Cloudflare takes 20 000 files for free.
  releases: { ...usual.config.releases, limit: 5 },
  signIn: {
    protect: ['docs/internal/**'],
    handlers: 'tools/docs-site/sign-in.js',
    content: '/protected/',
  },
});
