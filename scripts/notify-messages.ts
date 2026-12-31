/**
 * @fileoverview
 * @summary Writes the messages about a workflow run: a short one for Telegram, and one with the details for Zulip.
 * @description
 * This file has no I/O. `notify.ts` reads the run from GitHub, and sends the messages.
 *
 * ```text
 *   IRunReport --+--> telegramMessage   HTML, at most 4096 characters: the result, the commit, the failed jobs, links
 *                +--> zulipMessage      Markdown, at most 10000 characters: jobs, failed steps, logs, commits, packages
 * ```
 *
 * The title of a commit and the lines of a log are text that anybody can write. So this file makes
 * them safe for each service. A title cannot start HTML in Telegram, and cannot call a person or a
 * channel in Zulip.
 * @author MathAid
 */

/** The most characters of a message in Telegram. */
const TELEGRAM_LIMIT = 4096;

/** The most characters of a message in Zulip. */
const ZULIP_LIMIT = 10_000;

/** The most commits that a message names. */
const COMMIT_LIMIT = 20;

/** The most lines of the log of one job. */
const LOG_LINES = 30;

/** The most characters of one line of a log. */
const LOG_LINE_LENGTH = 300;

/** The fewest characters that a log gets. Below it, the message has no log. */
const LOG_MINIMUM = 200;

/** The jobs of `release.yml` whose result says where the packages are. */
export const RELEASE_JOBS = Object.freeze({
  github: 'GitHub Packages',
  npm: 'npm',
  jsr: 'JSR',
} as const);

/**
 * @summary A job of a run.
 */
export interface IRunJob {
  /** The name, such as `Node 24 (ubuntu-latest)`. */
  readonly name: string;
  /** The result, such as `success`, `failure` or `skipped`. */
  readonly result: string;
  /** How long it ran, in seconds. */
  readonly seconds: number;
  /** The address of its page. */
  readonly url: string;
  /** The first step that failed. */
  readonly failedStep?: string;
  /** The log of the job, for a job that failed. */
  readonly log?: string;
}

/**
 * @summary A commit of a run.
 */
export interface IRunCommit {
  /** The full hash. */
  readonly sha: string;
  /** The first line of its message. */
  readonly title: string;
  /** The name of the author. */
  readonly author: string;
}

/**
 * @summary What a release has more than a build.
 */
export interface IRunRelease {
  /** The version, such as `0.1.0`. */
  readonly version: string;
  /** The names of the packages. */
  readonly packages: readonly string[];
  /** The address of the release on GitHub, when it exists. */
  readonly url?: string;
  /** The address of the docs, when the run published them. */
  readonly docs?: string;
}

/**
 * @summary A run of a workflow that is complete.
 */
export interface IRunReport {
  /** The repository, such as `webkrnl/webkrnl`. */
  readonly repository: string;
  /** The name of the workflow, such as `CI`. */
  readonly workflow: string;
  /** The result, such as `success` or `failure`. */
  readonly result: string;
  /** The result of the run before this one on the same branch. */
  readonly before?: string;
  /** The branch. */
  readonly ref: string;
  /** The number of the run. */
  readonly number: number;
  /** The address of the run. */
  readonly url: string;
  /** How long it ran, in seconds. */
  readonly seconds: number;
  /** Its jobs. */
  readonly jobs: readonly IRunJob[];
  /** The commits since the run before this one, the newest first. The first one is the commit of the run. */
  readonly commits: readonly IRunCommit[];
  /** The release, for a run that publishes the packages. */
  readonly release?: IRunRelease;
}

/**
 * @summary Writes a time, such as `14 min 3 s`.
 * @param {number} seconds The time in seconds.
 * @returns {string} The text.
 */
export function duration(seconds: number): string {
  const all = Math.max(0, Math.round(seconds));
  const hours = Math.floor(all / 3600);
  const minutes = Math.floor((all % 3600) / 60);
  const parts = [
    hours > 0 ? `${hours} h` : '',
    minutes > 0 ? `${minutes} min` : '',
    hours === 0 ? `${all % 60} s` : '',
  ];
  return parts.filter((part) => part !== '').join(' ');
}

