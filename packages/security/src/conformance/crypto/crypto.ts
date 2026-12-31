/**
 * @fileoverview
 * @summary The conformance rules of Crypto: `SEC-01` to `SEC-13`.
 * @description The text, the source and the procedure of each rule are in `docs/CONFORMANCE.md`.
 * @author MathAid
 */
import {
  assertRule,
  assertSame,
  assertThrows,
  waitUntil,
  type IConformanceRule,
} from '@webkrnl/core/conformance';

import { CRYPTO_ID, CRYPTO_KEYS_CHANGED } from '../../crypto/crypto.const';
import type {
  ICryptoControl,
  IKeyMaterial,
  IKeysChanged,
  TKeySource,
} from '../../crypto/crypto.types';
import { fromBase64Url, toBase64Url, utf8 } from '../../crypto/encoding/encoding';
import { needBroadcastChannel, needKeyDatabase, readKeyDatabase } from '../conformance.io';
import type { IRunningSecurity, ISecurityConformanceOptions } from '../conformance.types';
import { fullId, withKeyDatabase, withSecurity } from '../conformance.utils';

/** Key material of 32 equal bytes. */
const material = (byte: number) => toBase64Url(new Uint8Array(32).fill(byte));

/** The ids of the active keys, from the view. */
const activeKeys = ({ views }: ICryptoControl) => views.state.getSnapshot().active;

/** Changes one bit of the last part of a token, which is base64url. */
const damaged = (token: string) => {
  const at = token.lastIndexOf('.') + 1;
  const bytes = fromBase64Url(token.slice(at));
  bytes[0]! ^= 1;
  return token.slice(0, at) + toBase64Url(bytes);
};

/** The payloads of `crypto:keys-changed`, in order. */
const keyChanges = (security: IRunningSecurity) =>
  security.sent(CRYPTO_KEYS_CHANGED).map((envelope) => envelope.payload);

/**
 * @summary Returns the rules of Crypto, in the order of `docs/CONFORMANCE.md`.
 * @param {ISecurityConformanceOptions} options The hosts of Crypto.
 * @returns {readonly IConformanceRule[]} The rules.
 * @internal
 */
