/**
 * @fileoverview
 * @summary Tests of the messages to Telegram and Zulip: what they say, their limits, and a service that fails.
 * @author MathAid
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import {
  duration,
  escapeZulip,
  headline,
  logTail,
  telegramMessage,
  zulipMessage,
  zulipTopic,
  type IRunJob,
  type IRunReport,
} from '../../scripts/notify-messages.ts';
import { readRun, send, type TFetch } from '../../scripts/notify.ts';
import { ROOT } from '../../scripts/workspace-packages.ts';

/** The settings of both services. */
const ENV = {
  TELEGRAM_BOT_TOKEN: '1:telegram-token',
  TELEGRAM_CHAT_ID: '99',
  ZULIP_SITE: 'https://zulip.test',
  ZULIP_BOT_EMAIL: 'bot@zulip.test',
  ZULIP_API_KEY: 'zulip-key',
};

/**
 * @summary Makes a job.
 * @param {string} name The name.
 * @param {string} [result] The result.
 * @param {Partial<IRunJob>} [more] More fields.
 * @returns {IRunJob} The job.
 */
function job(name: string, result = 'success', more: Partial<IRunJob> = {}): IRunJob {
  return { name, result, seconds: 63, url: 'https://github.com/o/r/actions/runs/1/job/2', ...more };
}

/** A build of `main` that passed. */
const BUILD: IRunReport = {
  repository: 'o/r',
  workflow: 'CI',
  result: 'success',
  ref: 'main',
  number: 7,
  url: 'https://github.com/o/r/actions/runs/1',
  seconds: 843,
  jobs: [job('Lint'), job('Test')],
  commits: [{ sha: 'a'.repeat(40), title: 'Add a thing', author: 'Ada' }],
};

/** A release that went to GitHub Packages and to JSR. */
const RELEASE: IRunReport = {
  ...BUILD,
  workflow: 'Release',
  jobs: [
    job('Check'),
    job('GitHub Packages'),
    job('npm', 'skipped'),
    job('JSR'),
    job('GitHub Release'),
    job('Docs / Deploy'),
  ],
  release: {
    version: '0.1.0',
    packages: ['@s/core', '@s/cli'],
    url: 'https://github.com/o/r/releases/tag/v0.1.0',
    docs: 'https://docs.test',
  },
};

/** The same release, and npm refused it. */
const BROKEN_RELEASE: IRunReport = {
  ...RELEASE,
  result: 'failure',
  jobs: [
    job('Check'),
    job('GitHub Packages'),
    job('npm', 'failure', { failedStep: 'Publish', log: 'one\n##[error]E403\nclean up' }),
  ],
  release: { version: '0.1.0', packages: ['@s/core', '@s/cli'] },
};

describe('The headline', () => {
  it.each([
    [BUILD, '✅ CI passed on main'],
    [{ ...BUILD, before: 'failure' }, '✅ CI passes again on main'],
    [{ ...BUILD, result: 'failure' }, '❌ CI failed on main'],
    [{ ...BUILD, result: 'cancelled' }, '⚪ CI canceled on main'],
    [RELEASE, '🚀 WebKrnl 0.1.0 is released'],
    [BROKEN_RELEASE, '❌ The release of 0.1.0 failed'],
  ])('says what happened (%#)', (report, text) => {
    expect(headline(report)).toBe(text);
  });
});

