/**
 * @fileoverview
 * @summary Signed tokens for the sign-in: the state of a sign-in, the session in the cookie, and the access token of a page.
 * @description
 * ```text
 *   token = base64url(JSON) "." base64url(HMAC-SHA-256 of the first part)
 *
 *   kind      where it is                       lifetime
 *   state     a cookie, while GitHub asks       10 minutes
 *   session   a cookie, HttpOnly                7 days
 *   access    the memory of a page              10 minutes
 * ```
 *
 * Each token has its kind in the signed part. So the cookie of a session is not an access token, and
 * an access token that a page leaks does not become a session. The server keeps nothing.
 * @author MathAid
 */

/** The fewest characters of the key. 32 random bytes have 43 characters in base64url. */
const KEY_LENGTH = 32;

/** The signature: HMAC with SHA-256. */
const ALGORITHM = { name: 'HMAC', hash: 'SHA-256' } as const;

/** What a token is for. */
export type TTokenKind = 'state' | 'session' | 'access';

/**
 * @summary The part that every token has.
 */
interface ISealed {
  /** What the token is for. */
  readonly kind: TTokenKind;
  /** When it ends, in milliseconds. */
  readonly end: number;
}

/**
 * @summary A setting of the Worker is missing or is not safe.
 */
export class SettingError extends Error {
  /** The name of the class. */
  override readonly name = 'SettingError';
}

/**
 * @summary Writes bytes as base64url, with no `=` at the end.
 * @param {Uint8Array} bytes The bytes.
 * @returns {string} The text.
 */
export function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

/**
 * @summary Reads base64url.
 * @param {string} text The text.
 * @returns {Uint8Array<ArrayBuffer>} The bytes.
 * @throws {DOMException} When the text is not base64url.
 */
function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

/**
 * @summary Returns random text for a state or a PKCE verifier.
 * @returns {string} 43 characters, from 32 random bytes.
 */
export function randomText(): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

/**
 * @summary Makes the key of the signature.
 * @param {string | undefined} secret The setting `SESSION_KEY`.
 * @returns {Promise<CryptoKey>} The key.
 * @throws {SettingError} When the setting is missing or short, because anybody can guess it.
 */
function keyOf(secret: string | undefined): Promise<CryptoKey> {
  if (secret === undefined || secret.length < KEY_LENGTH) {
    throw new SettingError(`SESSION_KEY needs ${KEY_LENGTH} characters or more.`);
  }
  return crypto.subtle.importKey('raw', new TextEncoder().encode(secret), ALGORITHM, false, [
    'sign',
    'verify',
  ]);
}

/**
 * @summary Makes a signed token.
 * @template TData The data of the token.
 * @param {TTokenKind} kind What it is for.
 * @param {TData} data The data. Everybody who has the token can read it.
 * @param {number} end When it ends, in milliseconds.
 * @param {string | undefined} secret The setting `SESSION_KEY`.
 * @returns {Promise<string>} The token.
 * @throws {SettingError} When the setting is missing or short.
 */
export async function seal<TData extends object>(
  kind: TTokenKind,
  data: TData,
  end: number,
  secret: string | undefined,
): Promise<string> {
  const key = await keyOf(secret);
  const body = toBase64Url(new TextEncoder().encode(JSON.stringify({ ...data, kind, end })));
  const signature = await crypto.subtle.sign(ALGORITHM, key, new TextEncoder().encode(body));
  return `${body}.${toBase64Url(new Uint8Array(signature))}`;
}

/**
 * @summary Reads a signed token.
 * @template TData The data of the token.
 * @param {TTokenKind} kind What the token must be for.
 * @param {string | undefined} token The token.
 * @param {string | undefined} secret The setting `SESSION_KEY`.
 * @returns {Promise<TData | undefined>} The data. `undefined` when the signature, the kind or the time is wrong.
 * @throws {SettingError} When the setting is missing or short.
 */
export async function open<TData extends object>(
  kind: TTokenKind,
  token: string | undefined,
  secret: string | undefined,
): Promise<TData | undefined> {
  const key = await keyOf(secret);
  const [body, signature, ...rest] = (token ?? '').split('.');
  if (body === undefined || signature === undefined || rest.length > 0) {
    return undefined;
  }
  try {
    const bytes = new TextEncoder().encode(body);
    // "verify" compares in constant time.
    if (!(await crypto.subtle.verify(ALGORITHM, key, fromBase64Url(signature), bytes))) {
      return undefined;
    }
    const data = JSON.parse(new TextDecoder().decode(fromBase64Url(body))) as TData & ISealed;
    return data.kind === kind && data.end > Date.now() ? data : undefined;
  } catch {
    return undefined;
  }
}
