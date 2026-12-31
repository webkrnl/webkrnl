/**
 * @fileoverview
 * @summary The runtime gate on Bun: every boot case of the platform starts, each unit runs, and the platform stops.
 * @description
 * It shows that `core`, the five subsystem packages and `platform` work on
 * Bun. CI runs it in the job "Bun smoke tests".
 *
 * @example
 * Run it
 * ```ts
 * // bun run tests/bun/platform.bun.ts
 * ```
 *
 * @author MathAid
 */

import { runRuntimeGate } from '../boot/runtime-gate.ts';

const problems = await runRuntimeGate();
for (const problem of problems) console.error(problem);
console.log(`${problems.length} problem(s) on Bun.`);
// A worker or a timer that a subsystem left must not keep the process alive.
process.exit(problems.length ? 1 : 0);
