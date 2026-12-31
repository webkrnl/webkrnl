/**
 * @fileoverview
 * @summary Redacts sensitive values from log context before it is kept.
 * @description
 * A log outlives the request that produced it and may be persisted or exported,
 * so secrets must never reach it. {@linkcode sanitize} copies a context object.
 * It replaces the value of each key that looks sensitive. It turns a value that
 * cannot be cloned (a function, an error, a class instance) into a plain
 * description.
 *
 * ```text
 *   { url: '/api', headers: { Authorization: 'Bearer x' }, error: new Error('boom') }
 *     --> { url: '/api', headers: { Authorization: '[REDACTED]' }, error: { name: 'Error', message: 'boom' } }
 *   ```
 *
 * @example
 * With the default patterns
 * ```ts
 * sanitize({ user: 'ada', password: 'hunter2' }); // { user: 'ada', password: '[REDACTED]' }
 * ```
 *
 * @example
 * With extra patterns
 * ```ts
 * sanitize({ ssn: '123' }, { patterns: [...DEFAULT_SENSITIVE_PATTERNS, 'ssn'] });
 * ```
 *
 * @author MathAid
 */

import { DEFAULT_SENSITIVE_PATTERNS, REDACTED, UNREADABLE } from '../logger.const';
import type { TAnyFunction, ISanitizeOptions } from '../logger.types';

/**
 * @summary Describes a function by its name, never by its source.
 * @description
 * The text is `'[Function name]'` when the function has a name at run time, and
 * `'[Function]'` when the name is empty. JavaScript also gives an arrow
 * function the name of the variable or of the property key that holds it. So
 * `{ retry: () => {} }` and `{ retry }` both print `'[Function retry]'`.
 * @param {TAnyFunction} fn The function to describe.
 * @returns {string} `'[Function name]'`, or `'[Function]'`.
 */
function describeFunction(fn: TAnyFunction): string {
  const name = typeof fn.name === 'string' ? fn.name : '';
  return name === '' ? '[Function]' : `[Function ${name}]`;
}

/**
 * @summary Copies a log context, redacting sensitive keys and describing values that cannot be cloned.
 *
 * @description
 * - A key containing a sensitive pattern: its value becomes `'[REDACTED]'`.
 * - Plain objects and arrays: copied, recursively, up to `maxDepth`.
 * - `Error`: `{ name, message }` (the stack is left out: it can hold paths and data).
 * - `Date`: its ISO string. `bigint`: its decimal string.
 * - A function: `'[Function name]'`, with the name only. The source of the
 *   function never appears, because it can hold secrets. The text is
 *   `'[Function]'` when the function has no name (for example, an arrow
 *   function in an array).
 * - A symbol: its description, or `'[Symbol]'`.
 * - Other class instances (`Map`, DOM nodes, ...): `'[ClassName]'`.
 * - A reference back to an enclosing object: `'[Circular]'`.
 * - A value that throws when it is read (a getter, a proxy): `'[Unreadable]'`.
 * - A context that is not a plain object: `{ value: … }`.
 *
 * The result is always `structuredClone`-able.
 *
 * @example
 * Example 1: Nested secrets
 * ```ts
 * sanitize({ request: { headers: { 'X-Api-Key': 'k' } } });
 * // { request: { headers: { 'X-Api-Key': '[REDACTED]' } } }
 * ```
 *
 * @example
 * Example 2: An error in context
 * ```ts
 * sanitize({ error: new TypeError('bad') }); // { error: { name: 'TypeError', message: 'bad' } }
 * ```
 *
 * @param {Readonly<Record<string, unknown>>} context The context to copy.
 * @param {ISanitizeOptions} [options] Patterns and depth.
 * @returns {Record<string, unknown>} The sanitized copy.
 *
 * @public
 */
export function sanitize(
  context: Readonly<Record<string, unknown>>,
  options: ISanitizeOptions = {},
): Record<string, unknown> {
  const patterns = (options.patterns ?? DEFAULT_SENSITIVE_PATTERNS).map((p) => p.toLowerCase());
  const maxDepth = options.maxDepth ?? 6;
  const seen = new WeakSet<object>();
  const sensitive = (key: string) => {
    const lower = key.toLowerCase();
    return patterns.some((pattern) => lower.includes(pattern));
  };

  /** Copies one value. A getter or a proxy that throws costs only its own value. */
  const read = (get: () => unknown, depth: number): unknown => {
    try {
      return copy(get(), depth);
    } catch {
      return UNREADABLE;
    }
  };

  const copy = (value: unknown, depth: number): unknown => {
    switch (typeof value) {
      case 'function':
        return describeFunction(value as TAnyFunction);
      case 'symbol':
        return value.description ?? '[Symbol]';
      case 'bigint':
        return value.toString();
      case 'object':
        break;
      default:
        return value;
    }
    if (value === null) return null;
    if (value instanceof Error) return { name: value.name, message: value.message };
    if (value instanceof Date) return JSON.parse(JSON.stringify(value)) ?? 'Invalid Date';
    if (seen.has(value)) return '[Circular]';
    const isArray = Array.isArray(value);
    const prototype = Object.getPrototypeOf(value) as object | null;
    if (!isArray && prototype !== Object.prototype && prototype !== null) {
      return `[${(value as object).constructor?.name ?? 'Object'}]`;
    }
    if (depth >= maxDepth) return '[Truncated]';
    seen.add(value); // ancestors only: a value shared by two branches is copied twice
    let out: unknown;
    if (isArray) {
      out = Array.from(value, (item) => read(() => item, depth + 1));
    } else {
      // `fromEntries` also keeps a key named `__proto__` as data.
      out = Object.fromEntries(
        Object.keys(value).map((key) => [
          key,
          sensitive(key)
            ? REDACTED
            : read(() => (value as Record<string, unknown>)[key], depth + 1),
        ]),
      );
    }
    seen.delete(value);
    return out;
  };

  // A class instance or an unreadable proxy becomes a text. The result is a record in each case.
  const out = read(() => context, 0);
  return typeof out === 'object' && out !== null && !Array.isArray(out)
    ? (out as Record<string, unknown>)
    : { value: out };
}
