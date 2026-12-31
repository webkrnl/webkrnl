/**
 * @fileoverview
 * @summary The page of the boot cost in a browser: it boots the platform once for each load.
 * @description
 * `scripts/boot-cost-browsers.ts` bundles this page as an application does,
 * opens it, and calls `bootCost`. The name of the application is the same in
 * each load, so a second load finds the databases of the first one.
 *
 * @author MathAid
 */

import { bootCases, bootWithin } from '../boot';
import type { IBootSample } from '../report';

declare global {
  /** Boots one case, and returns its timings. The page sets it when its code is loaded. */
  var bootCost: ((name: string) => Promise<IBootSample>) | undefined;
}

globalThis.bootCost = (name) => {
  const item = bootCases().find((one) => one.name === name);
  if (!item) throw new Error(`No boot case has the name "${name}".`);
  return bootWithin(name, item.options, 'boot-cost');
};
