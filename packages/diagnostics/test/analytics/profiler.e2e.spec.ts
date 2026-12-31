/// <reference types="node" />
/**
 * @fileoverview
 * @summary The profiler of Analytics in real browsers, with and without its header.
 * @description
 * The page is served by request interception at `https://site.test/`, so only
 * this test sends the header `Document-Policy: js-profiling`.
 * @author MathAid
 */

import { fileURLToPath } from 'node:url';

import { chromium, firefox, webkit, type Browser } from 'playwright';
import { rolldown } from 'rolldown';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  contextOptionsFor,
  launchOptionsFor,
  selectInstallations,
} from '../../../../playwright.config';
import type { IProfileSummary } from '../../src';

const SITE = 'https://site.test/';

interface IPageResult {
  readonly available: boolean | null;
  readonly errors: readonly string[];
  readonly results: readonly string[];
  readonly hasProfiler: boolean;
  readonly events: readonly (IProfileSummary & { readonly profile: string })[];
}

let html = '';

beforeAll(async () => {
  const build = await rolldown({
    input: fileURLToPath(new URL('./e2e/profiler-page.ts', import.meta.url)),
    platform: 'browser',
    logLevel: 'silent',
  });
  const { output } = await build.generate({ format: 'iife' });
  const bundle = output[0].code.replace(/<\/script/gi, '<\\/script');
  html = `<!doctype html><meta charset="utf-8"><title>profiler</title><body><script>${bundle}</script></body>`;
});

for (const installation of selectInstallations()) {
  describe(`The profiler on ${installation.id}`, () => {
    let browser: Browser;
    const engine = { chromium, firefox, webkit }[installation.engine];

    beforeAll(async () => {
      browser = await engine.launch(launchOptionsFor(installation));
    });
    afterAll(async () => {
      await browser?.close();
    });

    const load = async (headers: Record<string, string>): Promise<IPageResult> => {
      const context = await browser.newContext(contextOptionsFor(installation));
      try {
        await context.route('**/*', (route) =>
          route.fulfill({ contentType: 'text/html', headers, body: html }),
        );
        const page = await context.newPage();
        await page.goto(SITE);
        return await page.evaluate(
          () => (globalThis as unknown as { __profile: Promise<IPageResult> }).__profile,
        );
      } finally {
        await context.close();
      }
    };

    it('shows the slow function, or runs the work without a profile', async () => {
      const page = await load({ 'document-policy': 'js-profiling' });
      expect(page.results).toEqual(['the result', 'the result']);
      expect(page.errors).toEqual([]);
      expect(page.available).toBe(page.hasProfiler);
      expect(page.hasProfiler).toBe(installation.engine === 'chromium');
      if (!page.hasProfiler) return;
      expect(page.events).toHaveLength(1);
      const [{ profile, samples, functions }] = page.events as [IPageResult['events'][number]];
      expect(profile).toBe('busy');
      expect(samples).toBeGreaterThan(5);
      expect(functions[0]).toMatchObject({ name: 'busyWork', url: SITE });
      expect(functions[0]!.self).toBeGreaterThan(samples / 2);
    });

    it('reports a page without the header one time, and the work still runs', async () => {
      const page = await load({});
      expect(page.results).toEqual(['the result', 'the result']);
      expect(page.events).toEqual([]);
      expect(page.available).toBe(false);
      expect(page.errors).toEqual(page.hasProfiler ? ['ProfilerBlockedError'] : []);
    });
  });
}