export function cryptoRules(options: ISecurityConformanceOptions): readonly IConformanceRule[] {
  /** Boots Crypto one time with a key database of its own. */
  const once = <T>(body: (security: IRunningSecurity) => T | Promise<T>) =>
    withKeyDatabase(options, (crypto) => withSecurity({ crypto }, body));
  return [
    {
      id: 'SEC-01',
      level: 'must',
      title:
        'decrypt gives back the text of encrypt. Two tokens of the same text are different, and each one names its key.',
      run: () =>
        once(async ({ crypto }) => {
          const text = 'Ünïcode 🔑 text';
          const [one, two] = [
            await crypto.commands.encrypt(text),
            await crypto.commands.encrypt(text),
          ];
          assertRule(one !== two, 'Two tokens of the same text are equal.');
          assertRule(!one.includes(text), 'The token has the text.');
          assertSame(await crypto.commands.decrypt(one), text, 'The text of the first token');
          assertSame(await crypto.commands.decrypt(two), text, 'The text of the second token');
          assertSame(
            one.split('.').slice(0, 2),
            ['v1', activeKeys(crypto)?.encrypt],
            'The version and the key id of the token',
          );
        }),
    },
    {
      id: 'SEC-02',
      level: 'must',
      title: 'A changed token, a token of an unknown key and another text do not decrypt.',
      run: () =>
        once(async ({ crypto }) => {
          const token = await crypto.commands.encrypt('secret');
          const [version, , ...rest] = token.split('.');
          await assertThrows(
            () => crypto.commands.decrypt(damaged(token)),
            Error,
            'A changed token',
          );
          await assertThrows(
            () => crypto.commands.decrypt([version, '0000000000000000', ...rest].join('.')),
            Error,
            'A token of an unknown key',
          );
          await assertThrows(() => crypto.commands.decrypt('secret'), Error, 'A plain text');
        }),
    },
    {
      id: 'SEC-03',
      level: 'must',
      title: 'verifyHmac is true only for the data and the tag that belong together.',
      run: () =>
        once(async ({ crypto: { commands } }) => {
          const tag = await commands.hmac('order 42');
          assertSame(
            [
              await commands.verifyHmac('order 42', tag),
              await commands.verifyHmac('order 43', tag),
              await commands.verifyHmac('order 42', damaged(tag)),
              await commands.verifyHmac('order 42', 'no tag'),
            ],
            [true, false, false, false],
            'The answers for the tag, other data, a changed tag and a wrong tag',
          );
        }),
    },
    {
      id: 'SEC-04',
      level: 'must',
      title:
        'A signature verifies only for its data, with verify and with the exported public key outside the platform.',
      run: () =>
        once(async ({ crypto: { commands } }) => {
          const signature = await commands.sign('receipt');
          assertSame(
            [
              await commands.verify('receipt', signature),
              await commands.verify('invoice', signature),
              await commands.verify('receipt', damaged(signature)),
            ],
            [true, false, false],
            'The answers for the signature, other data and a changed signature',
          );
          const { kid, ...jwk } = await commands.publicKey();
          const key = await crypto.subtle.importKey(
            'jwk',
            jwk,
            { name: 'ECDSA', namedCurve: 'P-256' },
            true,
            ['verify'],
          );
          const [id, value] = signature.split('.');
          assertSame(id, kid, 'The key id of the signature');
          assertSame(
            await crypto.subtle.verify(
              { name: 'ECDSA', hash: 'SHA-256' },
              key,
              fromBase64Url(value!),
              utf8('receipt'),
            ),
            true,
            'The answer of WebCrypto with the public key',
          );
        }),
    },
    {
      id: 'SEC-05',
      level: 'must',
      title: 'hash gives the standard digest in hexadecimal, with SHA-256 as the default.',
      run: () =>
        once(async ({ crypto: { commands } }) => {
          // The test vector "abc" of FIPS 180-4.
          const sha256 = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
          assertSame(await commands.hash('abc'), sha256, 'The default digest');
          assertSame(await commands.hash('abc', 'SHA-256'), sha256, 'The SHA-256 digest');
          assertSame(
            await commands.hash('abc', 'SHA-384'),
            'cb00753f45a35e8bb5a03d699ac65007272c32ab0eded1631a8b605a43ff5bed8086072ba1e7cc2358baeca134c825a7',
            'The SHA-384 digest',
          );
          assertSame(
            await commands.hash('abc', 'SHA-512'),
            'ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f',
            'The SHA-512 digest',
          );
        }),
    },
    {
      id: 'SEC-06',
      level: 'must',
      title:
        'No secret key can be exported: the stored keys are not extractable, and the public key has no private part.',
      run: () => {
        needKeyDatabase();
        return withKeyDatabase(options, (crypto) =>
          withSecurity({ crypto }, async (security) => {
            const records = await readKeyDatabase(crypto.database);
            assertRule(records.length >= 3, `The key database has ${records.length} keys.`);
            assertSame(
              records.filter((record) => record.key.extractable).map((record) => record.purpose),
              [],
              'The list of extractable keys',
            );
            assertSame(
              'd' in (await security.crypto.commands.publicKey()),
              false,
              'The private part',
            );
          }),
        );
      },
    },
    {
      id: 'SEC-07',
      level: 'must',
      title:
        'rotate makes a new active key and broadcasts crypto:keys-changed. The old tokens, tags and signatures stay valid.',
      run: () =>
        once(async (security) => {
          const { commands } = security.crypto;
          const token = await commands.encrypt('old');
          const tag = await commands.hmac('old');
          const signature = await commands.sign('old');
          const before = activeKeys(security.crypto)!;
          const ids: string[] = [];
          for (const purpose of ['encrypt', 'hmac', 'sign'] as const) {
            const id = await commands.rotate(purpose);
            ids.push(id);
            assertRule(id !== before[purpose], `The ${purpose} key did not change.`);
            assertSame(activeKeys(security.crypto)?.[purpose], id, `The active ${purpose} key`);
          }
          assertSame(
            keyChanges(security),
            [
              { change: 'rotated', purpose: 'encrypt', keyId: ids[0] },
              { change: 'rotated', purpose: 'hmac', keyId: ids[1] },
              { change: 'rotated', purpose: 'sign', keyId: ids[2] },
            ],
            'The list of broadcasts',
          );
          assertSame(
            (await commands.encrypt('new')).split('.')[1],
            ids[0],
            'The key of a new token',
          );
          assertSame(await commands.decrypt(token), 'old', 'The text of the old token');
          assertSame(await commands.verifyHmac('old', tag), true, 'The answer for the old tag');
          assertSame(
            await commands.verify('old', signature),
            true,
            'The answer for the old signature',
          );
        }),
    },
    {
      id: 'SEC-08',
      level: 'must',
      title:
        'After forget nobody reads the old data again, also not after a restart. Crypto makes new keys and broadcasts crypto:keys-changed.',
      run: () =>
        withKeyDatabase(options, async (crypto) => {
          const token = await withSecurity({ crypto }, async (security) => {
            const { commands } = security.crypto;
            const old = await commands.encrypt('secret');
            await commands.rotate('encrypt');
            await commands.forget();
            await assertThrows(() => commands.decrypt(old), Error, 'The old token');
            assertSame(
              keyChanges(security).at(-1),
              { change: 'forgotten', purpose: null, keyId: null },
              'The last broadcast',
            );
            assertSame(
              await commands.decrypt(await commands.encrypt('new')),
              'new',
              'The new text',
            );
            return old;
          });
          await withSecurity({ crypto }, (security) =>
            assertThrows(
              () => security.crypto.commands.decrypt(token),
              Error,
              'The old token after the restart',
            ),
          );
        }),
    },
    {
      id: 'SEC-09',
      level: 'must',
      title: 'With IndexedDB, the keys come back after a restart, the rotated ones included.',
      run: () => {
        needKeyDatabase();
        return withKeyDatabase(options, async (crypto) => {
          const [tokens, keys] = await withSecurity({ crypto }, async (security) => {
            assertSame(
              security.crypto.views.state.getSnapshot().persistent,
              true,
              'The value of persistent',
            );
            const first = await security.crypto.commands.encrypt('first');
            await security.crypto.commands.rotate('encrypt');
            const second = await security.crypto.commands.encrypt('second');
            return [[first, second], activeKeys(security.crypto)] as const;
          });
          await withSecurity({ crypto }, async (security) => {
            assertSame(activeKeys(security.crypto), keys, 'The active keys after the restart');
            assertSame(
              [
                await security.crypto.commands.decrypt(tokens[0]),
                await security.crypto.commands.decrypt(tokens[1]),
              ],
              ['first', 'second'],
              'The texts after the restart',
            );
          });
        });
      },
    },
    {
      id: 'SEC-10',
      level: 'must',
      title:
        'The same key material gives the same keys on each device, and previousEncrypt reads the data of an older key.',
      async run() {
        const device = <T>(keys: IKeyMaterial, body: (crypto: ICryptoControl) => Promise<T>) =>
          withKeyDatabase(options, (crypto) =>
            withSecurity(
              { crypto: { ...crypto, keys: { kind: 'material', ...keys } } },
              (security) => body(security.crypto),
            ),
          );
        const keys = { encrypt: material(1), hmac: material(2) };
        const first = await device(keys, async (crypto) => ({
          token: await crypto.commands.encrypt('shared'),
          tag: await crypto.commands.hmac('shared'),
          active: activeKeys(crypto)!,
        }));
        await device(keys, async (crypto) => {
          assertSame(await crypto.commands.decrypt(first.token), 'shared', 'The text');
          assertSame(await crypto.commands.verifyHmac('shared', first.tag), true, 'The tag');
          const { encrypt, hmac } = activeKeys(crypto)!;
          assertSame([encrypt, hmac], [first.active.encrypt, first.active.hmac], 'The key ids');
        });
        const next = { encrypt: material(3), hmac: keys.hmac, previousEncrypt: [keys.encrypt] };
        await device(next, async (crypto) => {
          assertSame(
            await crypto.commands.decrypt(first.token),
            'shared',
            'The text of the older key',
          );
          assertRule(
            activeKeys(crypto)!.encrypt !== first.active.encrypt,
            'The older key is the active key.',
          );
        });
      },
    },
    {
      id: 'SEC-11',
      level: 'must',
      title: 'Crypto does not start with an encryption key that is not 32 bytes.',
      run: () => {
        const keys: TKeySource = { kind: 'material', encrypt: toBase64Url(new Uint8Array(16)) };
        return withKeyDatabase(options, (crypto) =>
          withSecurity({ crypto: { ...crypto, keys } }, ({ platform, errorsOf }) => {
            assertSame(platform.status(fullId(CRYPTO_ID)), 'FAILED', 'The status of Crypto');
            assertRule(
              errorsOf(fullId(CRYPTO_ID)).some((error) =>
                String((error as Error).cause).includes('must be 32 bytes'),
              ),
              'Crypto did not report the wrong length of the key.',
            );
          }),
        );
      },
    },
    {
      id: 'SEC-12',
      level: 'must',
      title: 'With the source fetch, Crypto gets its key material from the URL at the start.',
      run: () => {
        const keys = { encrypt: material(1), hmac: material(2) };
        const ids = (source: TKeySource) =>
          withKeyDatabase(options, (crypto) =>
            withSecurity({ crypto: { ...crypto, keys: source } }, (security) => {
              const { encrypt, hmac } = activeKeys(security.crypto)!;
              return [encrypt, hmac];
            }),
          );
        const url = `data:application/json,${encodeURIComponent(JSON.stringify(keys))}`;
        return Promise.all([ids({ kind: 'fetch', url }), ids({ kind: 'material', ...keys })]).then(
          ([fetched, given]) => assertSame(fetched, given, 'The list of key ids'),
        );
      },
    },
    {
      id: 'SEC-13',
      level: 'must',
      title:
        'What one tab rotates or forgets, the other tabs follow, and a forgotten key never comes back.',
      run: () => {
        needKeyDatabase();
        needBroadcastChannel();
        return withKeyDatabase(options, async (crypto) => {
          const old = await withSecurity({ crypto }, (first) =>
            withSecurity({ crypto }, async (second) => {
              const [one, two] = [first.crypto, second.crypto];
              const token = await one.commands.encrypt('old');
              await one.commands.rotate('encrypt');
              const fresh = await one.commands.encrypt('fresh');
              assertSame(await two.commands.decrypt(fresh), 'fresh', 'The text of the rotated key');
              await one.commands.forget();
              // The broadcast comes last: the keys of the second tab are current before it.
              await waitUntil(
                () =>
                  keyChanges(second).some(
                    (change) => (change as IKeysChanged).change === 'forgotten',
                  ),
                'The broadcast crypto:keys-changed of the second tab',
              );
              assertSame(activeKeys(two), activeKeys(one), 'The active keys of the second tab');
              await assertThrows(
                () => two.commands.decrypt(token),
                Error,
                'The old token in the second tab',
              );
              await two.commands.rotate('hmac');
              return token;
            }),
          );
          await withSecurity({ crypto }, (security) =>
            assertThrows(
              () => security.crypto.commands.decrypt(old),
              Error,
              'The old token after the restart',
            ),
          );
        });
      },
    },
  ];
}
