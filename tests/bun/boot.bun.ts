/**
 * @fileoverview
 * @summary The boot cost on Bun. Run it with `bun run tests/bun/boot.bun.ts`.
 * @description It prints a line after each case, and one report line that `scripts/boot-cost-report.ts` reads.
 * @author MathAid
 */
import { measureBootCost } from '../boot/boot.ts';
import { BOOT_COST_MARKER } from '../boot/report.ts';

const bun = (globalThis as unknown as { Bun: { version: string } }).Bun;
const report = await measureBootCost(
  `Bun ${bun.version}`,
  Number(process.env.BOOT_COST_RUNS ?? 30),
  (line) => console.log(line),
);
console.log(BOOT_COST_MARKER + JSON.stringify(report));
// A worker or a timer that a subsystem left must not keep the process alive.
process.exit(0);