/**
 * @summary Makes a text safe for the HTML of Telegram.
 * @param {string} text The text.
 * @returns {string} The text with no HTML in it.
 */
export function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/**
 * @summary Makes a text safe for one line of Zulip Markdown.
 *
 * @description
 * A mention, such as `@**all**`, and a link to a channel, such as `#**general**`, get an invisible
 * space after the first character. Then Zulip shows them as text, and calls nobody. Zulip has no
 * escape for the character that ends a cell of a table, so another line takes its place.
 *
 * @param {string} text The text.
 * @returns {string} The text on one line, with no mention.
 */
export function escapeZulip(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .replace(/([@#])(?=[_*])/g, '$1\u200B')
    .replaceAll('|', '\u00A6')
    .trim();
}

/**
 * @summary Tells if a job stopped the run.
 * @param {IRunJob} job The job.
 * @returns {boolean} `true` when it failed or took too long.
 */
function isFailed(job: IRunJob): boolean {
  return job.result === 'failure' || job.result === 'timed_out';
}

/**
 * @summary Writes a result as a sign and a word.
 * @param {string} result The result of GitHub.
 * @returns {string} For example `✅ passed`.
 */
function resultText(result: string): string {
  const texts: Readonly<Record<string, string>> = {
    success: '✅ passed',
    failure: '❌ failed',
    timed_out: '❌ took too long',
    cancelled: '⚪ canceled',
    skipped: '⚪ did not run',
  };
  return texts[result] ?? `⚪ ${result.replaceAll('_', ' ')}`;
}

/**
 * @summary Writes the first line of both messages, with no markup.
 * @param {IRunReport} report The run.
 * @returns {string} For example `❌ CI failed on main`.
 */
export function headline(report: IRunReport): string {
  const { release, workflow, ref, result, before } = report;
  if (release !== undefined && result === 'success') {
    return `🚀 WebKrnl ${release.version} is released`;
  }
  const [sign = '', ...words] = resultText(result).split(' ');
  const subject = release === undefined ? workflow : `The release of ${release.version}`;
  const place = release === undefined ? ` on ${ref}` : '';
  const isFixed = result === 'success' && before === 'failure';
  return `${sign} ${subject} ${isFixed ? 'passes again' : words.join(' ')}${place}`;
}

/**
 * @summary Says where the packages of a release are.
 * @param {IRunReport} report The run.
 * @param {string} job The name of the job that publishes to the registry.
 * @returns {'yes' | 'no' | 'failed'} `failed` when the job failed, so a part of the packages can be there.
 */
export function publishedTo(report: IRunReport, job: string): 'yes' | 'no' | 'failed' {
  const found = report.jobs.find(({ name }) => name === job);
  if (found === undefined || !['success', 'failure', 'timed_out'].includes(found.result)) {
    return 'no';
  }
  return found.result === 'success' ? 'yes' : 'failed';
}

/** The words for {@linkcode publishedTo}. */
const PUBLISHED = Object.freeze({
  yes: 'published',
  no: 'not published',
  failed: 'failed, a part can be there',
} as const);

/**
 * @summary Cuts a text at a length, and says so with three dots.
 * @param {string} text The text.
 * @param {number} length The most characters.
 * @returns {string} The text.
 */
function cut(text: string, length: number): string {
  return text.length <= length ? text : `${text.slice(0, length - 1)}…`;
}

/**
 * @summary Writes the short message for Telegram.
 *
 * @description
 * The message is HTML of the Bot API: only `<b>` and `<a>`, and every other text is escaped.
 *
 * @param {IRunReport} report The run.
 * @returns {string} The message.
 */
export function telegramMessage(report: IRunReport): string {
  const { jobs, release, commits, repository, url, seconds } = report;
  const failed = jobs.filter(isFailed);
  const ran = jobs.filter(({ result }) => result !== 'skipped');
  const [head] = commits;
  const link = (address: string, text: string): string =>
    `<a href="${escapeHtml(address).replaceAll('"', '&quot;')}">${escapeHtml(text)}</a>`;

  const lines = [`<b>${escapeHtml(headline(report))}</b>`];
  if (release !== undefined) {
    const place = (job: string): string => PUBLISHED[publishedTo(report, job)];
    lines.push(
      `${release.packages.length} packages. GitHub Packages: ${place(RELEASE_JOBS.github)}. npm: ${place(RELEASE_JOBS.npm)}. JSR: ${place(RELEASE_JOBS.jsr)}.`,
      release.docs === undefined ? 'Docs: not published.' : `Docs: ${escapeHtml(release.docs)}`,
    );
  } else if (head !== undefined) {
    const more = commits.length > 1 ? ` (and ${commits.length - 1} more)` : '';
    lines.push(
      `${link(`https://github.com/${repository}/commit/${head.sha}`, head.sha.slice(0, 7))} ${escapeHtml(cut(head.title, 200))}${more}`,
    );
  }
  if (failed.length > 0) {
    lines.push('', `${failed.length} of ${ran.length} jobs failed:`);
    for (const { name, failedStep } of failed.slice(0, 10)) {
      const step = failedStep === undefined ? '' : `: ${cut(failedStep, 120)}`;
      lines.push(`• ${escapeHtml(name + step)}`);
    }
    if (failed.length > 10) {
      lines.push(`• and ${failed.length - 10} more`);
    }
    lines.push('');
  }
  const links = [
    link(url, `Run ${report.number}`),
    ...(release?.url === undefined ? [] : [link(release.url, 'Release notes')]),
  ];
  lines.push(
    `${failed.length > 0 ? '' : `${ran.length} jobs, `}${duration(seconds)} · ${links.join(' · ')}`,
  );
  // The parts have limits of their own, so this is only for a very long address. A cut in the middle
  // of a tag makes Telegram refuse the message, so the first line goes alone then.
  const text = lines.join('\n');
  return text.length <= TELEGRAM_LIMIT ? text : cut(escapeHtml(headline(report)), TELEGRAM_LIMIT);
}

/**
 * @summary Returns the lines of a log that tell why the job failed.
 *
 * @description
 * GitHub writes the time before each line, and `##[error]` before an error. The part up to the first
 * error is the useful one, because the steps after it only clean up.
 *
 * @param {string} log The log of the job.
 * @returns {string[]} The last lines before the error, and the error.
 */
export function logTail(log: string): string[] {
  const lines = log
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z ?/, '')
        // The colors of a terminal.
        // eslint-disable-next-line no-control-regex
        .replace(/\u001B\[[\d;?]*[A-Za-z]/g, ''),
    );
  const error = lines.findIndex((line) => line.startsWith('##[error]'));
  return lines
    .slice(0, error === -1 ? lines.length : error + 1)
    .filter((line) => line.trim() !== '' && !line.startsWith('##[endgroup]'))
    .slice(-LOG_LINES)
    .map((line) => cut(line.replace(/^##\[(\w+)\]/, '$1: '), LOG_LINE_LENGTH));
}

/**
 * @summary Puts a log in a part of a Zulip message that the reader opens.
 * @param {IRunJob} job The job.
 * @param {number} length The most characters of the part.
 * @returns {string} The part, or an empty text when there is no space for it.
 */
function logPart(job: IRunJob, length: number): string {
  let lines = logTail(job.log ?? '');
  const longest = Math.max(2, ...lines.map((line) => /`{3,}|~{3,}/.exec(line)?.[0].length ?? 0));
  const inner = '`'.repeat(longest + 1);
  const outer = '`'.repeat(longest + 2);
  const write = (): string =>
    `${outer}spoiler Log of ${escapeZulip(job.name)}\n${inner}text\n${lines.join('\n')}\n${inner}\n${outer}`;
  while (lines.length > 0 && write().length > length) {
    lines = lines.slice(1);
  }
  return lines.length === 0 ? '' : write();
}

/**
 * @summary Writes the commits of a run as a list.
 * @param {IRunReport} report The run.
 * @returns {string} The part of the message.
 */
function commitPart({ commits, repository }: IRunReport): string {
  const shown = commits
    .slice(0, COMMIT_LIMIT)
    .map(
      ({ sha, title, author }) =>
        `- [${sha.slice(0, 7)}](https://github.com/${repository}/commit/${sha}) ${escapeZulip(cut(title, 120))} (${escapeZulip(author)})`,
    );
  if (commits.length > COMMIT_LIMIT) {
    shown.push(`- and ${commits.length - COMMIT_LIMIT} more`);
  }
  return shown.length === 0 ? '' : `**Commits**\n\n${shown.join('\n')}`;
}

/**
 * @summary Writes the table of the packages of a release.
 * @param {IRunReport} report The run.
 * @param {IRunRelease} release The release.
 * @returns {string} The part of the message.
 */
function packagePart(report: IRunReport, release: IRunRelease): string {
  const cell = (job: string, address: string): string => {
    const state = publishedTo(report, job);
    return state === 'yes' ? `[${release.version}](${address})` : PUBLISHED[state];
  };
  const rows = release.packages.map((name) => {
    const short = name.slice(name.indexOf('/') + 1);
    return `| ${name} | ${cell(RELEASE_JOBS.github, `https://github.com/${report.repository}/pkgs/npm/${short}`)} | ${cell(RELEASE_JOBS.npm, `https://www.npmjs.com/package/${name}/v/${release.version}`)} | ${cell(RELEASE_JOBS.jsr, `https://jsr.io/${name}@${release.version}`)} |`;
  });
  return [
    '**Packages**\n',
    '| Package | GitHub Packages | npm | JSR |',
    '| --- | --- | --- | --- |',
    ...rows,
  ].join('\n');
}

/**
 * @summary Writes the message with the details for Zulip.
 *
 * @description
 * The logs come last, and get the space that the other parts leave.
 *
 * @param {IRunReport} report The run.
 * @returns {string} The message.
 */
export function zulipMessage(report: IRunReport): string {
  const { jobs, release, repository, ref, url, seconds, commits } = report;
  const failed = jobs.filter(isFailed);
  const head = commits[0]?.sha;
  const facts = [
    `**Run:** [${report.workflow} ${report.number}](${url}), ${duration(seconds)}`,
    ...(release === undefined
      ? [`**Branch:** ${escapeZulip(ref)}`]
      : [
          release.url === undefined
            ? '**Tag:** none'
            : `**Tag:** [v${escapeZulip(release.version)}](https://github.com/${repository}/tree/${encodeURIComponent(`v${release.version}`)})`,
          release.url === undefined
            ? '**Release notes:** none'
            : `**Release notes:** [on GitHub](${release.url})`,
          `**Docs:** ${release.docs ?? 'not published'}`,
        ]),
    ...(head === undefined
      ? []
      : [`**Commit:** [${head.slice(0, 7)}](https://github.com/${repository}/commit/${head})`]),
  ];
  const rows = jobs.map(
    ({ name, result, seconds: time, url: address, failedStep }) =>
      `| [${escapeZulip(name)}](${address}) | ${resultText(result)} | ${result === 'skipped' ? '' : duration(time)} | ${escapeZulip(cut(failedStep ?? '', 100))} |`,
  );
  const parts = [
    `## ${escapeZulip(headline(report))}`,
    facts.map((fact) => `- ${fact}`).join('\n'),
    ...(release === undefined ? [] : [packagePart(report, release)]),
    [
      '**Jobs**\n',
      '| Job | Result | Time | Failed step |',
      '| --- | --- | --- | --- |',
      ...rows,
    ].join('\n'),
    commitPart(report),
  ].filter((part) => part !== '');

  let text = parts.join('\n\n');
  // A cut table is still a table, and this is only for a run with very many jobs.
  text = cut(text, ZULIP_LIMIT);
  failed.forEach((job, index) => {
    const space = Math.floor((ZULIP_LIMIT - text.length) / (failed.length - index)) - 2;
    const part = job.log === undefined || space < LOG_MINIMUM ? '' : logPart(job, space);
    text += part === '' ? '' : `\n\n${part}`;
  });
  return text;
}

/**
 * @summary Returns the topic of the Zulip message.
 * @param {IRunReport} report The run.
 * @returns {string} `releases` for a release, else the branch and the workflow. Zulip allows 60 characters.
 */
export function zulipTopic(report: IRunReport): string {
  return report.release === undefined ? cut(`${report.ref}: ${report.workflow}`, 60) : 'releases';
}
