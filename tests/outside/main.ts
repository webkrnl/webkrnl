/**
 * Runs the conformance suites as a third party does: in a folder outside the repository, with the packed
 * packages. `scripts/check-outside.ts` starts it with the path for the reports, and checks them.
 */
import { writeFileSync } from 'node:fs';

import { runBrandingConformance } from '@webkrnl/branding/conformance';
import {
  runKernelConformance,
  runUnitConformance,
  type IConformanceReport,
} from '@webkrnl/core/conformance';
import { runDiagnosticsConformance } from '@webkrnl/diagnostics/conformance';
import { runSecurityConformance } from '@webkrnl/security/conformance';
import { runStateConformance } from '@webkrnl/state/conformance';
import { runTransportConformance } from '@webkrnl/transport/conformance';

import { cart, notes } from './units.ts';

type TAdd = { readonly commands: { add(text: string): void } };
const seed = (control: unknown) => (control as TAdd).commands.add('one');

const reports: IConformanceReport[] = [
  await runUnitConformance(cart, { seed, userData: ['items'] }),
  await runUnitConformance(notes, { seed, userData: ['texts'] }),
  await runKernelConformance(),
  await runStateConformance(),
  await runSecurityConformance(),
  await runTransportConformance(),
  await runDiagnosticsConformance(),
  await runBrandingConformance(),
];
writeFileSync(process.argv[2]!, JSON.stringify(reports));
