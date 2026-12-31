/**
 * @fileoverview
 * @summary The Crypto feature: commands for encryption, tags, signatures and digests, backed by the Crypto processor.
 * @description
 * Each command sends one {@linkcode TCryptoRequest} to the processor `crypto`.
 * This runs in a shared worker when it can, so every tab of the origin uses one
 * key store. The state shows the host, the key source, and if the keys persist.
 *
 * ```text
 *   ctx.dependency('security/crypto').commands.encrypt(text)
 *     --> processor 'crypto': shared --> dedicated --> virtual (failover)
 *     <-- 'v1.<keyId>.<iv>.<ciphertext>'
 *   ```
 *
 * @example
 * Registering Crypto
 * ```ts
 * const transport = createTransport();
 * const kernel = new Kernel(
 *   [createSecurity(), createState({ storage: { domain: 'shop' } }), transport.subsystem],
 *   { router: transport.router },
 * );
 * ```
 *
 * @example
 * Encrypting a value
 * ```ts
 * const crypto = kernel.unit<ICryptoControl>('security/crypto').control!;
 * const token = await crypto.commands.encrypt('card ending 4242');
 * ```
 *
 * @author MathAid
 */

import {
  defineSubsystem,
  type ISubsystemDefinition,
  type IProcessorDef,
  type IUnitContext,
  withFeatures,
} from '@webkrnl/core';
import { IMPORTANCE, SCOPE, HOST_KIND, SUBSYSTEM_KIND } from '@webkrnl/core';

import {
  CRYPTO_ID,
  CRYPTO_KEYS_CHANGED,
  CRYPTO_PROCESSOR_ID,
  DEFAULT_DATABASE,
  KEY_PURPOSE,
  KEY_SOURCE_KIND,
} from './crypto.const';
import { openKeyChannel, startDedicatedCryptoWorker, startSharedCryptoWorker } from './crypto.io';
import type {
  ICryptoOptions,
  ICryptoData,
  ICryptoControl,
  ICryptoConfig,
  TCryptoRequest,
  ICryptoStatus,
  IKeyChannel,
  IKeysChanged,
  THashAlgorithm,
  TKeyPurpose,
} from './crypto.types';
import { createCryptoProcessor } from './processor/processor';

/**
 * @summary Creates the Crypto feature.
 *
 * @description
 * Returns the subsystem definition (id {@linkcode CRYPTO_ID}, featurized, Tab
 * scope, no required dependency). Its processor runs in a shared worker by
 * default, so all tabs share one key store. When the shared worker is not
 * available, it falls back to a dedicated worker, then to the main thread.
 *
 * @example
 * Example 1: The default
 * ```ts
 * createCrypto();
 * ```
 *
 * @example
 * Example 2: Keys injected by the server
 * ```ts
 * createCrypto({ keys: { kind: 'material', encrypt: window.__KEYS__.encrypt } });
 * ```
 *
 * @param {ICryptoOptions} [options] Key source, hosts and database.
 * @returns {ISubsystemDefinition<ICryptoData, ICryptoControl>} The subsystem.
 *
 * @public
 */
