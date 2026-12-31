/**
 * The iframe link of the hub client, with a stand-in for the document. The end-to-end
 * test checks it with real pages.
 */
import { describe, expect, it } from 'vitest';

import { HUB_TAG, HubUnavailableError, createWindowClient, iframeLink } from '../../src/hub';

const hubUrl = 'https://site.test/hub.html';
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A page whose hub iframes answer only when the test says so. */
function page() {
  const listeners = new Set<(event: MessageEvent) => void>();
  const frames: { removed: boolean; contentWindow: object; answer(): void }[] = [];
  const document = {
    body: { append() {} },
    createElement() {
      const contentWindow = { postMessage() {} };
      const frame = {
        removed: false,
        contentWindow,
        style: {},
        setAttribute() {},
        addEventListener() {},
        remove: () => void (frame.removed = true),
        answer() {
          const data = { [HUB_TAG]: 1, type: 'welcome', partitionId: 'p1' };
          for (const listener of [...listeners])
            listener({ source: contentWindow, origin: 'https://site.test', data } as never);
        },
      };
      frames.push(frame);
      return frame;
    },
  } as unknown as Document;
  const window = {
    addEventListener: (_: string, listener: (event: MessageEvent) => void) =>
      void listeners.add(listener),
    removeEventListener: (_: string, listener: (event: MessageEvent) => void) =>
      void listeners.delete(listener),
  } as unknown as Window;
  return { frames, link: iframeLink({ hubUrl, timeoutMs: 30, document, window }) };
}

describe('iframeLink', () => {
  it('ends with HubUnavailableError when the hub does not answer', async () => {
    const { frames, link } = page();
    await expect(link.open(() => {})).rejects.toBeInstanceOf(HubUnavailableError);
    expect(frames[0]!.removed).toBe(true);
  });

  it('a second open ends the first one, whose time limit does not close the new iframe', async () => {
    const { frames, link } = page();
    const first = expect(link.open(() => {})).rejects.toBeInstanceOf(HubUnavailableError);
    await pause(10);
    const second = link.open(() => {});
    await first;
    frames[1]!.answer();
    expect(await second).toEqual({ partitionId: 'p1' });
    await pause(40);
    expect(frames.map((frame) => frame.removed)).toEqual([true, false]);
    link.close();
  });
});

it('a client that connects again during a connection ends connected, with one iframe', async () => {
  const { frames, link } = page();
  const client = createWindowClient({
    hubUrl,
    origin: 'https://shop.site.test',
    link,
    cookies: { read: () => '', write: () => {} } as never,
    retry: { baseMs: 1 },
  });
  const first = client.connect().catch((error: unknown) => error);
  const second = client.connect();
  expect(await first).toBeInstanceOf(HubUnavailableError);
  frames[1]!.answer();
  await second;
  await pause(40);
  expect(client.status.getSnapshot().connection).toBe('connected');
  expect(frames).toHaveLength(2);
  client.close();
});
