/**
 * @fileoverview
 * @summary The conformance rules of the Design System: `BRD-17` to `BRD-26`.
 * @description The text, the source and the procedure of each rule are in `docs/CONFORMANCE.md`.
 * @author MathAid
 */
import {
  assertRule,
  assertSame,
  assertThrows,
  waitUntil,
  type IConformanceRule,
} from '@webkrnl/core/conformance';

import {
  APPEARANCE_KEYS,
  DEFAULT_APPEARANCE,
  DEFAULT_TOKENS,
  THEME_CHANGED,
} from '../../design-system/design-system.const';
import {
  AppearanceValueError,
  DesignSystemNotRunningError,
  DesignTokenError,
} from '../../design-system/design-system.error';
import type { IDesignSystemOptions, ITokenSet } from '../../design-system/design-system.types';
import { contrastRatio } from '../../design-system/tokens/tokens';
import type { IRunningBranding } from '../conformance.types';
import { testMedia, testRoot, testState, withBranding } from '../conformance.utils';

const DESIGN_SYSTEM = 'branding/design-system';

const theme = ({ designSystem }: IRunningBranding) => designSystem.views.theme.getSnapshot();

/** Returns the stand-ins for the page, and the options that use them. */
function page(attributes?: Readonly<Record<string, string>>) {
  const root = testRoot(attributes);
  const media = testMedia();
  const saved: string[] = [];
  const designSystem: IDesignSystemOptions = {
    root,
    matchMedia: media.matchMedia,
    storage: { setItem: (_key, value) => void saved.push(value) },
    schedule: (write) => void Promise.resolve().then(write),
  };
  /** The last saved value of an appearance preference. */
  const last = (key: string) => (JSON.parse(saved.at(-1) ?? '{}') as Record<string, unknown>)[key];
  return { root, media, last, designSystem };
}

/** A small token set, with a value for each mode. */
const smallTokens = (): ITokenSet => ({
  base: {
    'color.text': 'black',
    'color.surface': 'white',
    'space.1': '4px',
    'font.size.md': '1rem',
    'motion.duration.fast': '100ms',
  },
  modes: {
    dark: { 'color.text': 'white', 'color.surface': 'black' },
    contrast: { 'color.surface': 'snow' },
    darkContrast: { 'color.surface': 'jet' },
    density: { compact: { 'space.1': '2px' } },
  },
});

/**
 * @summary Returns the rules of the Design System, in the order of `docs/CONFORMANCE.md`.
 * @returns {readonly IConformanceRule[]} The rules.
 * @internal
 */
