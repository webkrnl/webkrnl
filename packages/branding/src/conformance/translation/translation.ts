/**
 * @fileoverview
 * @summary The conformance rules of Translation: `BRD-01` to `BRD-16`.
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

import { LOCALE_CHANGED, MISSING_KEY } from '../../translation/translation.const';
import {
  LocaleTagError,
  MissingTranslationError,
  TranslationNotRunningError,
} from '../../translation/translation.error';
import type { IMessageCatalog } from '../../translation/translation.types';
import { CONFORMANCE_CATALOGS } from '../conformance.const';
import type { IRunningBranding } from '../conformance.types';
import { gate, testCatalogServer, testState, withBranding } from '../conformance.utils';

const TRANSLATION = 'branding/translation';

const catalog = (
  locale: string,
  messages: Readonly<Record<string, string>>,
  namespace = 'common',
): IMessageCatalog => ({ locale, namespace, messages });

const state = ({ translation }: IRunningBranding) => translation.views.state.getSnapshot();

/** Formats one message with Translation, in a locale. */
const format = (
  locale: string,
  source: string,
  params: Readonly<Record<string, unknown>> = {},
  options: { readonly escapeParams?: boolean } = {},
) =>
  withBranding(
    { translation: { defaultLocale: locale, catalogs: [catalog(locale, { source })], ...options } },
    ({ translation }) => translation.commands.t('source', params),
  );

/**
 * @summary Returns the rules of Translation, in the order of `docs/CONFORMANCE.md`.
 * @returns {readonly IConformanceRule[]} The rules.
 * @internal
 */
