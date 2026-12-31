/**
 * @fileoverview
 * @summary The Scope module: scope boundaries and the send rule, the Page-scope route source, and the Global-scope wire protocol.
 * @author MathAid
 */

export { SCOPE, SCOPES, WIRE_PROTOCOL_VERSION } from './scope.const';
export { ScopeViolationError, WireProtocolError } from './scope.error';
export { assertSendAllowed, reaches, WireEnvelopeSchema, isRelation } from './scope.schema';
export type {
  IMemoryRouteSource,
  IRouteSource,
  IRouteWindow,
  IWireIssue,
  IWireParseFailure,
  IWireParser,
  IWireParseSuccess,
  IWireVersion,
  THostLocation,
  THostNavigation,
  TRelation,
  TScope,
  TWireEnvelope,
  TWireParseResult,
} from './scope.types';
export {
  createBrowserRouteSource,
  createMemoryRouteSource,
  decodeWire,
  encodeWire,
} from './scope.utils';
