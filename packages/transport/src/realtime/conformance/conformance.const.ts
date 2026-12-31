/**
 * @fileoverview
 * @summary The ids of the rules for a realtime server: `TRN-42` to `TRN-48`.
 * @description The text, the source and the procedure of each rule are in `docs/CONFORMANCE.md`.
 * @author MathAid
 */

/**
 * @summary The id and the level of each rule of `runConformance`, by its short name.
 * @internal
 */
export const WIRE_RULES = Object.freeze({
  ping: { id: 'TRN-42', level: 'must' },
  ack: { id: 'TRN-43', level: 'must' },
  forward: { id: 'TRN-44', level: 'must' },
  window: { id: 'TRN-45', level: 'must' },
  refuse: { id: 'TRN-46', level: 'must' },
  'http-publish': { id: 'TRN-47', level: 'must' },
  'http-poll': { id: 'TRN-48', level: 'must' },
} as const);