export function createCrypto(
  options: ICryptoOptions = {},
): ISubsystemDefinition<ICryptoData, ICryptoControl, keyof ICryptoData, typeof CRYPTO_ID> {
  const source = options.keys ?? { kind: KEY_SOURCE_KIND.DEVICE };
  const config: ICryptoConfig = { source, database: options.database };
  const processor: IProcessorDef<TCryptoRequest, unknown> = {
    id: CRYPTO_PROCESSOR_ID,
    job: 'sink',
    hosts: options.hosts ?? [HOST_KIND.SHARED, HOST_KIND.DEDICATED, HOST_KIND.VIRTUAL],
    config,
    load: async () => createCryptoProcessor({ indexedDB: options.indexedDB }),
    shared: () => startSharedCryptoWorker(options.database ?? DEFAULT_DATABASE),
    dedicated: startDedicatedCryptoWorker,
  };
  const readable = { readable: true } as const;
  /** The other tabs of the origin. In WebKit each tab has a key store of its own. */
  let channel: IKeyChannel | null = null;

  const call = <T>(ctx: IUnitContext<ICryptoData>, request: TCryptoRequest) =>
    ctx.processor<TCryptoRequest, unknown>(CRYPTO_PROCESSOR_ID).call(request) as Promise<T>;
  const refresh = async (ctx: IUnitContext<ICryptoData>) => {
    const status = await call<ICryptoStatus>(ctx, { op: 'status' });
    ctx.state.update((s) => {
      s.persistent = status.persistent;
      s.keys = status.keys;
      s.active = { ...status.active };
    });
  };
  const announce = (ctx: IUnitContext<ICryptoData>, payload: IKeysChanged) =>
    void ctx.port
      .send({ eventId: CRYPTO_KEYS_CHANGED, payload, importance: IMPORTANCE.HIGH })
      .catch((error: unknown) => ctx.report(error));

  return withFeatures(
    defineSubsystem({
      id: CRYPTO_ID,
      scope: SCOPE.TAB,
      kind: SUBSYSTEM_KIND.FEATURIZED,
      processors: [processor],
      state: {
        initial: {
          host: null,
          source: source.kind,
          persistent: false,
          keys: 0,
          active: null,
        } as ICryptoData,
        policy: {
          host: readable,
          source: readable,
          persistent: readable,
          keys: readable,
          active: readable,
        },
      },
      async init(ctx) {
        const handle = ctx.processor<TCryptoRequest, unknown>(CRYPTO_PROCESSOR_ID);
        const syncHost = () =>
          ctx.state.update((s) => void (s.host = handle.status.getSnapshot().host));
        const stop = handle.status.subscribe(syncHost);
        syncHost();
        await refresh(ctx);
        if (ctx.state.get().persistent) {
          // Another tab rotated or forgot the keys: use the keys of the database, and tell the units of this tab.
          channel = openKeyChannel(options.database ?? DEFAULT_DATABASE, (change) => {
            call(ctx, { op: 'reload' })
              .then(() => refresh(ctx))
              .then(() => announce(ctx, change))
              .catch((error: unknown) => ctx.report(error));
          });
        }
        return () => {
          stop();
          channel?.close();
          channel = null;
        };
      },
      control: (ctx) => {
        const run = <T>(request: TCryptoRequest) => call<T>(ctx, request);
        const changed = async (change: IKeysChanged) => {
          await refresh(ctx);
          channel?.post(change);
          announce(ctx, change);
        };
        return {
          commands: {
            encrypt: (data: string) => run<string>({ op: KEY_PURPOSE.ENCRYPT, data }),
            decrypt: (token: string) => run<string>({ op: 'decrypt', token }),
            hmac: (data: string) => run<string>({ op: KEY_PURPOSE.HMAC, data }),
            verifyHmac: (data: string, tag: string) =>
              run<boolean>({ op: 'verify-hmac', data, tag }),
            sign: (data: string) => run<string>({ op: KEY_PURPOSE.SIGN, data }),
            verify: (data: string, signature: string) =>
              run<boolean>({ op: 'verify', data, signature }),
            publicKey: () => run<JsonWebKey & { kid: string }>({ op: 'public-key' }),
            hash: (data: string, algorithm?: THashAlgorithm) =>
              run<string>({ op: 'hash', data, algorithm }),
            async rotate(purpose: TKeyPurpose) {
              const id = await run<string>({ op: 'rotate', purpose });
              await changed({ change: 'rotated', purpose, keyId: id });
              return id;
            },
            async forget() {
              await run<void>({ op: 'forget' });
              await changed({ change: 'forgotten', purpose: null, keyId: null });
            },
          },
          views: { state: ctx.state.readable },
        };
      },
    }),
    options.features,
  );
}
