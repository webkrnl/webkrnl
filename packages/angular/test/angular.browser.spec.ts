/**
 * The Angular adapter in real browsers. A view, a unit and `t` render again
 * when they change. The providers start the platform, and Page scope follows a
 * router. The compiler of Angular runs in the page (JIT), so the test needs no
 * build step.
 */
import '@angular/compiler';
import {
  Component,
  InjectionToken,
  type ApplicationRef,
  type EnvironmentProviders,
  type Provider,
  type Type,
} from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import type { ISubsystemDefinition, IView } from '@webkrnl/core';
import { createPlatform, type IPlatform } from '@webkrnl/platform';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { injectT, injectUnit, provideWebKrnl, viewSignal, type IAngularRouterLike } from '../src';

const platforms: IPlatform[] = [];
const apps: ApplicationRef[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) app.destroy();
  for (const platform of platforms.splice(0)) await platform.stop();
});

/** Starts an application with one component. The page has its host element until the application goes. */
async function mount(
  template: string,
  component: Type<unknown>,
  providers: Array<Provider | EnvironmentProviders> = [],
) {
  const container = document.createElement('app-root');
  document.body.append(container);
  Component({ selector: 'app-root', template })(component);
  const app = await bootstrapApplication(component, { providers });
  apps.push(app);
  return container;
}

function platformWith(units: ISubsystemDefinition[] = []) {
  const platform = createPlatform({
    appName: `angular-${crypto.randomUUID()}`,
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

describe('Angular adapter in the browser', () => {
  it('renders again when a view notifies, and unsubscribes on destroy', async () => {
    const { view, set, listeners } = counter();
    const container = await mount(
      '<b>{{ value() }}</b>',
      class {
        readonly value = viewSignal(view);
      },
    );
    expect(container.textContent).toBe('1');
    set(2);
    await vi.waitFor(() => expect(container.textContent).toBe('2'));
    apps.pop()!.destroy();
    expect(listeners.size).toBe(0);
  });

  it('starts the platform; injectUnit and injectT render again when they change', async () => {
    const platform = platformWith();
    const container = await mount(
      '<p>{{ settings() ? t("hi", { name }) : "loading" }}</p>',
      class {
        readonly settings = injectUnit('state/settings');
        readonly t = injectT();
        readonly name = '<Ada>'; // a template cannot have `<` in an expression
      },
      [provideWebKrnl(platform)],
    );
    await platform.ready;
    await vi.waitFor(() => expect(container.textContent).toBe('Hi, <Ada>!')); // Angular escapes it
    await platform.unit('state/settings')!.commands.set('locale', 'fr');
    await vi.waitFor(() => expect(container.textContent).toBe('Salut, <Ada> !'));
  });

  it('makes Page scope follow a router, until the application goes', async () => {
    const inits: string[] = [];
    const platform = platformWith([pageUnit(inits)]);
    const listeners = new Set<(event: unknown) => void>();
    const router = {
      url: '/',
      events: {
        subscribe(next: (event: unknown) => void) {
          listeners.add(next);
          return { unsubscribe: () => void listeners.delete(next) };
        },
      },
    };
    const ROUTER = new InjectionToken<IAngularRouterLike>('router');
    await mount('', class {}, [
      { provide: ROUTER, useValue: router },
      provideWebKrnl(platform, { router: ROUTER }),
    ]);
    await platform.ready;
    expect(inits).toEqual(['init']);
    router.url = '/settings';
    listeners.forEach((listener) => listener({ type: 'navigation-end' }));
    await vi.waitFor(() => expect(inits).toEqual(['init', 'init']));
    apps.pop()!.destroy();
    expect(listeners.size).toBe(0);
  });
});
