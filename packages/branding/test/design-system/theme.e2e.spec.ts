/// <reference types="node" />
/**
 * @fileoverview
 * @summary The stylesheet of `renderThemeCss` in real browsers, against `themeValues`.
 * @description
 * Before the Design System starts, the page has only the attributes of the
 * explicit preferences. The stylesheet takes the rest from the media queries.
 * These tests emulate each device, set the attributes, and compare each custom
 * property with the value that the subsystem writes after its start.
 * @author MathAid
 */

import { chromium, firefox, webkit, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  contextOptionsFor,
  launchOptionsFor,
  selectInstallations,
} from '../../../../playwright.config';
import {
  DEFAULT_APPEARANCE,
  DEFAULT_TOKENS,
  checkTokens,
  renderThemeCss,
  resolveTheme,
  themeValues,
  type IAppearancePreferences,
  type IDevicePreferences,
  type ITokenSet,
} from '../../src/design-system';

const SCHEMES = ['system', 'light', 'dark'] as const;
const CONTRASTS = ['system', 'normal', 'more'] as const;
const DENSITIES = ['comfortable', 'compact', 'spacious'] as const;
const DEVICES = [false, true].flatMap((dark) =>
  [false, true].map((moreContrast) => ({ dark, moreContrast })),
);

type TValues = Record<string, string>;

/**
 * A token set with one token for each combination of modes that can change it.
 * The value of a token names its mode, so a wrong value shows the rule that won.
 */
function everyCombination(): ITokenSet {
  const names = ['dark', 'contrast', 'dark-contrast', 'compact', 'spacious'];
  const base: TValues = {};
  const modes = names.map((): TValues => ({}));
  for (const group of ['probe', 'motion.duration']) {
    for (let bits = 0; bits < 2 ** names.length; bits++) {
      const changedBy = names.filter((_, index) => bits & (1 << index));
      const token = `${group}.${changedBy.join('-and-') || 'none'}`;
      base[token] = 'base';
      changedBy.forEach((name) => (modes[names.indexOf(name)]![token] = name));
    }
  }
  const [dark, contrast, darkContrast, compact, spacious] = modes as [
    TValues,
    TValues,
    TValues,
    TValues,
    TValues,
  ];
  return { base, modes: { dark, contrast, darkContrast, density: { compact, spacious } } };
}

/** Emulates a device, and makes sure that the media queries of the page see it. */
async function emulate(page: Page, device: IDevicePreferences) {
  await page.emulateMedia({
    colorScheme: device.dark ? 'dark' : 'light',
    contrast: device.moreContrast ? 'more' : 'no-preference',
    reducedMotion: device.reducedMotion ? 'reduce' : 'no-preference',
  });
  const seen = await page.evaluate(() => ({
    dark: matchMedia('(prefers-color-scheme: dark)').matches,
    moreContrast: matchMedia('(prefers-contrast: more)').matches,
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
  }));
  expect(seen).toEqual(device);
}

/** The custom properties of the root for each set of preferences. `system` sets no attribute. */
function paint(page: Page, names: string[], mixes: readonly IAppearancePreferences[]) {
  const states = mixes.map((mix) => ({
    'data-color-scheme': mix.colorScheme === 'system' ? null : mix.colorScheme,
    'data-contrast': mix.contrast === 'system' ? null : mix.contrast,
    'data-density': mix.density,
  }));
  return page.evaluate(
    ({ names, states }) =>
      states.map((attributes) => {
        const root = document.documentElement;
        for (const [name, value] of Object.entries(attributes)) {
          if (value === null) root.removeAttribute(name);
          else root.setAttribute(name, value);
        }
        const computed = getComputedStyle(root);
        return Object.fromEntries(
          names.map((name) => [name, computed.getPropertyValue(name).trim()]),
        );
      }),
    { names, states },
  );
}

/** Compares the page with `themeValues`, for each mix of a scheme, a contrast and a density on a device. */
async function compare(
  page: Page,
  tokens: ITokenSet,
  device: IDevicePreferences,
  densities: readonly IAppearancePreferences['density'][],
) {
  await page.setContent(`<!doctype html><style>${renderThemeCss(tokens)}</style>`);
  await emulate(page, device);
  const mixes = SCHEMES.flatMap((colorScheme) =>
    CONTRASTS.flatMap((contrast) =>
      densities.map((density) => ({ ...DEFAULT_APPEARANCE, colorScheme, contrast, density })),
    ),
  );
  const expected = mixes.map((mix) => themeValues(tokens, resolveTheme(mix, device)));
  const painted = await paint(page, Object.keys(expected[0]!), mixes);
  // Only the differences, so that a failure names the state, the property and the rule that won.
  const wrong = mixes.flatMap((mix, index) =>
    Object.entries(expected[index]!)
      .filter(([name, value]) => painted[index]![name] !== value)
      .map(
        ([name, value]) =>
          `scheme=${mix.colorScheme} contrast=${mix.contrast} density=${mix.density}: ` +
          `${name} is ${painted[index]![name]}, not ${value}`,
      ),
  );
  expect(wrong).toEqual([]);
}

for (const installation of selectInstallations()) {
  describe(`The theme stylesheet on ${installation.id}`, () => {
    let browser: Browser;
    let page: Page;
    const engine = { chromium, firefox, webkit }[installation.engine];

    beforeAll(async () => {
      browser = await engine.launch(launchOptionsFor(installation));
      page = await browser.newPage(contextOptionsFor(installation));
    });
    afterAll(async () => {
      await browser?.close();
    });

    for (const { dark, moreContrast } of DEVICES) {
      const name = `a ${dark ? 'dark' : 'light'} device ${moreContrast ? 'with' : 'without'} more contrast`;

      it(`paints the values of themeValues for each scheme and contrast, on ${name}`, async () => {
        const device = { dark, moreContrast, reducedMotion: false };
        await compare(page, DEFAULT_TOKENS, device, ['comfortable']);
        await compare(page, everyCombination(), device, ['comfortable']);
      });

      it(`keeps the density and the reduced motion over the other modes, on ${name}`, async () => {
        const tokens = everyCombination();
        checkTokens(tokens);
        await compare(page, tokens, { dark, moreContrast, reducedMotion: false }, DENSITIES);
        await compare(page, tokens, { dark, moreContrast, reducedMotion: true }, DENSITIES);
      });
    }
  });
}
