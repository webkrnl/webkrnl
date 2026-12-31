/**
 * @fileoverview
 * @summary The data of the boot cost: the names of the cases, the timings, and the report.
 * @description
 * This file imports nothing, so Node can load it from a script. `boot.ts`
 * imports the source of the platform, and Node cannot load that without a
 * bundler.
 *
 * @author MathAid
 */

/** The optional subsystems that boot without the configuration of an application. */
export const ALONE = [
  'crypto',
  'storage',
  'consent',
  'settings',
  'network',
  'sync',
  'translation',
  'designSystem',
] as const;

/** The names of all cases, in order. */
export const BOOT_CASES = ['base', ...ALONE, 'catalogue'] as const;

/** The timings of one boot. */
export interface IBootSample {
  readonly total: number;
  readonly heap: number | null;
  readonly workers: number;
  /** The time from the start to the first `INITIALIZING` and to the first `READY` of each unit. */
  readonly timeline: Record<string, { initializing?: number; ready?: number }>;
}

/** The result of one case. */
export interface IBootCaseResult {
  readonly total: { readonly p50: number; readonly p95: number; readonly max: number };
  readonly heapP95: number | null;
  readonly workers: number;
  readonly units: Record<string, { readonly initP95: number; readonly readyP95: number }>;
}

/** The result of every case on one runtime. */
export interface IBootReport {
  readonly runtime: string;
  readonly runs: number;
  readonly date: string;
  readonly cases: Record<string, IBootCaseResult>;
}

/** The value at a percentile of sorted numbers (nearest rank). */
export function percentile(values: readonly number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)] ?? 0;
}

/** The percentiles of the boots of one case. */
export function summarize(samples: readonly IBootSample[]): IBootCaseResult {
  const ids = [...new Set(samples.flatMap((s) => Object.keys(s.timeline)))].sort();
  const totals = samples.map((s) => s.total);
  const heaps = samples.map((s) => s.heap).filter((h): h is number => h !== null);
  return {
    total: { p50: percentile(totals, 50), p95: percentile(totals, 95), max: Math.max(...totals) },
    heapP95: heaps.length ? percentile(heaps, 95) : null,
    workers: Math.max(...samples.map((s) => s.workers)),
    units: Object.fromEntries(
      ids.map((id) => {
        const own = samples.map((s) => {
          const t = s.timeline[id];
          return t?.ready !== undefined && t.initializing !== undefined
            ? t.ready - t.initializing
            : 0;
        });
        const ready = samples.map((s) => s.timeline[id]?.ready ?? s.total);
        return [id, { initP95: percentile(own, 95), readyP95: percentile(ready, 95) }];
      }),
    ),
  };
}

/** The marker of a report line in the output of a run. */
export const BOOT_COST_MARKER = 'BOOT_COST_REPORT ';