describe('Telegram gets the summary', () => {
  it('of a build', () => {
    expect(telegramMessage(BUILD)).toBe(
      [
        '<b>✅ CI passed on main</b>',
        `<a href="https://github.com/o/r/commit/${'a'.repeat(40)}">aaaaaaa</a> Add a thing`,
        '2 jobs, 14 min 3 s · <a href="https://github.com/o/r/actions/runs/1">Run 7</a>',
      ].join('\n'),
    );
  });

  it('of a release', () => {
    const text = telegramMessage(RELEASE);
    expect(text).toContain(
      '2 packages. GitHub Packages: published. npm: not published. JSR: published.',
    );
    expect(text).toContain('Docs: https://docs.test');
    expect(text).toContain('>Release notes</a>');
    expect(telegramMessage(BROKEN_RELEASE)).toContain('npm: failed, a part can be there.');
    expect(telegramMessage(BROKEN_RELEASE)).toContain('1 of 3 jobs failed:\n• npm: Publish');
  });

  it('with no HTML from a commit, and never more than 4096 characters', () => {
    const commit = { sha: 'b'.repeat(40), title: '<b>&"@all', author: 'x' };
    expect(telegramMessage({ ...BUILD, commits: [commit] })).toContain('&lt;b&gt;&amp;"@all');
    const jobs = Array.from({ length: 60 }, (_, index) =>
      job(`${index}<`.repeat(100), 'failure', { failedStep: '&'.repeat(300) }),
    );
    const text = telegramMessage({ ...BUILD, result: 'failure', jobs });
    expect(text.length).toBeLessThanOrEqual(4096);
    expect(text.match(/<b>|<a /g)?.length ?? 0).toBe(text.match(/<\/b>|<\/a>/g)?.length ?? 0);
  });
});

