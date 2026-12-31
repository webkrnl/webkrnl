/**
 * The Vue adapter in real browsers. A view, a unit and `t` render again when
 * they change. The plugin starts the platform, and Page scope follows
 * vue-router, also for the Back button.
 */
import type { ISubsystemDefinition, IView } from '@webkrnl/core';
import { createPlatform, type IPlatform } from '@webkrnl/platform';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, type App, type Component } from 'vue';
import { createRouter, createWebHashHistory, RouterView } from 'vue-router';

import { createWebKrnl, useT, useUnit, useView } from '../src';

const platforms: IPlatform[] = [];
const apps: App[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) app.unmount();
  for (const platform of platforms.splice(0)) await platform.stop();
});

function mount(component: Component, use: (app: App) => void = () => {}) {
  const container = document.createElement('div');
  const app = createApp(component);
  use(app);
  apps.push(app);
  app.mount(container);
  return container;
}

function platformWith(units: ISubsystemDefinition[] = []) {
  const platform = createPlatform({
    appName: `vue-${crypto.randomUUID()}`,
    routes: null,
    persistence: false,
    onError: () => {},
    branding: {
      translation: {
        hosts: ['virtual'],
        supportedLocales: ['en', 'fr'],
        languages: () => ['en'],
        escapeParams: false,
        catalogs: [
          { locale: 'en', namespace: 'common', messages: { hi: 'Hi, {name}!' } },
          { locale: 'fr', namespace: 'common', messages: { hi: 'Salut, {name} !' } },
        ],
      },
    },
    units,
  });
  platforms.push(platform);
  return platform;
}

/** A view of one number, and the number of its listeners. */
function counter() {
  let value = 1;
  const listeners = new Set<() => void>();
  const view: IView<number> = {
    getSnapshot: () => value,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const set = (next: number) => {
    value = next;
    listeners.forEach((listener) => listener());
  };
  return { view, set, listeners };
}

/** A unit of Page scope that records each start. */
function pageUnit(inits: string[]): ISubsystemDefinition {
  return {
    id: 'page-view',
    scope: 'page',
    kind: 'featurized',
    state: { initial: {} },
    init: () => void inits.push('init'),
    control: () => ({ commands: {}, views: {} }),
  };
}

describe('Vue adapter in the browser', () => {
  it('renders again when a view notifies, and unsubscribes on unmount', async () => {
    const { view, set, listeners } = counter();
    const container = mount({
      setup() {
        const value = useView(view);
        return () => h('b', String(value.value));
      },
    });
    expect(container.textContent).toBe('1');
    set(2);
    await nextTick();
    expect(container.textContent).toBe('2');
    apps.pop()!.unmount();
    expect(listeners.size).toBe(0);
  });

  it('starts the platform; useUnit and useT render again when they change', async () => {
    const platform = platformWith();
    const container = mount(
      {
        setup() {
          const settings = useUnit('state/settings');
          const t = useT();
          return () => h('p', settings.value ? t('hi', { name: '<Ada>' }) : 'loading');
        },
      },
      (app) => app.use(createWebKrnl(platform)),
    );
    expect(container.textContent).toBe('loading');
    await platform.ready;
    await vi.waitFor(() => expect(container.textContent).toBe('Hi, <Ada>!')); // Vue escapes it
    await platform.unit('state/settings')!.commands.set('locale', 'fr');
    await vi.waitFor(() => expect(container.textContent).toBe('Salut, <Ada> !'));
  });

  it('makes Page scope follow vue-router, also for the Back button', async () => {
    const inits: string[] = [];
    const platform = platformWith([pageUnit(inits)]);
    const router = createRouter({
      history: createWebHashHistory(),
      routes: [
        { path: '/', component: { render: () => h('i', 'home') } },
        { path: '/settings', component: { render: () => h('i', 'settings') } },
      ],
    });
    await router.push('/');
    const container = mount({ render: () => h(RouterView) }, (app) =>
      app.use(router).use(createWebKrnl(platform, { router })),
    );
    await platform.ready;
    expect(inits).toEqual(['init']);
    await router.push('/settings');
    await vi.waitFor(() => expect(inits).toEqual(['init', 'init']));
    expect(container.textContent).toBe('settings');
    history.back();
    await vi.waitFor(() => expect(inits).toEqual(['init', 'init', 'init']));
    expect(container.textContent).toBe('home');
  });
});