export function translationRules(): readonly IConformanceRule[] {
  return [
    {
      id: 'BRD-01',
      level: 'must',
      title:
        'The locale is the first preferred one that the application supports, or its language. The chain goes from it to its parents and the default locale, and the direction follows it.',
      run: async () => {
        const supportedLocales = ['fr', 'fr-CA', 'ar', 'pt-BR', 'zh-Hans', 'zh-Hant'];
        const cases: [string[], string[], string][] = [
          [['ja', 'fr-CA', 'ar'], ['fr-CA', 'fr', 'en'], 'ltr'],
          [['fr-BE'], ['fr', 'en'], 'ltr'],
          [['pt'], ['pt-BR', 'en'], 'ltr'],
          [['zh-Hant-TW'], ['zh-Hant', 'en'], 'ltr'],
          [['ar-EG'], ['ar', 'en'], 'rtl'],
          [['not a locale', 'ja'], ['en'], 'ltr'],
        ];
        for (const [languages, chain, direction] of cases) {
          const options = { defaultLocale: 'en', supportedLocales, languages: () => languages };
          await withBranding({ translation: options }, (branding) => {
            const now = state(branding);
            assertSame(
              [now.locale, now.chain, now.direction],
              [chain[0], chain, direction],
              `The locale, the chain and the direction for ${languages.join()}`,
            );
          });
        }
      },
    },
    {
      id: 'BRD-02',
      level: 'must',
      title:
        't finds a key in the first locale of the chain that has it, in all loaded namespaces or in the one that the caller names. A key can have any name.',
      run: () => {
        const catalogs = [
          catalog('en', { all: 'en', fr: 'en', only: 'en', empty: '' }),
          catalog('fr', { all: 'fr', fr: 'fr' }),
          catalog('fr-CA', { all: 'fr-CA' }),
          catalog('en', { all: 'shop', cart: 'shop', constructor: 'a word' }, 'shop'),
        ];
        const options = {
          catalogs,
          supportedLocales: ['fr', 'fr-CA'],
          languages: () => ['fr-CA'],
          namespaces: ['common', 'shop'],
        };
        return withBranding({ translation: options }, ({ translation }) => {
          const { t, has } = translation.commands;
          assertSame(
            ['all', 'fr', 'only', 'cart', 'empty', 'constructor'].map((key) => t(key)),
            ['fr-CA', 'fr', 'en', 'shop', '', 'a word'],
            'The texts',
          );
          assertSame(t('all', {}, { namespace: 'shop' }), 'shop', 'The text of one namespace');
          assertSame(
            [has('cart'), has('cart', { namespace: 'common' }), has('toString')],
            [true, false, false],
            'has',
          );
        });
      },
    },
    {
      id: 'BRD-03',
      level: 'must',
      title:
        'A message has arguments, plural, selectordinal and select, also inside each other. The plural category comes from the locale, an exact number wins, and other is the default.',
      run: async () => {
        const plural = '{n, plural, one {#a} few {#b} many {#c} other {#d}}';
        const polish = [];
        for (const n of [1, 3, 5, 1.5]) polish.push(await format('pl', plural, { n }));
        assertSame(polish, ['1a', '3b', '5c', '1,5d'], 'The plural in Polish');
        const guests =
          '{n, plural, offset:1 =0 {nobody} =1 {you} one {you and # guest} other {you and # guests}}';
        const english = [];
        for (const n of [0, 1, 2, 4]) english.push(await format('en', guests, { n }));
        assertSame(
          english,
          ['nobody', 'you', 'you and 1 guest', 'you and 3 guests'],
          'The plural with an offset',
        );
        const place = '{n, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}';
        const places = [];
        for (const n of [1, 2, 3, 11]) places.push(await format('en', place, { n }));
        assertSame(places, ['1st', '2nd', '3rd', '11th'], 'The ordinals');
        const nested =
          '{who, select, me {{n, plural, one {my # file} other {my # files}}} constructor {a builder} other {{name}: {n}}}';
        const texts = [];
        for (const who of ['me', 'you', 'constructor', 'toString'])
          texts.push(await format('en', nested, { who, n: 2, name: 'Ada' }));
        assertSame(texts, ['my 2 files', 'Ada: 2', 'a builder', 'Ada: 2'], 'The nested messages');
        assertSame(
          await format('en', '{name} {constructor}', { name: 'Ada' }),
          'Ada {constructor}',
          'An argument that the caller does not give',
        );
      },
    },
    {
      id: 'BRD-04',
      level: 'must',
      title:
        'Numbers, dates and times in a message have the format of the locale of this message, also when the message comes from a fallback locale.',
      run: async () => {
        const date = new Date(Date.UTC(2026, 11, 30, 12));
        const params = { n: 1234.5, date };
        const text = await format(
          'de',
          '{n} | {n, number, integer} | {n, number, percent} | {n, number, ::currency/EUR} | {date, date, long} | {date, time, short}',
          params,
        );
        const number = (options?: Intl.NumberFormatOptions) =>
          new Intl.NumberFormat('de', options).format(params.n);
        const day = (options: Intl.DateTimeFormatOptions) =>
          new Intl.DateTimeFormat('de', options).format(date);
        assertSame(
          text.split(' | '),
          [
            number(),
            number({ maximumFractionDigits: 0 }),
            number({ style: 'percent' }),
            number({ style: 'currency', currency: 'EUR' }),
            day({ dateStyle: 'long' }),
            day({ timeStyle: 'short' }),
          ],
          'The formats in German',
        );
        assertSame(
          await format('en', '{big, number}', { big: 2n ** 60n + 1n }),
          '1,152,921,504,606,846,977',
          'A large number',
        );
        const options = {
          defaultLocale: 'en',
          supportedLocales: ['de'],
          languages: () => ['de'],
          catalogs: [catalog('en', { price: '{n}' })],
        };
        await withBranding({ translation: options }, ({ translation }) => {
          assertSame(
            translation.commands.t('price', { n: 1234.5 }),
            new Intl.NumberFormat('en').format(1234.5),
            'The number in the English fallback',
          );
        });
      },
    },
    {
      id: 'BRD-05',
      level: 'must',
      title:
        'An apostrophe quotes the syntax of a message. A message with an error, or with a value that has no format, is reported, and gives its key. The other messages of the catalog work.',
      run: async () => {
        assertSame(
          await format('en', "It''s '{name}' for {name}, don't", { name: 'Ada' }),
          "It's {name} for Ada, don't",
          'The quoted text',
        );
        const broken = {
          open: 'Hello {name',
          type: '{n, unknown}',
          other: '{n, plural, one {#}}',
          repeated: '{n, select, a {1} a {2} other {3}}',
          currency: '{n, number, ::currency/EURO}',
        };
        const catalogs = [catalog('en', { ...broken, good: 'Hello {name}', day: '{day, date}' })];
        await withBranding({ translation: { catalogs } }, ({ translation, platform }) => {
          const { t } = translation.commands;
          assertSame(platform.errors.length, 5, 'The number of messages that the start reported');
          assertSame(t('good', { name: 'Ada' }), 'Hello Ada', 'The good message');
          assertSame(
            Object.keys(broken).map((key) => t(key, { n: 1 })),
            Object.keys(broken),
            'The broken messages',
          );
          assertSame(t('day', { day: 'soon' }), 'day', 'A date that is not valid');
          assertSame(platform.errors.length, 6, 'The number of reported errors');
        });
      },
    },
    {
      id: 'BRD-06',
      level: 'must',
      title:
        'The text of a parameter is escaped for HTML, unless escapeParams is false. The text of the catalog is not escaped.',
      run: async () => {
        const message = '<b>{name}</b> {who, select, other {{name}}}';
        const params = { name: '<img src="x" onerror=\'y\'>&', who: '' };
        const escaped = '&lt;img src=&quot;x&quot; onerror=&#39;y&#39;&gt;&amp;';
        assertSame(
          await format('en', message, params),
          `<b>${escaped}</b> ${escaped}`,
          'The escaped text',
        );
        assertSame(
          await format('en', message, params, { escapeParams: false }),
          `<b>${params.name}</b> ${params.name}`,
          'The text without escapeParams',
        );
      },
    },
    {
      id: 'BRD-07',
      level: 'must',
      title:
        'A missing key gives the key. It is counted and broadcast one time for each locale. In strict mode t throws.',
      run: async () => {
        const options = { supportedLocales: ['fr'] };
        await withBranding({ translation: options }, async (branding) => {
          const { t, setLocale, missingKeys } = branding.translation.commands;
          assertSame([t('no.key'), t('no.key')], ['no.key', 'no.key'], 'The texts');
          await setLocale('fr');
          t('no.key');
          assertSame([state(branding).missing, missingKeys().length], [2, 2], 'The counts');
          assertSame(
            branding.sent(MISSING_KEY),
            [
              { key: 'no.key', locale: 'en' },
              { key: 'no.key', locale: 'fr' },
            ],
            'The broadcasts',
          );
        });
        await withBranding({ translation: { strict: true } }, ({ translation }) =>
          assertThrows(
            () => translation.commands.t('no.key'),
            MissingTranslationError,
            'A missing key in strict mode',
          ),
        );
      },
    },
    {
      id: 'BRD-08',
      level: 'must',
      title:
        'setLocale loads the catalogs of the new chain, changes the state, and broadcasts the change one time. A wrong tag is refused, and changes nothing.',
      run: () => {
        const loaded: string[] = [];
        const load = async (locale: string, namespace: string) => {
          loaded.push(locale);
          return catalog(locale, { hello: `hello in ${locale}` }, namespace);
        };
        const translation = { supportedLocales: ['ar'], load };
        return withBranding({ translation }, async (branding) => {
          const { t, setLocale } = branding.translation.commands;
          assertSame([t('hello'), loaded], ['hello in en', ['en']], 'The text and the catalogs');
          await setLocale('ar');
          await setLocale('ar');
          assertSame(t('hello'), 'hello in ar', 'The text after setLocale');
          await assertThrows(() => setLocale('not a locale'), LocaleTagError, 'A wrong tag');
          const { locale, direction } = state(branding);
          assertSame([locale, direction], ['ar', 'rtl'], 'The state');
          assertSame(loaded, ['en', 'ar'], 'The loaded catalogs');
          assertSame(
            branding.sent(LOCALE_CHANGED),
            [{ oldLocale: 'en', newLocale: 'ar', direction: 'rtl' }],
            'The broadcasts',
          );
        });
      },
    },
    {
      id: 'BRD-09',
      level: 'must',
      title:
        'With Settings, the setting locale decides, also when it changes later, and setLocale writes it. The value null gives the choice back to the device.',
      run: () => {
        const settings = testState({ locale: 'fr' });
        const translation = {
          supportedLocales: ['fr', 'de'],
          languages: () => ['de'],
          catalogs: ['en', 'fr', 'de'].map((locale) => catalog(locale, { name: locale })),
        };
        return withBranding({ translation, units: [settings.unit] }, async (branding) => {
          const { t, setLocale } = branding.translation.commands;
          assertSame(t('name'), 'fr', 'The text for the setting');
          settings.set({ locale: 'en' });
          await waitUntil(() => t('name') === 'en', 'The text for the changed setting');
          await setLocale('fr');
          assertSame([t('name'), settings.get('locale')], ['fr', 'fr'], 'After setLocale');
          await setLocale(null);
          assertSame([t('name'), settings.get('locale')], ['de', null], 'After setLocale(null)');
        });
      },
    },
    {
      id: 'BRD-10',
      level: 'must',
      title:
        'A catalog comes from the options, then from load, then from the URL. A source without the catalog gives the turn to the next one.',
      run: () => {
        const server = testCatalogServer({
          'en/common': { from: 'url' },
          'en/shop': { shop: 'url' },
          'en/a%2Fb': { odd: 'url' },
        });
        const entries = new Map<string, unknown>([
          ['en/help', { messages: { help: 'an old one' } }],
        ]);
        const asked: string[] = [];
        const translation = {
          namespaces: ['common', 'help', 'shop', 'a/b'],
          catalogs: [catalog('en', { from: 'options' })],
          load: async (_locale: string, namespace: string) => {
            asked.push(namespace);
            return namespace === 'help' ? catalog('en', { help: 'load' }, 'help') : null;
          },
          url: CONFORMANCE_CATALOGS,
        };
        const units = [server.unit, testState(undefined, entries).unit];
        return withBranding({ translation, units }, (branding) => {
          const { t } = branding.translation.commands;
          assertSame(
            ['from', 'help', 'shop', 'odd'].map((key) => t(key)),
            ['options', 'load', 'url', 'url'],
            'The sources',
          );
          assertSame(asked.sort(), ['a/b', 'help', 'shop'], 'The calls of load');
          assertSame(
            server.requests.map(([id]) => id).sort(),
            ['en/a%2Fb', 'en/shop'],
            'The requests',
          );
        });
      },
    },
    {
      id: 'BRD-11',
      level: 'must',
      title:
        'With Storage, a catalog of the server serves at once after a reload, also offline. Translation asks the server with the ETag, and a new version replaces the old one. A damaged one is loaded again.',
      run: async () => {
        const server = testCatalogServer({});
        const publish = (text: string, etag: string) =>
          server.catalogs.set('en/common', { messages: { text }, etag });
        const entries = new Map<string, unknown>();
        /** Opens a page, and gives the first text and the text after the server answered. */
        const visit = async (expected: string) => {
          const answer = gate();
          const units = [server.unit, testState(undefined, entries).unit];
          if (entries.size > 0) server.faults.hold = answer.opened;
          const translation = { url: CONFORMANCE_CATALOGS, startWaitMs: 1_000 };
          return withBranding({ translation, units }, async ({ translation: { commands } }) => {
            const first = commands.t('text');
            answer.open();
            await waitUntil(() => commands.t('text') === expected, `The text ${expected}`);
            return first;
          });
        };
        publish('one', 'v1');
        assertSame(await visit('one'), 'one', 'The text of the first page');
        assertSame(await visit('one'), 'one', 'The text of the second page, at once');
        publish('two', 'v2');
        assertSame(await visit('two'), 'one', 'The text of the third page, at once');
        await waitUntil(
          () => JSON.stringify([...entries.values()]).includes('two'),
          'The new version in Storage',
        );
        assertSame(await visit('two'), 'two', 'The text of the fourth page, at once');
        assertSame(
          server.requests.map(([, etag]) => etag),
          [null, 'v1', 'v1', 'v2'],
          'The ETags of the requests',
        );
        server.faults.status = 503;
        assertSame(await visit('two'), 'two', 'The text while the server fails');
        server.faults.status = null;
        for (const key of entries.keys()) entries.set(key, { messages: 'damaged' });
        server.faults.hold = Promise.resolve();
        const units = [server.unit, testState(undefined, entries).unit];
        await withBranding(
          { translation: { url: CONFORMANCE_CATALOGS }, units },
          ({ translation }) =>
            assertSame(translation.commands.t('text'), 'two', 'The text with a damaged entry'),
        );
      },
    },
    {
      id: 'BRD-12',
      level: 'must',
      title:
        'A catalog that fails is reported, does not stop the others, and is loaded again at the next need. A server that does not answer does not hold up the start.',
      run: async () => {
        let fail = true;
        /**
         * @summary Loads a catalog.
         * @throws {Error} For the namespace `shop`, until the rule repairs it.
         */
        const load = async (locale: string, namespace: string) => {
          if (namespace === 'shop' && fail) throw new Error('This catalog fails.');
          return catalog(locale, { [namespace]: 'loaded' }, namespace);
        };
        const translation = { namespaces: ['common', 'shop'], load };
        await withBranding({ translation }, async (branding) => {
          const { t, loadNamespace } = branding.translation.commands;
          assertSame([t('common'), t('shop')], ['loaded', 'shop'], 'The texts');
          assertSame(
            [branding.platform.errors.length, state(branding).lastError],
            [1, 'This catalog fails.'],
            'The reported error',
          );
          fail = false;
          await loadNamespace('shop');
          assertSame(t('shop'), 'loaded', 'The text after the repair');
        });
        const server = testCatalogServer({ 'en/common': { late: 'here' } });
        const answer = gate();
        server.faults.hold = answer.opened;
        const slow = { url: CONFORMANCE_CATALOGS, startWaitMs: 5 };
        await withBranding({ translation: slow, units: [server.unit] }, async (branding) => {
          const { t, ready } = branding.translation.commands;
          assertSame([t('late'), state(branding).loading], ['late', 1], 'While the server is slow');
          answer.open();
          await ready();
          assertSame([t('late'), state(branding).loading], ['here', 0], 'After the answer');
        });
      },
    },
    {
      id: 'BRD-13',
      level: 'must',
      title:
        'loadNamespace adds a namespace, and unloadNamespace removes this one only, also while it loads or compiles. Above maxCatalogs, the catalogs that nobody needs leave the memory.',
      run: async () => {
        const slow = gate();
        const loaded: string[] = [];
        let beforeCompile = () => {};
        const load = async (locale: string, namespace: string) => {
          loaded.push(`${locale}/${namespace}`);
          if (namespace === 'slow') await slow.opened;
          return {
            locale,
            namespace,
            // Translation reads this when it gives the messages to the compiler.
            get messages() {
              if (namespace === 'late') beforeCompile();
              return { [namespace]: locale, [`in ${locale}`]: locale };
            },
          };
        };
        const supportedLocales = ['fr', 'de', 'it'];
        const translation = { load, supportedLocales, maxCatalogs: 3, languages: () => ['fr'] };
        await withBranding({ translation }, async (branding) => {
          const { t, has, setLocale, loadNamespace, unloadNamespace } =
            branding.translation.commands;
          await loadNamespace('shop/common');
          assertSame(t('shop/common'), 'fr', 'The text of the new namespace');
          unloadNamespace('common');
          assertSame([has('common'), has('shop/common')], [false, true], 'has after the unload');
          const work = loadNamespace('slow');
          unloadNamespace('slow');
          slow.open();
          await work;
          assertSame(
            has('slow', { namespace: 'slow' }),
            false,
            'has after an unload during a load',
          );
          beforeCompile = () => unloadNamespace('late');
          await loadNamespace('late');
          assertSame(has('late', { namespace: 'late' }), false, 'has after an unload in a compile');
          assertSame(state(branding).namespaces, ['shop/common'], 'The namespaces');
          loaded.length = 0;
          for (const locale of ['de', 'it', 'de', 'fr']) {
            branding.platform.clock.advance(1);
            await setLocale(locale);
          }
          assertSame(t('shop/common'), 'fr', 'The text after four changes of the locale');
          assertSame(
            loaded,
            ['de/shop/common', 'it/shop/common', 'fr/shop/common'],
            'The catalogs that Translation loaded',
          );
          assertSame(has('in en'), true, 'has for the catalog of the default locale');
        });
      },
    },
    {
      id: 'BRD-14',
      level: 'must',
      title:
        'A catalog that the application adds replaces the one in use at once. A late answer of the server does not replace it.',
      run: () => {
        const server = testCatalogServer({ 'en/common': { text: 'server' } });
        const answer = gate();
        server.faults.hold = answer.opened;
        const translation = { url: CONFORMANCE_CATALOGS, startWaitMs: 1 };
        return withBranding({ translation, units: [server.unit] }, async (branding) => {
          const { t, addCatalog, setLocale, ready } = branding.translation.commands;
          await addCatalog(catalog('en', { text: 'added' }));
          assertSame(t('text'), 'added', 'The text of the added catalog');
          answer.open();
          await ready();
          assertSame(t('text'), 'added', 'The text after the answer of the server');
          await addCatalog(catalog('en', { text: 'added again' }));
          await setLocale('en');
          assertSame(t('text'), 'added again', 'The text of the second added catalog');
          await assertThrows(
            () => addCatalog(catalog('not a locale', {})),
            LocaleTagError,
            'A wrong locale',
          );
        });
      },
    },
    {
      id: 'BRD-15',
      level: 'must',
      title:
        'The format commands follow the active locale. While Translation is off, a command that needs it throws TranslationNotRunningError.',
      run: () => {
        const translation = { supportedLocales: ['de', 'sv'], languages: () => ['de'] };
        return withBranding({ translation }, async ({ translation: control, platform }) => {
          const { commands } = control;
          const date = new Date(Date.UTC(2026, 11, 30, 12));
          const all = () => [
            commands.formatNumber(1234.5),
            commands.formatCurrency(5, 'EUR'),
            commands.formatDate(date),
            commands.formatRelativeTime(-1, 'day'),
            commands.formatList(['a', 'b', 'c']),
            ['z', 'ä', 'a'].sort(commands.compare),
          ];
          const expected = (locale: string) => [
            new Intl.NumberFormat(locale).format(1234.5),
            new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(5),
            new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(date),
            new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-1, 'day'),
            new Intl.ListFormat(locale).format(['a', 'b', 'c']),
            ['z', 'ä', 'a'].sort(new Intl.Collator(locale).compare),
          ];
          assertSame(all(), expected('de'), 'The formats in German');
          await commands.setLocale('sv');
          assertSame(all(), expected('sv'), 'The formats in Swedish');
          assertRule(
            JSON.stringify(expected('de')) !== JSON.stringify(expected('sv')),
            'This runtime has no data for the two locales.',
          );
          await platform.unit(TRANSLATION).disable();
          await assertThrows(() => commands.t('key'), TranslationNotRunningError, 't while off');
        });
      },
    },
    {
      id: 'BRD-16',
      level: 'must',
      title:
        'When the platform is online again, Translation loads the catalogs that failed, and asks the server about the stored ones that it could not check.',
      run: () => {
        const server = testCatalogServer({});
        const publish = (id: string, text: string, etag: string) =>
          server.catalogs.set(id, { messages: { [id]: text }, etag });
        const entries = new Map<string, unknown>([
          ['en/common', { messages: { 'en/common': 'stored' }, etag: 'v1' }],
        ]);
        publish('en/common', 'new', 'v2');
        publish('en/shop', 'shop', 'v1');
        const neighbors = testState(undefined, entries);
        neighbors.setOnline(false);
        server.faults.status = 503;
        const translation = { url: CONFORMANCE_CATALOGS, namespaces: ['common', 'shop'] };
        const units = [server.unit, neighbors.unit];
        return withBranding({ translation, units }, async ({ translation: control, platform }) => {
          const texts = () => ['en/common', 'en/shop'].map((key) => control.commands.t(key));
          await platform.settle();
          assertSame(texts(), ['stored', 'en/shop'], 'The texts while the server is away');
          server.faults.status = null;
          neighbors.setOnline(true);
          await waitUntil(
            () => texts().join() === 'new,shop',
            'The texts after the platform is online',
          );
          const requests = server.requests.length;
          neighbors.setOnline(false);
          await platform.settle();
          neighbors.setOnline(true);
          await platform.settle();
          await control.commands.ready();
          await platform.settle();
          assertSame(server.requests.length, requests, 'The requests when nothing is missing');
        });
      },
    },
  ];
}
