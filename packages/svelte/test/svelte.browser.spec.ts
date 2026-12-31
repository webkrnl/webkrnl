/**
 * The Svelte adapter in real browsers. A view, a unit and `t` render again when
 * they change. `setPlatform` starts the platform, and Page scope follows the
 * SvelteKit navigation. The browser project of `vitest.config.ts` compiles
 * `greeting.svelte`.
 */
import type { ISubsystemDefinition, IView } from '@webkrnl/core';
import { createPlatform, type IPlatform } from '@webkrnl/platform';
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createSvelteKitRouteSource, type ISvelteKitNavigation } from '../src';

import Greeting from './greeting.svelte';

const platforms: IPlatform[] = [];
const components: Array<Record<string, unknown>> = [];
afterEach(async () => {
  for (const component of components.splice(0)) await unmount(component);
  for (const platform of platforms.splice(0)) await platform.stop();
});

function render(props: Record<string, unknown>) {
  const container = document.createElement('div');
  components.push(mount(Greeting, { target: container, props }));
  flushSync();
  const text = (selector: string) => container.querySelector(selector)?.textContent;
  return { count: () => text('b'), greeting: () => text('p') };
}

function platformWith(units: ISubsystemDefinition[] = []) {
  const platform = createPlatform({
    appName: `svelte-${crypto.randomUUID()}`,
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

describe('Svelte adapter in the browser', () => {
  it('renders again when a view notifies, and unsubscribes on unmount', async () => {
    const { view, set, listeners } = counter();
    const page = render({ platform: platformWith(), view });
    expect(page.count()).toBe('1');
    set(2);
    flushSync();
    expect(page.count()).toBe('2');
    await unmount(components.pop()!);
    expect(listeners.size).toBe(0);
  });

  it('starts the platform; unitStore and translator render again when they change', async () => {
    const platform = platformWith();
    const page = render({ platform, view: counter().view });
    expect(page.greeting()).toBe('loading');
    await platform.ready;
    await vi.waitFor(() => expect(page.greeting()).toBe('Hi, <Ada>!')); // Svelte escapes it
    await platform.unit('state/settings')!.commands.set('locale', 'fr');
    await vi.waitFor(() => expect(page.greeting()).toBe('Salut, <Ada> !'));
  });

  it('makes Page scope follow the navigation, until the component goes', async () => {
    const inits: string[] = [];
    const platform = platformWith([pageUnit(inits)]);
    let path = '/';
    const callbacks: Array<(navigation: ISvelteKitNavigation) => void> = [];
    const navigate = (to: string) => {
      path = to;
      callbacks.forEach((callback) => callback({ to: { url: new URL(to, location.origin) } }));
    };
    const routes = createSvelteKitRouteSource({
      afterNavigate: (callback) => void callbacks.push(callback),
      path: () => path,
    });
    const changePage = vi.spyOn(platform.kernel, 'changePage');
    render({ platform, view: counter().view, routes });
    await platform.ready;
    expect(inits).toEqual(['init']);
    navigate('/settings');
    await vi.waitFor(() => expect(inits).toEqual(['init', 'init']));
    await unmount(components.pop()!);
    navigate('/cart');
    expect(changePage).toHaveBeenCalledTimes(1);
  });
});