export function designSystemRules(): readonly IConformanceRule[] {
  return [
    {
      id: 'BRD-17',
      level: 'must',
      title:
        'A preference with the value system follows the device, also when the device changes. Each other value wins over the device.',
      run: () => {
        const { media, designSystem } = page();
        return withBranding({ designSystem }, async (branding) => {
          const parts = () => {
            const { colorScheme, contrast, reducedMotion } = theme(branding);
            return [colorScheme, contrast, reducedMotion];
          };
          assertSame(parts(), ['light', 'normal', false], 'The theme of a plain device');
          for (const part of ['dark', 'contrast', 'motion']) media.set(part, true);
          await waitUntil(() => theme(branding).reducedMotion, 'The change of the device');
          assertSame(parts(), ['dark', 'more', true], 'The theme after the change of the device');
          await branding.designSystem.commands.setAppearance({
            colorScheme: 'light',
            contrast: 'normal',
            reducedMotion: 'no-preference',
          });
          assertSame(parts(), ['light', 'normal', false], 'The theme that the user chose');
        });
      },
    },
    {
      id: 'BRD-18',
      level: 'must',
      title:
        'The root gets each token as a custom property, with the values of the active modes. The font scale changes only the font sizes, and reduced motion makes the durations 0ms.',
      run: () => {
        const { root, designSystem } = page();
        const tokens = smallTokens();
        return withBranding({ designSystem: { ...designSystem, tokens } }, async (branding) => {
          const { setAppearance, value } = branding.designSystem.commands;
          const names = Object.keys(tokens.base);
          const cases = [
            [{}, ['black', 'white', '4px', '1rem', '100ms']],
            [{ colorScheme: 'dark' }, ['white', 'black', '4px', '1rem', '100ms']],
            [{ contrast: 'more' }, ['white', 'jet', '4px', '1rem', '100ms']],
            [{ colorScheme: 'light' }, ['black', 'snow', '4px', '1rem', '100ms']],
            [{ density: 'compact', fontScale: 1.25 }, ['black', 'snow', '2px', '1.25rem', '100ms']],
            [{ reducedMotion: 'reduce' }, ['black', 'snow', '2px', '1.25rem', '0ms']],
          ] as const;
          for (const [changes, expected] of cases) {
            await setAppearance(changes);
            await branding.platform.settle();
            const what = `after ${JSON.stringify(changes)}`;
            assertSame([...root.properties.values()].slice(0, 5), expected, `The root ${what}`);
            assertSame(names.map(value), expected, `The commands ${what}`);
          }
          assertSame(
            [...root.properties.keys()].slice(0, 2),
            ['--ds-color-text', '--ds-color-surface'],
            'The names of the custom properties',
          );
        });
      },
    },
    {
      id: 'BRD-19',
      level: 'must',
      title:
        'The root gets the theme as attributes, before the start ends. The direction and the language come from Translation. Without it, the direction of the page stays.',
      run: async () => {
        const rtl = page({ dir: 'rtl' });
        const noFrame = { ...rtl.designSystem, schedule: () => {} };
        await withBranding({ designSystem: noFrame }, (branding) => {
          const { attributes } = rtl.root;
          assertSame(
            ['data-color-scheme', 'data-contrast', 'data-density', 'data-reduced-motion'].map((n) =>
              attributes.get(n),
            ),
            ['light', 'normal', 'comfortable', 'false'],
            'The attributes',
          );
          assertSame(
            [attributes.get('dir'), theme(branding).direction],
            ['rtl', 'rtl'],
            'The direction of a page without Translation',
          );
        });
        const auto = page({ dir: 'auto' });
        await withBranding({ designSystem: auto.designSystem }, () =>
          assertSame(auto.root.attributes.get('dir'), 'auto', 'The direction auto of a page'),
        );
        const { root, designSystem } = page({ dir: 'rtl' });
        const translation = { supportedLocales: ['ar'] };
        await withBranding({ designSystem, translation }, async (branding) => {
          const local = () => [root.attributes.get('dir'), root.attributes.get('lang')];
          await waitUntil(() => local()[1] === 'en', 'The language of Translation');
          assertSame(local(), ['ltr', 'en'], 'The direction and the language');
          await branding.translation.commands.setLocale('ar');
          await waitUntil(() => local()[1] === 'ar', 'The new language');
          assertSame(local(), ['rtl', 'ar'], 'The direction and the language after setLocale');
        });
      },
    },
    {
      id: 'BRD-20',
      level: 'must',
      title:
        'setAppearance refuses an unknown preference or value, and then changes nothing. With Settings it writes the settings, and a change of the settings changes the theme.',
      run: async () => {
        const alone = page();
        await withBranding({ designSystem: alone.designSystem }, async (branding) => {
          const { setAppearance } = branding.designSystem.commands;
          for (const wrong of [
            { colorScheme: 'dark', density: 'huge' },
            { fontScale: 9 },
            { fontScale: Number.NaN },
            { unknown: 1 },
            { constructor: 1 },
          ])
            await assertThrows(
              () => setAppearance(wrong as never),
              AppearanceValueError,
              `setAppearance(${JSON.stringify(wrong)})`,
            );
          assertSame(theme(branding).colorScheme, 'light', 'The theme after a refusal');
        });
        const settings = testState(
          Object.fromEntries(
            Object.entries(APPEARANCE_KEYS).map(([key, name]) => [
              name,
              DEFAULT_APPEARANCE[key as keyof typeof DEFAULT_APPEARANCE],
            ]),
          ),
        );
        const setup = { designSystem: page().designSystem, units: [settings.unit] };
        await withBranding(setup, async (branding) => {
          await branding.designSystem.commands.setAppearance({ density: 'compact' });
          await waitUntil(() => theme(branding).density === 'compact', 'The new density');
          assertSame(settings.get(APPEARANCE_KEYS.density), 'compact', 'The setting');
          settings.set({ [APPEARANCE_KEYS.colorScheme]: 'dark' });
          await waitUntil(
            () => theme(branding).colorScheme === 'dark',
            'The theme of the settings',
          );
        });
      },
    },
    {
      id: 'BRD-21',
      level: 'must',
      title:
        'A preview changes the theme and is not saved. Its end gives the saved theme back, and the end of an older preview changes nothing.',
      run: () => {
        const { last, designSystem } = page();
        return withBranding({ designSystem }, async (branding) => {
          const { preview, setAppearance } = branding.designSystem.commands;
          const now = () => {
            const { previewing } = branding.designSystem.views.state.getSnapshot();
            return [theme(branding).colorScheme, previewing, last('colorScheme')];
          };
          await setAppearance({ colorScheme: 'light' });
          const endFirst = preview({ colorScheme: 'dark' });
          assertSame(now(), ['dark', true, 'light'], 'During the preview');
          const endSecond = preview({ colorScheme: 'dark', density: 'compact' });
          endFirst();
          assertSame(now(), ['dark', true, 'light'], 'After the end of the older preview');
          endSecond();
          assertSame(now(), ['light', false, 'light'], 'After the preview');
          assertSame(theme(branding).density, 'comfortable', 'The density after the preview');
        });
      },
    },
    {
      id: 'BRD-22',
      level: 'must',
      title:
        'Each change of the theme is broadcast one time, with the new theme. A preference that does not change the theme is not broadcast.',
      run: () => {
        const { designSystem } = page();
        return withBranding({ designSystem }, async (branding) => {
          const { setAppearance } = branding.designSystem.commands;
          await setAppearance({ colorScheme: 'light' }); // the device has it already
          await setAppearance({ colorScheme: 'dark' });
          await setAppearance({ colorScheme: 'dark' });
          await setAppearance({ fontScale: 1.25 });
          assertSame(
            branding
              .sent(THEME_CHANGED)
              .map((payload) => payload as ReturnType<typeof theme>)
              .map(({ colorScheme, fontScale }) => [colorScheme, fontScale]),
            [
              ['dark', 1],
              ['dark', 1.25],
            ],
            'The broadcasts',
          );
        });
      },
    },
    {
      id: 'BRD-23',
      level: 'must',
      title:
        'token and value refuse an unknown token. A token set with a wrong name, or with a mode value that has no base value, is refused at the start.',
      run: async () => {
        await withBranding({ designSystem: page().designSystem }, async (branding) => {
          const { token, value } = branding.designSystem.commands;
          assertSame(token('color.text'), 'var(--ds-color-text)', 'The reference to a token');
          for (const name of ['color.unknown', 'constructor']) {
            await assertThrows(() => token(name), DesignTokenError, `token(${name})`);
            await assertThrows(() => value(name), DesignTokenError, `value(${name})`);
          }
        });
        const wrong: ITokenSet[] = [
          { base: { 'Color Text': 'black' } },
          { base: { 'color.text': 'black' }, modes: { dark: { 'color.surface': 'black' } } },
        ];
        for (const tokens of wrong)
          await assertThrows(
            () => withBranding({ designSystem: { ...page().designSystem, tokens } }, () => {}),
            DesignTokenError,
            `The token set ${JSON.stringify(tokens)}`,
          );
      },
    },
    {
      id: 'BRD-24',
      level: 'must',
      title:
        'The saved preferences go to the storage of the head script. A storage that is full or blocked does not change the theme.',
      run: async () => {
        const { last, designSystem } = page();
        await withBranding({ designSystem }, async ({ designSystem: control }) => {
          await control.commands.setAppearance({ colorScheme: 'dark', fontScale: 1.25 });
          assertSame([last('colorScheme'), last('fontScale')], ['dark', 1.25], 'The saved values');
        });
        const blocked = {
          /**
           * @summary Refuses each value.
           * @throws {Error} Always.
           */
          setItem: () => {
            throw new Error('This storage is full.');
          },
        };
        const setup = { designSystem: { ...page().designSystem, storage: blocked } };
        await withBranding(setup, async (branding) => {
          await branding.designSystem.commands.setAppearance({ colorScheme: 'dark' });
          assertSame(theme(branding).colorScheme, 'dark', 'The theme with a blocked storage');
        });
      },
    },
    {
      id: 'BRD-25',
      level: 'must',
      title:
        'When the Design System stops, the page keeps its theme and nothing listens to the device. A command that needs it throws DesignSystemNotRunningError.',
      run: () => {
        const { root, media, designSystem } = page();
        return withBranding({ designSystem }, async ({ designSystem: control, platform }) => {
          const { setAppearance } = control.commands;
          await setAppearance({ colorScheme: 'dark' });
          await platform.settle();
          assertRule(media.listeners > 0, 'Nothing listens to the device.');
          await platform.unit(DESIGN_SYSTEM).disable();
          assertSame(media.listeners, 0, 'The listeners after the stop');
          assertSame(root.attributes.get('data-color-scheme'), 'dark', 'The theme of the page');
          await assertThrows(
            () => setAppearance({ colorScheme: 'light' }),
            DesignSystemNotRunningError,
            'setAppearance while off',
          );
        });
      },
    },
    {
      id: 'BRD-26',
      level: 'should',
      title:
        'The built-in colors for text have the contrast that WCAG 2.2 asks for: 4.5 in each color scheme, and 7 with more contrast.',
      run: () =>
        withBranding({ designSystem: page().designSystem }, async ({ designSystem }) => {
          const { value, setAppearance } = designSystem.commands;
          const pairs = [
            ['color.text', 'color.surface'],
            ['color.text', 'color.surface-raised'],
            ['color.text-muted', 'color.surface'],
            ['color.on-primary', 'color.primary'],
            ['color.on-danger', 'color.danger'],
            ['color.on-success', 'color.success'],
          ] as const;
          assertRule(
            pairs.flat().every((name) => name in DEFAULT_TOKENS.base),
            'A color of the rule is not in the built-in tokens.',
          );
          for (const colorScheme of ['light', 'dark'] as const) {
            for (const contrast of ['normal', 'more'] as const) {
              await setAppearance({ colorScheme, contrast });
              for (const [front, back] of pairs) {
                const ratio = contrastRatio(value(front), value(back));
                assertRule(
                  ratio >= (contrast === 'more' ? 7 : 4.5),
                  `${front} on ${back} has the contrast ${ratio.toFixed(2)} (${colorScheme}, ${contrast}).`,
                );
              }
            }
          }
        }),
    },
  ];
}