describe('Zulip gets the details', () => {
  it('of a release: each package with its links, the notes, the docs, the jobs and the commits', () => {
    const text = zulipMessage(RELEASE);
    expect(zulipTopic(RELEASE)).toBe('releases');
    expect(text).toContain(
      '**Release notes:** [on GitHub](https://github.com/o/r/releases/tag/v0.1.0)',
    );
    expect(text).toContain('**Docs:** https://docs.test');
    expect(text).toContain(
      '| @s/core | [0.1.0](https://github.com/o/r/pkgs/npm/core) | not published | [0.1.0](https://jsr.io/@s/core@0.1.0) |',
    );
    expect(text).toContain('| ⚪ did not run |  |  |');
    expect(text).toContain('Add a thing (Ada)');
  });

  it('of a failure: the step and the log', () => {
    const text = zulipMessage(BROKEN_RELEASE);
    expect(text).toContain('failed, a part can be there');
    expect(text).toContain('| ❌ failed | 1 min 3 s | Publish |');
    expect(text).toContain('````spoiler Log of npm\n```text\none\nerror: E403\n```\n````');
    expect(text).not.toContain('clean up');
  });

  it('of a build, in the topic of its branch', () => {
    expect(zulipTopic(BUILD)).toBe('main: CI');
    expect(zulipTopic({ ...BUILD, ref: 'x'.repeat(90) })).toHaveLength(60);
  });

  it('with no mention from a commit, and never more than 10000 characters', () => {
    expect(escapeZulip('@**all** #**general** @_**Ada** a|b\nc')).toBe(
      '@\u200B**all** #\u200B**general** @\u200B_**Ada** a¦b c',
    );
    const log = `${'````` a line of the log '.repeat(20)}\n`.repeat(200);
    const jobs = Array.from({ length: 12 }, (_, index) => job(`J${index}`, 'failure', { log }));
    const text = zulipMessage({ ...BUILD, result: 'failure', jobs });
    expect(text.length).toBeLessThanOrEqual(10_000);
    // Each block that starts has an end, so a log cannot continue as Markdown.
    const fences = text.split('\n').filter((line) => /^`{6,}/.test(line));
    expect(fences.length % 4).toBe(0);
    expect(fences.length).toBeGreaterThan(0);
  });
});

describe('The parts of the messages', () => {
  it('write a time', () => {
    expect([0, 59.6, 61, 3600, 7384].map(duration)).toEqual([
      '0 s',
      '1 min 0 s',
      '1 min 1 s',
      '1 h',
      '2 h 3 min',
    ]);
  });

  it('take the lines before the first error of a log, with no time and no colors', () => {
    const log = [
      '\uFEFF2026-12-28T10:00:00.1234567Z ##[group]Run pnpm lint',
      '2026-12-28T10:00:01.1234567Z \u001B[31mbad\u001B[0m',
      '',
      '2026-12-28T10:00:02.1234567Z ##[error]Process completed with exit code 1.',
      '2026-12-28T10:00:03.1234567Z Post job cleanup.',
    ].join('\r\n');
    expect(logTail(log)).toEqual([
      'group: Run pnpm lint',
      'bad',
      'error: Process completed with exit code 1.',
    ]);
  });
});

describe('The script', () => {
  it('sends both messages, each to its own service', async () => {
    const ask = vi.fn<TFetch>(() => Promise.resolve(Response.json({ ok: true })));
    expect(await send(RELEASE, ENV, ask)).toEqual([
      { service: 'Telegram', state: 'sent' },
      { service: 'Zulip', state: 'sent' },
    ]);
    const [telegram, zulip] = ask.mock.calls;
    expect(telegram?.[0]).toBe('https://api.telegram.org/bot1:telegram-token/sendMessage');
    expect(JSON.parse(String(telegram?.[1]?.body))).toMatchObject({
      chat_id: '99',
      parse_mode: 'HTML',
    });
    expect(zulip?.[0]).toBe('https://zulip.test/api/v1/messages');
    expect(Object.fromEntries(zulip?.[1]?.body as URLSearchParams)).toMatchObject({
      type: 'channel',
      to: 'webkrnl',
      topic: 'releases',
    });
  });

  it('sends no message to a service that has no settings', async () => {
    const ask = vi.fn<TFetch>();
    const { TELEGRAM_CHAT_ID: _, ...rest } = ENV;
    const results = await send(BUILD, { ...rest, ZULIP_API_KEY: ' ' }, ask);
    expect(results.map(({ state }) => state)).toEqual(['skipped', 'skipped']);
    expect(results[0]?.detail).toBe('no TELEGRAM_CHAT_ID');
    expect(ask).not.toHaveBeenCalled();
  });

  it('sends to one service when the other one fails, and never shows a token', async () => {
    const ask = vi.fn<TFetch>((url) =>
      Promise.resolve(
        String(url).includes('telegram')
          ? new Response('{"description":"Unauthorized"}', { status: 401 })
          : Response.json({}),
      ),
    );
    const results = await send(BUILD, ENV, ask);
    expect(results.map(({ state }) => state)).toEqual(['failed', 'sent']);
    expect(JSON.stringify(results)).not.toContain('telegram-token');
    const wrong = await send(BUILD, { ...ENV, ZULIP_SITE: 'http://zulip.test' }, ask);
    expect(wrong[1]).toMatchObject({ state: 'failed' });
    expect(JSON.stringify(wrong)).not.toContain('zulip-key');
  });

  /**
   * @summary Makes a GitHub that knows some answers.
   * @param {Readonly<Record<string, unknown>>} answers The answers, by the end of their address.
   * @returns {TFetch} The function that asks.
   */
  const gitHubWith =
    (answers: Readonly<Record<string, unknown>>): TFetch =>
    (url) => {
      const found = answers[String(url).replace('https://api.github.com/repos/o/r/', '')];
      return Promise.resolve(
        found === undefined ? new Response('no', { status: 404 }) : Response.json(found),
      );
    };
  const toJob = (name: string, conclusion = 'success') => ({
    id: 1,
    name,
    conclusion,
    started_at: '2026-12-28T10:00:00Z',
    completed_at: '2026-12-28T10:01:00Z',
    html_url: 'https://github.com/o/r/actions/runs/5/job/1',
  });
  const toCommit = (sha: string, message: string) => ({
    sha: sha.repeat(40),
    commit: { message, author: { name: 'Ada' } },
  });
  const releaseRun = {
    id: 5,
    name: 'Release',
    display_title: 'Release',
    event: 'workflow_dispatch',
    conclusion: 'success',
    head_branch: 'main',
    head_sha: 'c'.repeat(40),
    html_url: 'https://github.com/o/r/actions/runs/5',
    run_number: 2,
    workflow_id: 3,
    run_started_at: '2026-12-28T10:00:00Z',
    updated_at: '2026-12-28T10:05:00Z',
  };
  const releaseJobs = {
    jobs: [
      toJob('Plan'),
      toJob('GitHub Packages'),
      toJob('npm'),
      toJob('JSR', 'skipped'),
      toJob('Docs / Deploy'),
    ],
  };

  it('reads a release from GitHub: the tag, the packages, the notes, the docs and the commits', async () => {
    const release = (tag: string, time: string) => ({
      tag_name: tag,
      html_url: `https://github.com/o/r/releases/tag/${tag}`,
      published_at: time,
    });
    const report = await readRun(
      '5',
      { GITHUB_REPOSITORY: 'o/r' },
      gitHubWith({
        'actions/runs/5': releaseRun,
        'actions/runs/5/jobs?per_page=100': releaseJobs,
        'releases?per_page=100': [
          release('canary-20261228-100400', '2026-12-28T10:04:00Z'),
          release('v0.2.0', '2026-12-28T10:03:00Z'),
          release('v0.1.0', '2026-12-01T10:00:00Z'),
        ],
        'compare/v0.1.0...v0.2.0': {
          commits: [toCommit('b', 'Older'), toCommit('c', 'Newer\n\nMore text')],
        },
      }),
    );
    expect(report.release).toMatchObject({
      version: '0.2.0',
      url: 'https://github.com/o/r/releases/tag/v0.2.0',
      docs: 'https://webkrnl.mathaid.dev',
    });
    expect(report.release?.packages).toContain('@webkrnl/core');
    expect(report.commits.map(({ title }) => title)).toEqual(['Newer', 'Older']);
    expect(headline(report)).toBe('🚀 WebKrnl 0.2.0 is released');
  });

  it('takes the version of a release that failed from the packages', async () => {
    const manifest = Buffer.from('{"version":"0.2.0"}').toString('base64');
    const report = await readRun(
      '5',
      { GITHUB_REPOSITORY: 'o/r' },
      gitHubWith({
        'actions/runs/5': { ...releaseRun, conclusion: 'failure' },
        'actions/runs/5/jobs?per_page=100': { jobs: [toJob('npm', 'failure')] },
        'releases?per_page=100': [],
        'contents/packages/core/package.json?ref=main': { content: manifest },
        'commits/main': toCommit('d', 'Merge staging'),
      }),
    );
    expect(headline(report)).toBe('❌ The release of 0.2.0 failed');
    expect(report.release).not.toHaveProperty('url');
    expect(report.commits.map(({ title }) => title)).toEqual(['Merge staging']);
  });

  it('calls a dry run and a push with no new version what they are', async () => {
    const read = (run: object, jobs: object): Promise<IRunReport> =>
      readRun(
        '5',
        { GITHUB_REPOSITORY: 'o/r' },
        gitHubWith({
          'actions/runs/5': { ...releaseRun, ...run },
          'actions/runs/5/jobs?per_page=100': jobs,
        }),
      );
    const dry = await read({ display_title: 'Release (dry run)' }, releaseJobs);
    expect(headline(dry)).toBe('✅ Release (dry run) passed on main');
    const push = await read({ event: 'push' }, { jobs: [toJob('Plan'), toJob('npm', 'skipped')] });
    expect(headline(push)).toBe('✅ Release (nothing to publish) passed on main');
  });

  it('finds the run before, and passes over a skipped one', async () => {
    const run = {
      id: 9,
      name: 'Docs',
      event: 'push',
      conclusion: 'success',
      head_branch: 'docs/main',
      head_sha: 'c'.repeat(40),
      html_url: 'https://github.com/o/r/actions/runs/9',
      run_number: 7,
      workflow_id: 4,
      run_started_at: '2026-12-28T10:00:00Z',
      updated_at: '2026-12-28T10:05:00Z',
    };
    const answers: Readonly<Record<string, unknown>> = {
      'actions/runs/9': run,
      'actions/runs/9/jobs?per_page=100': { jobs: [] },
      'actions/workflows/4/runs?event=push&status=completed&per_page=20&branch=docs%2Fmain': {
        workflow_runs: [
          run,
          { ...run, run_number: 6, conclusion: 'skipped' },
          { ...run, run_number: 5, conclusion: 'failure', head_sha: 'd'.repeat(40) },
        ],
      },
      [`compare/${'d'.repeat(40)}...${'c'.repeat(40)}`]: {
        commits: [{ sha: 'c'.repeat(40), commit: { message: 'Correct it', author: null } }],
      },
    };
    const ask: TFetch = (url) => {
      const found = answers[String(url).replace('https://api.github.com/repos/o/r/', '')];
      return Promise.resolve(
        found === undefined ? new Response('no', { status: 404 }) : Response.json(found),
      );
    };
    const report = await readRun('9', { GITHUB_REPOSITORY: 'o/r' }, ask);
    expect(report.commits.map(({ title }) => title)).toEqual(['Correct it']);
    expect(headline(report)).toContain('Docs passes again on docs/main');
  });
});

