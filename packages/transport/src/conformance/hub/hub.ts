/**
 * @fileoverview
 * @summary The conformance rules of the hub, the Window transport: `TRN-20` to `TRN-24`.
 * @description The text, the source and the procedure of each rule are in `docs/CONFORMANCE.md`.
 * @author MathAid
 */
import {
  assertSame,
  waitUntil,
  assertThrows,
  type IConformanceRule,
} from '@webkrnl/core/conformance';

import { HubConfigError } from '../../hub/hub.error';
import { renderHubPage } from '../../hub/page/page';
import { originAllowed } from '../../hub/shared/shared';
import { CONFORMANCE_ORIGIN } from '../conformance.const';
import type { ITestHub } from '../conformance.types';
import { remoteBroadcast, testHub, testUnit, withTransport } from '../conformance.utils';

/** The setup of a tab: its link to the hub, and a unit that writes down the event `news`. */
function tab(hub: ITestHub) {
  const got: unknown[] = [];
  const inbox = testUnit('inbox', {
    subscribes: ['news'],
    receive: (packet) => void got.push(packet.take()),
  });
  const setup = {
    units: [inbox],
    senderScope: 'window',
    hub: { link: hub.link(), origin: CONFORMANCE_ORIGIN, heartbeatMs: 5, retry: { baseMs: 1 } },
  } as const;
  return { got, setup };
}

/**
 * @summary Returns the rules of the hub, in the order of `docs/CONFORMANCE.md`.
 * @returns {readonly IConformanceRule[]} The rules.
 * @internal
 */
export function hubRules(): readonly IConformanceRule[] {
  return [
    {
      id: 'TRN-20',
      level: 'must',
      title:
        'A Window broadcast reaches the subscribers of every tab one time, and does not come back to its own tab.',
      run: () => {
        const hub = testHub();
        const [one, two] = [tab(hub), tab(hub)];
        return withTransport(one.setup, (first) =>
          withTransport(two.setup, async (second) => {
            await waitUntil(
              () =>
                [first, second].every(
                  (t) => t.hub.views.state.getSnapshot().connection === 'connected',
                ),
              'The connection of both tabs',
            );
            await first.port.send({ eventId: 'news', payload: 'one' });
            await waitUntil(() => two.got.length > 0, 'The broadcast in the other tab');
            hub.receive(hub.published[0]); // the hub delivers it again, to both tabs
            await second.port.send({ eventId: 'news', payload: 'two' });
            await waitUntil(() => one.got.length > 1, 'The broadcast of the other tab');
            assertSame(one.got, ['one', 'two'], 'The broadcasts in the first tab');
            assertSame(two.got, ['one', 'two'], 'The broadcasts in the second tab');
            assertSame(hub.published.length, 2, 'The envelopes that went through the hub');
          }),
        );
      },
    },
    {
      id: 'TRN-21',
      level: 'must',
      title:
        'Only Window broadcasts go through the hub. A request and a Tab broadcast never leave the tab, and never come in.',
      run: () => {
        const hub = testHub();
        const { got, setup } = tab(hub);
        const local = testUnit('local', {
          init: (ctx) =>
            void ctx.port.send({ eventId: 'news', payload: 'tab' }).catch(() => undefined),
        });
        return withTransport({ ...setup, units: [...setup.units, local] }, async (transport) => {
          await waitUntil(() => got.length > 0, 'The Tab broadcast in its own tab');
          await transport.port.send({ eventId: 'direct', payload: 'request', target: 'inbox' });
          const request = remoteBroadcast('news', 'a request of another tab');
          hub.receive({ ...request, metadata: { ...request.metadata, target: 'inbox' } });
          hub.receive(remoteBroadcast('news', 'a Tab broadcast of another tab', 'tab'));
          hub.receive({ eventId: 'news' });
          hub.receive(remoteBroadcast('news', 'window'));
          await waitUntil(() => got.includes('window'), 'The Window broadcast of another tab');
          assertSame(got, ['tab', 'request', 'window'], 'The packets of the unit');
          assertSame(hub.published, [], 'The envelopes that left the tab');
        });
      },
    },
    {
      id: 'TRN-22',
      level: 'must',
      title:
        'While the hub does not answer, broadcasts wait. After the connection they go out in their order.',
      run: () => {
        const hub = testHub();
        hub.faults.answers = false;
        const { setup } = tab(hub);
        return withTransport(setup, async (transport) => {
          for (const payload of ['a', 'b']) await transport.port.send({ eventId: 'news', payload });
          await waitUntil(() => hub.opened > 1, 'A second try to connect');
          assertSame(hub.published, [], 'The envelopes before the connection');
          hub.faults.answers = true;
          await waitUntil(() => hub.published.length > 1, 'The envelopes that waited');
          assertSame(
            hub.published.map((envelope) => envelope.payload),
            ['a', 'b'],
            'The envelopes after the connection',
          );
        });
      },
    },
    {
      id: 'TRN-23',
      level: 'must',
      title: 'When the hub stops to answer the pings, the tab connects again by itself.',
      run: () => {
        const hub = testHub();
        const { got, setup } = tab(hub);
        return withTransport(setup, async (transport) => {
          const connection = () => transport.hub.views.state.getSnapshot().connection;
          await waitUntil(() => connection() === 'connected', 'The first connection');
          hub.faults.answers = false;
          await waitUntil(() => connection() !== 'connected', 'The end of the connection');
          hub.faults.answers = true;
          await waitUntil(() => connection() === 'connected', 'The next connection');
          hub.receive(remoteBroadcast('news', 'again'));
          await waitUntil(() => got.length > 0, 'A broadcast after the next connection');
          assertSame(got, ['again'], 'The broadcasts');
        });
      },
    },
    {
      id: 'TRN-24',
      level: 'must',
      title:
        'The hub page lets in only the allowed origins, and its policy allows only its own script and these parents.',
      run: async () => {
        const allowedOrigins = ['https://site.test', 'https://*.site.test'];
        const origins = {
          'https://site.test': true,
          'https://shop.site.test': true,
          'http://shop.site.test': false,
          'https://site.test.evil.test': false,
          'https://evilsite.test': false,
          'https://shop.site.test:8443': false,
          null: false,
        };
        assertSame(
          Object.keys(origins).map((origin) => originAllowed(origin, allowedOrigins)),
          Object.values(origins),
          'The answers for the origins',
        );
        const page = await renderHubPage({ allowedOrigins });
        assertSame(
          page.csp,
          `default-src 'none'; script-src ${page.scriptHash}; frame-ancestors ${allowedOrigins.join(' ')}`,
          'The policy',
        );
        const script = page.html.slice(
          page.html.indexOf('<script>') + 8,
          page.html.indexOf('</script>'),
        );
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(script));
        const hash = btoa(String.fromCharCode(...new Uint8Array(digest)));
        assertSame(page.scriptHash, `'sha256-${hash}'`, 'The hash of the script');
        for (const wrong of [
          [],
          ['*'],
          ['https://*'],
          ["https://a.test; script-src 'unsafe-inline'"],
        ])
          await assertThrows(
            () => renderHubPage({ allowedOrigins: wrong }),
            HubConfigError,
            `A page for ${JSON.stringify(wrong)}`,
          );
      },
    },
  ];
}
