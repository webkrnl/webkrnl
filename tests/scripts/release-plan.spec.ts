/**
 * @fileoverview
 * @summary Tests of the release plan: what a push and the button do, and when a release cannot start.
 * @author MathAid
 */

import { describe, expect, it } from 'vitest';

import { isReadyFor, newestPart } from '../../scripts/release-notes.ts';
import { planRelease, type IReleaseSituation } from '../../scripts/release-plan.ts';

/** `staging` has 0.2.0, and `main` has the release before it. */
const SITUATION: IReleaseSituation = {
  choice: 'all',
  isDry: false,
  enabled: ['github', 'npm'],
  main: { sha: 'main-sha', version: '0.1.0', isReady: true },
  staging: { sha: 'staging-sha', version: '0.2.0', isReady: true },
  tags: new Map([['v0.1.0', 'tag-sha']]),
  hasMain: true,
};

describe('The button', () => {
  it('checks staging, merges it, and publishes to the registries that are on', () => {
    expect(planRelease(SITUATION)).toEqual({
      sha: 'staging-sha',
      version: '0.2.0',
      registries: ['github', 'npm'],
      needsCheck: true,
      needsMerge: true,
      isRelease: true,
      hasDocs: true,
    });
  });

  it('merges nothing in a dry run, and tries every registry', () => {
    const plan = planRelease({ ...SITUATION, isDry: true, enabled: [] });
    expect(plan.registries).toEqual(['github', 'npm', 'jsr']);
    expect([plan.needsMerge, plan.isRelease, plan.hasDocs]).toEqual([false, false, false]);
  });

  it('sends the released commit to one more registry, and not a newer one', () => {
    const plan = planRelease({ ...SITUATION, choice: 'jsr' });
    expect(plan).toMatchObject({ sha: 'tag-sha', version: '0.1.0', registries: ['jsr'] });
    expect([plan.needsMerge, plan.isRelease]).toEqual([false, false]);
    expect(() => planRelease({ ...SITUATION, choice: 'jsr', tags: new Map() })).toThrow(
      /no tag v0\.1\.0/,
    );
  });

  it.each<[string, Partial<IReleaseSituation>, RegExp]>([
    ['main has changes of its own', { hasMain: false }, /Merge main into staging/],
    [
      'the changelog has no part for the version',
      { staging: { ...SITUATION.staging, isReady: false } },
      /no new version: 0\.2\.0/,
    ],
    ['the version is released', { tags: new Map([['v0.2.0', 'x']]) }, /no new version/],
    ['no registry is on', { enabled: [] }, /No registry is on/],
  ])('does not start when %s', (_, change, message) => {
    expect(() => planRelease({ ...SITUATION, ...change })).toThrow(message);
  });
});

describe('A push to main', () => {
  const push: IReleaseSituation = { ...SITUATION, choice: 'push' };

  it('publishes nothing when the version is released, and still checks the commit', () => {
    expect(planRelease(push)).toMatchObject({
      sha: 'main-sha',
      registries: [],
      needsCheck: true,
      isRelease: false,
      hasDocs: true,
    });
  });

  it('publishes a new version, only to the registries that are on', () => {
    const main = { ...SITUATION.staging, sha: 'merge-sha' };
    expect(planRelease({ ...push, main })).toMatchObject({
      sha: 'merge-sha',
      registries: ['github', 'npm'],
      needsMerge: false,
      isRelease: true,
    });
    expect(planRelease({ ...push, main, enabled: [] }).isRelease).toBe(false);
  });
});

describe('The changelog', () => {
  const text =
    '# Changelog\n\n## 0.2.0 (2027-01-15)\n\n[a](docs/A.md) [b](https://b.test) [c](#c)\n\n### More\n\n## 0.1.0\n\nOld.\n';

  it('gives its newest part, with full addresses', () => {
    expect(newestPart(text, 'v0.2.0')).toEqual({
      name: '0.2.0',
      text: '[a](https://github.com/webkrnl/webkrnl/blob/v0.2.0/docs/A.md) [b](https://b.test) [c](#c)\n\n### More',
    });
    expect(newestPart('')).toEqual({ name: '', text: '' });
  });

  it('says if the version of the packages is ready', () => {
    expect(isReadyFor('0.2.0', text)).toBe(true);
    expect(isReadyFor('0.1.0', text)).toBe(false);
    expect(isReadyFor('0.1.0', `## Unreleased (after 0.1.0)\n\n${text}`)).toBe(false);
  });
});