describe('The workflows', () => {
  it('find the name of each secret in .env.example, and the file has no value', () => {
    const folder = join(ROOT, '.github', 'workflows');
    const used = readdirSync(folder).flatMap((name) =>
      [...readFileSync(join(folder, name), 'utf8').matchAll(/\bsecrets\.(\w+)/g)].map(
        ([, secret = '']) => secret,
      ),
    );
    const lines = readFileSync(join(ROOT, '.env.example'), 'utf8').split(/\r?\n/);
    const named = lines.flatMap((line) => /^# ([A-Z_]+)=$/.exec(line)?.[1] ?? []);
    // A key has more than one line, so it goes to GitHub from its own file.
    expect([...named, 'INTERNAL_DOCS_KEY'].sort()).toEqual([...new Set(used)].sort());
    expect(lines.filter((line) => line !== '' && !line.startsWith('#'))).toEqual([]);
  });

  it('give each secret to a script under the name that it has on GitHub', () => {
    const folder = join(ROOT, '.github', 'workflows');
    const scripts = readdirSync(join(ROOT, 'scripts'))
      .filter((name) => name.endsWith('.ts'))
      .map((name) => readFileSync(join(ROOT, 'scripts', name), 'utf8'))
      .join('\n');
    const pairs = readdirSync(folder).flatMap((name) =>
      [
        ...readFileSync(join(folder, name), 'utf8').matchAll(
          /^ +([A-Z_]+): \$\{\{.*\bsecrets\.(\w+)/gm,
        ),
      ].map(([, variable = '', secret = '']) => ({ variable, secret })),
    );
    expect(pairs.length).toBeGreaterThan(0);
    for (const { variable, secret } of pairs) {
      expect(variable).toBe(secret);
      expect(scripts).toContain(`'${secret}'`);
    }
  });

  it('have the names that the messages look for', () => {
    const read = (name: string): string =>
      readFileSync(join(ROOT, '.github', 'workflows', name), 'utf8');
    for (const [file, name] of [
      ['ci.yml', 'CI'],
      ['release.yml', 'Release'],
      ['docs.yml', 'Docs'],
    ] as const) {
      expect(read(file)).toMatch(new RegExp(`^name: ${name}$`, 'm'));
      expect(read('notify.yml')).toMatch(new RegExp(`workflows: \\[.*\\b${name}\\b.*\\]`));
    }
    expect(read('release.yml')).toMatch(/^run-name: .*\(dry run\)/m);
    for (const name of ['GitHub Packages', 'npm', 'JSR', 'Docs']) {
      expect(read('release.yml')).toMatch(new RegExp(`^ {4}name: ${name}$`, 'm'));
    }
  });
});
