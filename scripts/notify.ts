/**
 * @fileoverview
 * @summary Sends the result of a workflow run: a summary to Telegram and the details to Zulip.
 * @description
 * `notify.yml` starts this script when a run of `CI`, `Release` or `Docs` is complete.
 *
 * ```text
 *   GitHub API: the run, its jobs, the logs of the failed jobs, the commits, the release
 *        |
 *        v
 *   IRunReport --> notify-messages.ts --+--> Telegram   sendMessage
 *                                       +--> Zulip      POST /api/v1/messages
 * ```
 *
 * The script needs only Node.js, so the job installs nothing. These variables have the settings:
 *
 * | Variable                                             | Use                                            |
 * | ---------------------------------------------------- | ---------------------------------------------- |
 * | `GITHUB_TOKEN`, `GITHUB_REPOSITORY`                  | GitHub gives them to each job                  |
 * | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`     | The bot, and the chat that gets the summary    |
 * | `ZULIP_SITE`, `ZULIP_BOT_EMAIL`, `ZULIP_API_KEY` | The server and the bot that writes the details |
 * | `ZULIP_CHANNEL`                                      | The channel. Default: `webkrnl`            |
 *
 * A service with no settings gets no message, and that is not an error. When one service refuses its
 * message, the other one still gets it, and the exit code is 1.
 *
 * @example
 * Read the messages of a run, and send nothing
 * ```bash
 * node scripts/notify.ts --run 52295615260 --dry-run
 * ```
 * @author MathAid
 */

import { appendFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { docsAddress } from './docs-address.ts';
import {
  RELEASE_JOBS,
  telegramMessage,
  zulipMessage,
  zulipTopic,
  type IRunCommit,
  type IRunJob,
  type IRunRelease,
  type IRunReport,
} from './notify-messages.ts';
import { releasePackages } from './workspace-packages.ts';

/** How often the script sends a message again when the service is busy. */
const ATTEMPTS = 3;

/** The longest time for one request, in milliseconds. */
const TIMEOUT = 20_000;

/** The longest time that the script waits because a service asks for it, in seconds. */
const LONGEST_WAIT = 60;

/** The job of `release.yml` that calls `docs.yml`. GitHub writes it before the name of each job in there. */
const DOCS_JOB = 'Docs / ';

/** The name of the workflow that publishes. */
const RELEASE_WORKFLOW = 'Release';

/** The words in the title of a run that publishes nothing. `run-name` of `release.yml` has them. */
const DRY_RUN = '(dry run)';

/** The environment of the script: the names and the values of its settings. */
export type TEnvironment = Readonly<Record<string, string | undefined>>;

/** The function that asks a server. The tests give their own. */
export type TFetch = (url: string, init: RequestInit) => Promise<Response>;

/**
 * @summary A run, as the API of GitHub gives it.
 */
interface IApiRun {
  /** The id of the run. */
  readonly id: number;
  /** The name of the workflow. */
  readonly name: string;
  /** The title of the run. It is the `run-name` of the workflow. */
  readonly display_title?: string;
  /** The id of the workflow. */
  readonly workflow_id: number;
  /** What started it, such as `push`. */
  readonly event: string;
  /** The result. */
  readonly conclusion: string | null;
  /** The branch or the tag. */
  readonly head_branch: string;
  /** The hash of the commit. */
  readonly head_sha: string;
  /** The number of the run. */
  readonly run_number: number;
  /** The address of its page. */
  readonly html_url: string;
  /** When it started. */
  readonly run_started_at: string;
  /** When it ended. */
  readonly updated_at: string;
}

/**
 * @summary A job, as the API of GitHub gives it.
 */
interface IApiJob {
  /** The id of the job. */
  readonly id: number;
  /** The name. */
  readonly name: string;
  /** The result. */
  readonly conclusion: string | null;
  /** When it started. */
  readonly started_at: string;
  /** When it ended. */
  readonly completed_at: string | null;
  /** The address of its page. */
  readonly html_url: string;
  /** Its steps. */
  readonly steps?: readonly {
    /** The name of the step. */
    readonly name: string;
    /** The result of the step. */
    readonly conclusion: string | null;
  }[];
}

/**
 * @summary A commit, as the API of GitHub gives it.
 */
interface IApiCommit {
  /** The full hash. */
  readonly sha: string;
  /** The commit of Git. */
  readonly commit: {
    /** The message. */
    readonly message: string;
    /** The author. */
    readonly author: {
      /** The name of the author. */
      readonly name: string;
    } | null;
  };
}

/**
 * @summary The answers of the API of GitHub that this file reads, by the name of their field.
 */
interface IApiAnswers {
  /** The jobs of a run. */
  readonly jobs: readonly IApiJob[];
  /** The runs of a workflow, the newest first. */
  readonly workflow_runs: readonly IApiRun[];
  /** The commits between two points, the oldest first. */
  readonly commits: readonly IApiCommit[];
  /** The content of a file, in base64. */
  readonly content: string;
}

/**
 * @summary A release, as the API of GitHub gives it.
 */
interface IApiRelease {
  /** The name of its tag. */
  readonly tag_name: string;
  /** The address of its page. */
  readonly html_url: string;
  /** When it came out. */
  readonly published_at: string;
}

/**
 * @summary An answer that is not a success.
 */
export class ServiceError extends Error {
  /** The name of the class. */
  override readonly name = 'ServiceError';
  /** The status of the answer. 0 when there is no answer. */
  readonly status: number;

  /**
   * @summary Makes the error.
   * @param {string} service The name of the service. The message never has an address, because the address of Telegram has the token in it.
   * @param {number} status The status of the answer.
   * @param {string} reason What the service says.
   */
  constructor(service: string, status: number, reason: string) {
    super(`${service} answers ${status === 0 ? 'nothing' : status}: ${reason}`);
    this.status = status;
  }
}

/**
 * @summary Sends a request, and sends it again when the service is busy.
 * @param {string} service The name of the service, for the error.
 * @param {TFetch} ask The function that asks.
 * @param {string} url The address.
 * @param {RequestInit} init The request.
 * @returns {Promise<Response>} The answer, with a status of success.
 * @throws {ServiceError} When the service refuses the request, or gives no answer after the last
 * try.
 */
async function request(
  service: string,
  ask: TFetch,
  url: string,
  init: RequestInit,
): Promise<Response> {
  for (let attempt = 1; ; attempt += 1) {
    let status = 0;
    let reason = 'no connection';
    let wait = 2 ** attempt;
    try {
      const response = await ask(url, { ...init, signal: AbortSignal.timeout(TIMEOUT) });
      if (response.ok) {
        return response;
      }
      status = response.status;
      reason = (await response.text()).slice(0, 300);
      wait = Number(response.headers.get('retry-after') ?? wait) || wait;
    } catch (error) {
      reason = error instanceof Error ? error.name : reason;
    }
    const isBusy = status === 0 || status === 429 || status >= 500;
    if (!isBusy || attempt === ATTEMPTS || wait > LONGEST_WAIT) {
      throw new ServiceError(service, status, reason);
    }
    await sleep(wait * 1000);
  }
}

/**
 * @summary Makes the function that reads from the API of GitHub.
 * @param {TEnvironment} env The settings.
 * @param {TFetch} ask The function that asks.
 * @returns {(path: string) => Promise<Response>} The function. Its path starts after the name of the repository.
 */
function gitHub(env: TEnvironment, ask: TFetch): (path: string) => Promise<Response> {
  const token = env['GITHUB_TOKEN'] ?? '';
  return (path) =>
    request('GitHub', ask, `https://api.github.com/repos/${env['GITHUB_REPOSITORY']}/${path}`, {
      headers: {
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        ...(token === '' ? {} : { authorization: `Bearer ${token}` }),
      },
    });
}

/**
 * @summary Returns the time between two dates.
 * @param {string} from The first date, in ISO 8601.
 * @param {string | null} to The second date.
 * @returns {number} The seconds, or 0 when a date is missing.
 */
function secondsBetween(from: string, to: string | null): number {
  const seconds = (Date.parse(to ?? '') - Date.parse(from)) / 1000;
  return Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
}

/**
 * @summary Reads a run and all that the messages say about it.
 * @param {string} id The id of the run.
 * @param {TEnvironment} env The settings.
 * @param {TFetch} [ask] The function that asks. Default: `fetch`.
 * @returns {Promise<IRunReport>} The run.
 * @throws {ServiceError} When GitHub does not give the run or its jobs.
 */
export async function readRun(
  id: string,
  env: TEnvironment,
  ask: TFetch = fetch,
): Promise<IRunReport> {
  const api = gitHub(env, ask);
  /**
   * Reads a part that the message can do without, such as a log. A missing part is not an error.
   */
  const maybe = async <TValue>(read: () => Promise<TValue>): Promise<TValue | undefined> => {
    try {
      return await read();
    } catch {
      return undefined;
    }
  };

  const [run, list] = await Promise.all([
    api(`actions/runs/${id}`).then((answer) => answer.json() as Promise<IApiRun>),
    api(`actions/runs/${id}/jobs?per_page=100`).then(
      (answer) => answer.json() as Promise<Pick<IApiAnswers, 'jobs'>>,
    ),
  ]);

  const jobs = await Promise.all(
    list.jobs.map(async (job): Promise<IRunJob> => {
      const result = job.conclusion ?? 'unknown';
      const hasFailed = result === 'failure' || result === 'timed_out';
      const step = job.steps?.find(({ conclusion }) => conclusion === 'failure')?.name;
      const log = hasFailed
        ? await maybe(async () => (await api(`actions/jobs/${job.id}/logs`)).text())
        : undefined;
      return {
        name: job.name,
        result,
        seconds: secondsBetween(job.started_at, job.completed_at),
        url: job.html_url,
        ...(step === undefined ? {} : { failedStep: step }),
        ...(log === undefined ? {} : { log }),
      };
    }),
  );

  const before = await maybe(async () => {
    const query = `event=${run.event}&status=completed&per_page=20&branch=${encodeURIComponent(run.head_branch)}`;
    const answer = await api(`actions/workflows/${run.workflow_id}/runs?${query}`);
    const { workflow_runs: runs } = (await answer.json()) as Pick<IApiAnswers, 'workflow_runs'>;
    return runs.find(
      ({ run_number: number, conclusion }) => number < run.run_number && conclusion !== 'skipped',
    );
  });

  // A run publishes when one of the jobs of the registries ran, and it is not a dry run.
  const isDry = (run.display_title ?? '').includes(DRY_RUN);
  const isRelease =
    run.name === RELEASE_WORKFLOW &&
    !isDry &&
    jobs.some(
      ({ name, result }) =>
        (Object.values(RELEASE_JOBS) as string[]).includes(name) && result !== 'skipped',
    );
  const releases = isRelease
    ? ((await maybe(async () => (await api('releases?per_page=100')).json())) as
        readonly IApiRelease[] | undefined)
    : undefined;
  // The canary builds are releases on GitHub too.
  const versions = (releases ?? []).filter(({ tag_name: tag }) => /^v\d/.test(tag));
  const index = versions.findIndex(
    ({ published_at: time }) => time >= run.run_started_at && time <= run.updated_at,
  );
  const [made, older] = index === -1 ? [undefined, versions[0]] : versions.slice(index);
  // The button starts its run on the commit of main before the merge.
  const last = made?.tag_name ?? (run.event === 'workflow_dispatch' ? 'main' : run.head_sha);
  const first = isRelease ? older?.tag_name : before?.head_sha;

  const toCommit = ({ sha, commit }: IApiCommit): IRunCommit => ({
    sha,
    title: commit.message.split('\n')[0] ?? '',
    author: commit.author?.name ?? 'unknown',
  });
  const commits =
    (first === undefined
      ? undefined
      : await maybe(async () => {
          const answer = await api(`compare/${first}...${last}`);
          const { commits: found } = (await answer.json()) as Pick<IApiAnswers, 'commits'>;
          return found.length === 0 ? undefined : found.map(toCommit).reverse();
        })) ??
    (await maybe(async () => [
      toCommit((await (await api(`commits/${last}`)).json()) as IApiCommit),
    ])) ??
    [];

  let release: IRunRelease | undefined;
  if (isRelease) {
    // A release that failed has no page, so its version comes from the packages.
    const version =
      made?.tag_name.slice(1) ??
      (await maybe(async () => {
        const answer = await api(`contents/packages/core/package.json?ref=${last}`);
        const { content } = (await answer.json()) as Pick<IApiAnswers, 'content'>;
        const manifest = JSON.parse(Buffer.from(content, 'base64').toString()) as {
          /** The version. */
          readonly version: string;
        };
        return manifest.version;
      }));
    const docsJobs = jobs.filter(({ name }) => name.startsWith(DOCS_JOB));
    const hasDocs = docsJobs.length > 0 && docsJobs.every(({ result }) => result === 'success');
    release = {
      version: version ?? 'an unknown version',
      packages: releasePackages().map(({ manifest }) => manifest.name),
      ...(made === undefined ? {} : { url: made.html_url }),
      ...(hasDocs ? { docs: docsAddress(env) } : {}),
    };
  }
  const isByHand = run.event === 'workflow_dispatch' && !isRelease;
  const note =
    run.name === RELEASE_WORKFLOW && !isRelease
      ? ` ${isDry ? DRY_RUN : '(nothing to publish)'}`
      : isByHand
        ? ' (started by hand)'
        : '';

  return {
    repository: env['GITHUB_REPOSITORY'] ?? '',
    workflow: `${run.name}${note}`,
    result: run.conclusion ?? 'unknown',
    ...(before?.conclusion == null ? {} : { before: before.conclusion }),
    ref: run.head_branch,
    number: run.run_number,
    url: run.html_url,
    seconds: secondsBetween(run.run_started_at, run.updated_at),
    jobs,
    commits,
    ...(release === undefined ? {} : { release }),
  };
}

/**
 * @summary What {@linkcode send} did for one service.
 */
export interface ISent {
  /** The name of the service. */
  readonly service: 'Telegram' | 'Zulip';
  /** `skipped` when a setting is missing. */
  readonly state: 'sent' | 'skipped' | 'failed';
  /** The missing settings, or the reason of the failure. */
  readonly detail?: string;
}

/**
 * @summary Sends one message, or tells which settings are missing.
 * @param {'Telegram' | 'Zulip'} service The service.
 * @param {TEnvironment} env The settings.
 * @param {readonly string[]} names The settings that it needs.
 * @param {(values: readonly string[]) => Promise<unknown>} post Sends the message, with the values of the settings.
 * @returns {Promise<ISent>} What happened. It never throws.
 */
async function sendOne(
  service: 'Telegram' | 'Zulip',
  env: TEnvironment,
  names: readonly string[],
  post: (values: readonly string[]) => Promise<unknown>,
): Promise<ISent> {
  const missing = names.filter((name) => (env[name] ?? '').trim() === '');
  if (missing.length > 0) {
    return { service, state: 'skipped', detail: `no ${missing.join(', ')}` };
  }
  try {
    await post(names.map((name) => (env[name] ?? '').trim()));
    return { service, state: 'sent' };
  } catch (error) {
    // Only the text of a ServiceError is safe to print. Another error can have an address with a token.
    const detail = error instanceof ServiceError ? error.message : 'a setting has a wrong form';
    return { service, state: 'failed', detail };
  }
}

/**
 * @summary Sends the summary to Telegram and the details to Zulip.
 * @param {IRunReport} report The run.
 * @param {TEnvironment} env The settings.
 * @param {TFetch} [ask] The function that asks. Default: `fetch`.
 * @returns {Promise<ISent[]>} What happened for each service.
 */
export function send(report: IRunReport, env: TEnvironment, ask: TFetch = fetch): Promise<ISent[]> {
  return Promise.all([
    sendOne(
      'Telegram',
      env,
      ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID'],
      async ([token = '', chat = '']) =>
        request('Telegram', ask, `https://api.telegram.org/bot${token}/sendMessage`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            chat_id: chat,
            text: telegramMessage(report),
            parse_mode: 'HTML',
            link_preview_options: { is_disabled: true },
          }),
        }),
    ),
    sendOne(
      'Zulip',
      env,
      ['ZULIP_SITE', 'ZULIP_BOT_EMAIL', 'ZULIP_API_KEY'],
      async ([site = '', email = '', key = '']) => {
        const server = new URL(site);
        if (server.protocol !== 'https:') {
          throw new ServiceError('Zulip', 0, 'ZULIP_SITE must start with https://');
        }
        return request('Zulip', ask, new URL('/api/v1/messages', server).href, {
          method: 'POST',
          headers: {
            authorization: `Basic ${Buffer.from(`${email}:${key}`).toString('base64')}`,
          },
          body: new URLSearchParams({
            type: 'channel',
            to: (env['ZULIP_CHANNEL'] ?? '').trim() || 'webkrnl',
            topic: zulipTopic(report),
            content: zulipMessage(report),
          }),
        });
      },
    ),
  ]);
}

/**
 * @summary Runs the script.
 * @returns {Promise<void>}
 * @throws {ServiceError} When GitHub does not give the run.
 */
async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { run: { type: 'string' }, 'dry-run': { type: 'boolean', default: false } },
  });
  if (values.run === undefined || !/^\d+$/.test(values.run)) {
    console.error('Name the run: node scripts/notify.ts --run <id> [--dry-run]');
    process.exitCode = 2;
    return;
  }
  const report = await readRun(values.run, process.env);
  if (values['dry-run']) {
    console.log(`--- Telegram\n${telegramMessage(report)}\n`);
    console.log(`--- Zulip, topic "${zulipTopic(report)}"\n${zulipMessage(report)}`);
    return;
  }
  const results = await send(report, process.env);
  const lines = results.map(
    ({ service, state, detail }) =>
      `${service}: ${state}${detail === undefined ? '' : ` (${detail})`}`,
  );
  console.log(lines.join('\n'));
  const summary = process.env['GITHUB_STEP_SUMMARY'];
  if (summary !== undefined) {
    appendFileSync(summary, `${lines.map((line) => `- ${line}`).join('\n')}\n`);
  }
  if (results.some(({ state }) => state === 'failed')) {
    process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await main();
}
