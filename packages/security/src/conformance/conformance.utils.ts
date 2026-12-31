/**
 * @fileoverview
 * @summary The helpers of the conformance rules of `@webkrnl/security`: boot Security with stand-ins for its neighbors.
 * @description
 * The rules check Security, so Storage, Network and the hub are small stand-ins here. The stand-ins keep the
 * ids and the commands that Auth, Consent and Crypto use.
 * @author MathAid
 */
import {
  createControlInterface,
  defineSubsystem,
  type IControlInterface,
  type ISubsystemDefinition,
} from '@webkrnl/core';
import { assertRule } from '@webkrnl/core/conformance';
import { createTestSubsystem, withTestPlatform } from '@webkrnl/core/testing';

import { AUTH_ID } from '../auth/auth.const';
import type { IAuthSession, INetworkLike } from '../auth/auth.types';
import { CONSENT_ID } from '../consent/consent.const';
import { CRYPTO_ID } from '../crypto/crypto.const';
import type { ICryptoOptions } from '../crypto/crypto.types';
import { createSecurity } from '../security';
import { SECURITY_ID } from '../security.const';

import { deleteKeyDatabase } from './conformance.io';
import type {
  IRunningSecurity,
  ISecurityConformanceOptions,
  ISecuritySetup,
  IServerRequest,
  TSessionEntries,
} from './conformance.types';

/** The parts of an interceptor of Network that Auth uses. */
type TInterceptor = Parameters<INetworkLike['commands']['intercept']>[0];

/**
 * @summary Returns the full id of a feature of Security, for example `security/auth`.
 * @internal
 */
export function fullId(id: string): string {
  return `${SECURITY_ID}/${id}`;
}

/** The stand-in for Storage: the collections of all boots with the same `entries` share their data. */
function testStorage(entries: TSessionEntries): ISubsystemDefinition {
  const storage = defineSubsystem({
    id: 'storage',
    scope: 'tab',
    kind: 'featurized',
    state: { initial: {} },
    control: (ctx) =>
      createControlInterface(ctx, {
        commands: {
          collection: ({ name, encrypt = false }: { name: string; encrypt?: boolean }) => ({
            get: async (key: string) => structuredClone(entries.get(`${name}:${key}`)?.value),
            set: async (key: string, value: IAuthSession) =>
              void entries.set(`${name}:${key}`, { value: structuredClone(value), encrypt }),
            delete: async (key: string) => void entries.delete(`${name}:${key}`),
          }),
        },
      }),
  }) as unknown as ISubsystemDefinition;
  return createTestSubsystem({ id: 'state', features: [storage] }) as ISubsystemDefinition;
}

/** The stand-in for Network: it runs the interceptors, asks `server`, and repeats a request one time. */
function testNetwork(server: NonNullable<ISecuritySetup['server']>): ISubsystemDefinition {
  const interceptors = new Set<TInterceptor>();
  let count = 0;
  const send = async (config: { url: string; headers?: Readonly<Record<string, string>> }) => {
    const id = `request-${++count}`;
    for (let round = 0; ; round++) {
      let request: IServerRequest = { id, url: config.url, headers: { ...config.headers } };
      for (const { request: change } of interceptors) request = change?.(request) ?? request;
      const response = server(request);
      let again = false;
      for (const { response: check } of interceptors) {
        if ((await check?.(response, request)) === 'retry') again = true;
      }
      if (!again || round > 0) return response;
    }
  };
  const network = defineSubsystem({
    id: 'network',
    scope: 'tab',
    kind: 'featurized',
    state: { initial: {} },
    control: (ctx) =>
      createControlInterface(ctx, {
        commands: {
          request: send,
          intercept(interceptor: TInterceptor) {
            interceptors.add(interceptor);
            return () => void interceptors.delete(interceptor);
          },
        },
      }),
  }) as unknown as ISubsystemDefinition;
  return createTestSubsystem({ id: 'transport', features: [network] }) as ISubsystemDefinition;
}

/** The control of the stand-in for another tab. */
type TOtherTabControl = IControlInterface & {
  readonly commands: { send(eventId: string, payload: unknown): Promise<void> };
};

/** The stand-in for another tab: it sends the packets that the hub brings from that tab. */
function otherTab(): ISubsystemDefinition {
  return defineSubsystem({
    id: 'other-tab',
    scope: 'window',
    kind: 'featurized',
    state: { initial: {} },
    control: (ctx) =>
      createControlInterface(ctx, {
        commands: {
          send: (eventId: string, payload: unknown) => ctx.port.send({ eventId, payload }),
        },
      }),
  }) as unknown as ISubsystemDefinition;
}

/**
 * @summary Boots Security with the features of `setup`, runs `body`, and stops the platform.
 * @returns {Promise<T>} The result of `body`.
 * @internal
 */
export function withSecurity<T>(
  setup: ISecuritySetup,
  body: (security: IRunningSecurity) => T | Promise<T>,
): Promise<T> {
  const security = createSecurity({
    auth: (setup.auth as never) ?? false,
    consent: setup.consent ?? false,
    crypto: setup.crypto ?? false,
  }) as unknown as ISubsystemDefinition;
  const units = [
    security,
    otherTab(),
    ...(setup.entries ? [testStorage(setup.entries)] : []),
    ...(setup.server ? [testNetwork(setup.server)] : []),
  ];
  return withTestPlatform(units, { persistence: setup.persistence }, (platform) => {
    const control = <C extends IControlInterface>(id: string): C => {
      const found = platform.unit<C>(id).control;
      assertRule(
        found !== undefined,
        `${id} has no control. Its status is ${platform.status(id)}.`,
      );
      return found;
    };
    return body({
      platform,
      get auth() {
        return control<IRunningSecurity['auth']>(fullId(AUTH_ID));
      },
      get consent() {
        return control<IRunningSecurity['consent']>(fullId(CONSENT_ID));
      },
      get crypto() {
        return control<IRunningSecurity['crypto']>(fullId(CRYPTO_ID));
      },
      request: async (url) =>
        (await control<INetworkLike>('transport/network').commands.request({ url })).status,
      async fromOtherTab(eventId, payload) {
        await control<TOtherTabControl>('other-tab').commands.send(eventId, payload);
        await platform.settle();
      },
      sent: (eventId) => platform.routed.filter((envelope) => envelope.eventId === eventId),
      errorsOf: (unitId) =>
        platform.errors.filter((entry) => entry.unitId === unitId).map((entry) => entry.error),
    });
  });
}

/**
 * @summary Gives `body` the options of a Crypto with a key database of its own, and deletes the database after it.
 * @description A rule boots Security one or more times with these options, so the keys survive between two boots.
 * @internal
 */
export async function withKeyDatabase<T>(
  options: ISecurityConformanceOptions,
  body: (crypto: ICryptoOptions & { readonly database: string }) => T | Promise<T>,
): Promise<T> {
  const database = `webkrnl-conformance-keys-${crypto.randomUUID()}`;
  try {
    return await body({ database, hosts: options.crypto?.hosts ?? ['virtual'] });
  } finally {
    await deleteKeyDatabase(database);
  }
}
