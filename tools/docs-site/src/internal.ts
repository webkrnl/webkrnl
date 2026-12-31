/**
 * @fileoverview
 * @summary The private Worker: it holds the internal pages, and gives them only to the public Worker.
 * @description
 * ```text
 *   the internet ........ X   no address: workers_dev and preview_urls are false, and there is no route
 *                         X   an address by mistake reaches the default export, which gives 404
 *   the public Worker --> the export "files" --> the files        (a service binding names the export)
 * ```
 *
 * `run_worker_first` is true, so Cloudflare never gives a file without this code.
 * @author MathAid
 */

import type { IFetcher } from './site.types.ts';

/**
 * @summary The settings of the private Worker.
 */
interface IInternalEnv {
  /** The internal files. */
  readonly ASSETS: IFetcher;
}

/** The files, for the service binding of the public Worker. The public Worker checks the reader first. */
export const files = {
  fetch: (request: Request, env: IInternalEnv): Promise<Response> => env.ASSETS.fetch(request),
};

export default {
  fetch: (): Response => new Response('Not found.\n', { status: 404 }),
};
