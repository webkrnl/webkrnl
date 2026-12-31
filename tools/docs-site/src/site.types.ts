/**
 * @fileoverview
 * @summary The types of the public Worker: its settings and the addresses of GitHub.
 * @author MathAid
 */

/**
 * @summary Another part of Cloudflare that answers a request, such as the files of a Worker.
 */
export interface IFetcher {
  /** Answers the request. */
  readonly fetch: (request: Request) => Promise<Response>;
}

/**
 * @summary The settings of the public Worker. `wrangler.jsonc` has the first two. The others are secrets.
 */
export interface ISiteEnv {
  /** The public files. */
  readonly ASSETS: IFetcher;
  /** The Worker with the internal files. It has no public address. */
  readonly INTERNAL: IFetcher;
  /** The client id of the OAuth app of GitHub. */
  readonly GITHUB_CLIENT_ID?: string;
  /** The client secret of the OAuth app. */
  readonly GITHUB_CLIENT_SECRET?: string;
  /** The key of the signatures: 32 random bytes or more. */
  readonly SESSION_KEY?: string;
  /** The ids of the GitHub accounts that can read the internal pages, with a comma or a space between them. */
  readonly READERS?: string;
}

/**
 * @summary The addresses of GitHub. The tests use a server of their own.
 */
export interface IGitHubAddresses {
  /** The page that asks the reader. */
  readonly authorize: string;
  /** The address that gives a token for a code. */
  readonly token: string;
  /** The address that tells who the reader is. */
  readonly user: string;
}

/**
 * @summary The answers of GitHub that the sign-in reads. GitHub can send another answer, so no field is certain.
 */
export interface IGitHubAnswers {
  /** The token of the reader. An answer to a wrong code has none. */
  readonly access_token?: string;
  /** The number of the account. It stays when the person changes the name. */
  readonly id?: number;
  /** The name of the account. */
  readonly login?: string;
}

/**
 * @summary A reader, as the session keeps it.
 */
export interface IReader {
  /** The id of the GitHub account. A name can go to another person, and an id cannot. */
  readonly id: string;
  /** The name that the site shows. */
  readonly name: string;
}

/**
 * @summary The state of a sign-in, while the reader is on GitHub.
 */
export interface ISignInState {
  /** The random text that GitHub sends back. */
  readonly nonce: string;
  /** The PKCE verifier. Only this server knows it, so a stolen code has no use. */
  readonly verifier: string;
  /** The page to go back to. */
  readonly back: string;
}
