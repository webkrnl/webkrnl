/**
 * @fileoverview
 * @summary The measurement of the boot cost: the same code on every runtime.
 * @description
 * Boots the platform many times in each case, and returns the 50th and 95th
 * percentiles. The gate metric is the 95th percentile of 30 runs (owner
 * decision). One run before the measured runs warms the runtime up.
 *
 * ```text
 *   case        the platform with
 *   base        the centralized subsystems and the Logger only
 *   <name>      the base and one subsystem (Sync also needs Network)
 *   catalogue   the defaults of createPlatform
 *
 *   each run    total     createPlatform + start(), until every unit is READY
 *               init      the time of each unit in INITIALIZING (its own cost)
 *               ready     the time from the start to READY of each unit
 *               heap      the heap after start() minus before (where the runtime gives it)
 *               workers   the Worker and SharedWorker objects that the boot made
 *   ```
 *
 * On Node, Deno and Bun, one process boots every case, with a new name for each
 * run. In a browser, each run is a new page: `scripts/boot-cost-browsers.ts`
 * bundles `page/`, and calls {@link bootWithin} there.
 *
 * The Hub needs a page of the site, and Auth, Realtime and Analytics need
 * the configuration of an application, so they are not measured alone.
 *
 * @author MathAid
 */

import { createPlatform, type IPlatformOptions } from '../../packages/platform/src/index.ts';

import {
  ALONE,
  summarize,
  type IBootCaseResult,
  type IBootReport,
  type IBootSample,
} from './report.ts';

/** One case: a name and the options of the platform. */
export interface IBootCase {
  readonly name: string;
  readonly options: IPlatformOptions;
}

/** The subsystem of each feature that boots alone: its key in the options of the platform. */
const SUBSYSTEM_OF = {
  crypto: 'security',
  storage: 'state',
  consent: 'security',
  settings: 'state',
  network: 'transport',
  sync: 'state',
  translation: 'branding',
  designSystem: 'branding',
} as const satisfies Record<(typeof ALONE)[number], keyof IPlatformOptions>;

/** The options of the platform with the features of `on` on, and the other features of `ALONE` off. */
function optionsWith(on: readonly string[]): IPlatformOptions {
  const options: Record<string, Record<string, boolean>> = {};
  for (const name of ALONE) (options[SUBSYSTEM_OF[name]] ??= {})[name] = on.includes(name);
  return options as IPlatformOptions;
}

/** The cases, in order. */
export function bootCases(): IBootCase[] {
  return [
    { name: 'base', options: optionsWith([]) },
    ...ALONE.map((name) => ({
      name,
      options: optionsWith(name === 'sync' ? [name, 'network'] : [name]),
    })),
    { name: 'catalogue', options: {} },
  ];
}

/** The used heap in bytes, where the runtime gives it. */
function heapUsed(): number | null {
  const scope = globalThis as {
    process?: { memoryUsage?: () => { heapUsed: number } };
    Deno?: { memoryUsage?: () => { heapUsed: number } };
  };
  const fromProcess = scope.process?.memoryUsage?.().heapUsed;
  if (typeof fromProcess === 'number') return fromProcess;
  const fromDeno = scope.Deno?.memoryUsage?.().heapUsed;
  if (typeof fromDeno === 'number') return fromDeno;
  const fromChrome = (performance as { memory?: { usedJSHeapSize: number } }).memory
    ?.usedJSHeapSize;
  return typeof fromChrome === 'number' ? fromChrome : null;
}

/** Counts the workers that the code makes until `stop`. */
function countWorkers(): { count: () => number; stop: () => void } {
  let count = 0;
  const scope = globalThis as Record<string, unknown>;
  const originals: Array<[string, unknown]> = [];
  for (const name of ['Worker', 'SharedWorker']) {
    const Original = scope[name] as (new (...args: unknown[]) => object) | undefined;
    if (typeof Original !== 'function') continue;
    originals.push([name, Original]);
    scope[name] = new Proxy(Original, {
      construct(target, args) {
        count++;
        return Reflect.construct(target, args) as object;
      },
    });
  }
  return {
    count: () => count,
    stop: () => {
      for (const [name, original] of originals) scope[name] = original;
    },
  };
}

let serial = 0;

/** Boots the platform once, and returns its timings. */
async function bootOnce(options: IPlatformOptions, appName: string): Promise<IBootSample> {
  const workers = countWorkers();
  const heapBefore = heapUsed();
  const start = performance.now();
  const platform = createPlatform({
    appName,
    routes: null,
    onError: () => {},
    ...options,
  });
  const timeline: IBootSample['timeline'] = {};
  const record = () => {
    const at = performance.now() - start;
    for (const [id, snapshot] of Object.entries(platform.kernel.statuses.getSnapshot())) {
      const times = (timeline[id] ??= {});
      if (snapshot.status === 'INITIALIZING') times.initializing ??= at;
      if (snapshot.status === 'READY') times.ready ??= at;
    }
  };
  const stop = platform.kernel.statuses.subscribe(record);
  record();
  await platform.start();
  record();
  const total = performance.now() - start;
  const heapAfter = heapUsed();
  stop();
  workers.stop();
  await platform.stop();
  return {
    total,
    heap: heapBefore === null || heapAfter === null ? null : heapAfter - heapBefore,
    workers: workers.count(),
    timeline,
  };
}

/** The longest wait for one boot, in milliseconds: a boot that takes longer stops the measurement. */
export const BOOT_TIMEOUT_MS = 30_000;

/**
 * Boots once, and throws when the boot or the stop takes longer than {@link BOOT_TIMEOUT_MS}.
 * Without `appName`, the platform gets a new name, so it finds no data of a run before.
 */
export async function bootWithin(
  name: string,
  options: IPlatformOptions,
  appName = `boot-cost-${Date.now()}-${++serial}`,
): Promise<IBootSample> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error(`The case "${name}" did not boot and stop in ${BOOT_TIMEOUT_MS} ms.`)),
      BOOT_TIMEOUT_MS,
    );
  });
  try {
    return await Promise.race([bootOnce(options, appName), late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Measures every case, `runs` times each, after one run to warm up. `progress` gets a line after each case. */
export async function measureBootCost(
  runtime: string,
  runs = 30,
  progress: (line: string) => void = () => {},
): Promise<IBootReport> {
  const cases: Record<string, IBootCaseResult> = {};
  for (const item of bootCases()) {
    progress(`${runtime}: ${item.name}...`);
    await bootWithin(item.name, item.options); // warm-up
    const samples: IBootSample[] = [];
    for (let i = 0; i < runs; i++) samples.push(await bootWithin(item.name, item.options));
    cases[item.name] = summarize(samples);
  }
  return { runtime, runs, date: new Date().toISOString(), cases };
}
