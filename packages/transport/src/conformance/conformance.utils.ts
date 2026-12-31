/**
 * @fileoverview
 * @summary The helpers of the conformance rules of `@webkrnl/transport`: boot Transport with stand-ins for its neighbors.
 * @description
 * The rules check Transport, so Device, Storage, the hub page and the server are small stand-ins here. They
 * keep the ids and the commands that the features of Transport use.
 * @author MathAid
 */
import {
  after,
  createControlInterface,
  createEnvelope,
  defineSubsystem,
  Kernel,
  NO_CONTROL,
  type IControlInterface,
  type IPacketEnvelope,
  type IPacketPort,
  type ISubsystemDefinition,
  type TImportance,
  type TScope,
} from '@webkrnl/core';
import { assertRule } from '@webkrnl/core/conformance';
import { createTestSubsystem } from '@webkrnl/core/testing';

import { WINDOW_TRANSPORT_ID } from '../hub/hub.const';
import { HubUnavailableError } from '../hub/hub.error';
import { NETWORK_ID } from '../network/network.const';
import { NOTIFICATION_ID } from '../notification/notification.const';
import { QUEUE_ID } from '../queue/queue.const';
import { REALTIME_ID } from '../realtime/realtime.const';
import type { IFrame, ISocketLike } from '../realtime/realtime.types';
import { createTransport } from '../transport';
import { TRANSPORT_ID } from '../transport.const';

import { SENDER_ID } from './conformance.const';
import type {
  IRunningTransport,
  ITestDevice,
  ITestHub,
  ITestServer,
  ITransportSetup,
  TTestEntries,
} from './conformance.types';

/**
 * @summary Returns a unit for a rule. Without `receive` it only sends.
 * @internal
 */
export function testUnit(
  id: string,
  extra: Partial<ISubsystemDefinition> = {},
): ISubsystemDefinition {
  return {
    id,
    scope: 'tab',
    kind: 'featurized',
    state: { initial: {} },
    control: () => NO_CONTROL,
    ...extra,
  } as ISubsystemDefinition;
}

/**
 * @summary Boots Transport with `setup`, runs `body`, and stops the kernel.
 * @returns {Promise<T>} The result of `body`.
 * @internal
 */
export async function withTransport<T>(
  setup: ITransportSetup,
  body: (transport: IRunningTransport) => T | Promise<T>,
): Promise<T> {
  const { units = [], senderScope = 'tab', now, ...options } = setup;
  const transport = createTransport({ network: false, ...options });
  let port: IPacketPort | undefined;
  const sender = testUnit(SENDER_ID, {
    scope: senderScope,
    init: (ctx) => void (port = ctx.port),
  });
  const kernel = new Kernel(
    [transport.subsystem as unknown as ISubsystemDefinition, sender, ...units],
    { router: transport.router, now, onError: () => {} },
  );
  const control = <C extends IControlInterface>(id: string): C => {
    const found = kernel.unit<C>(`${TRANSPORT_ID}/${id}`).control;
    assertRule(found !== undefined, `${TRANSPORT_ID}/${id} has no control.`);
    return found;
  };
  await kernel.start();
  try {
    return await body({
      kernel,
      port: port!,
      get queue() {
        return control<IRunningTransport['queue']>(QUEUE_ID);
      },
      get notification() {
        return control<IRunningTransport['notification']>(NOTIFICATION_ID);
      },
      get hub() {
        return control<IRunningTransport['hub']>(WINDOW_TRANSPORT_ID);
      },
      get network() {
        return control<IRunningTransport['network']>(NETWORK_ID);
      },
      get realtime() {
        return control<IRunningTransport['realtime']>(REALTIME_ID);
      },
    });
  } finally {
    await kernel.stop();
  }
}

/**
 * @summary Returns the same promise. When the rule fails before it waits for it, its error stays silent.
 * @internal
 */
export function handled<T>(work: Promise<T>): Promise<T> {
  work.catch(() => undefined);
  return work;
}

/**
 * @summary Returns a promise that a rule opens, for work that must wait.
 * @internal
 */
export function gate(): { readonly opened: Promise<void>; open(): void } {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { opened, open: () => open() };
}

/**
 * @summary Returns a broadcast of another tab or another device.
 * @internal
 */
export function remoteBroadcast(
  eventId: string,
  payload: unknown,
  scope: TScope = 'window',
): IPacketEnvelope {
  return createEnvelope({ eventId, payload }, { source: 'another-tab', scope });
}

/**
 * @summary Returns the subsystem `state` with the stand-ins for Device and Storage.
 * @internal
 */
export function testState(features: {
  readonly online?: boolean;
  readonly entries?: TTestEntries;
}): ITestDevice {
  const begun: string[] = [];
  const ended: string[] = [];
  const refused = new Set<TImportance>();
  let online: ((value: boolean) => void) | undefined;
  const device = defineSubsystem({
    id: 'device',
    scope: 'tab',
    kind: 'featurized',
    state: {
      initial: { online: features.online ?? true },
      policy: { online: { readable: true } },
    },
    init: (ctx) =>
      void (online = (value) => ctx.state.update((state) => void (state.online = value))),
    control: (ctx) =>
      createControlInterface(ctx, {
        commands: {
          canAccept: (importance: TImportance) => !refused.has(importance),
          beginWork({ id }: { readonly id: string }) {
            begun.push(id);
            return true;
          },
          endWork: (id: string) => void ended.push(id),
        },
      }),
  }) as unknown as ISubsystemDefinition;
  const { entries } = features;
  const storage = entries && testStorage(entries);
  return {
    unit: createTestSubsystem({
      id: 'state',
      features: storage ? [device, storage] : [device],
    }) as unknown as ISubsystemDefinition,
    begun,
    ended,
    setOnline: (value) => online?.(value),
    refuse: (importance) => void refused.add(importance),
  };
}

/** The stand-in for Storage: a collection is the part of `entries` whose keys start with its name. */
function testStorage(entries: TTestEntries): ISubsystemDefinition {
  const collection = ({ name }: { readonly name: string }) => {
    const prefix = `${name}:`;
    const keys = async () =>
      [...entries.keys()]
        .filter((key) => key.startsWith(prefix))
        .map((key) => key.slice(prefix.length));
    return {
      keys,
      get: async (key: string) => structuredClone(entries.get(prefix + key)),
      set: async (key: string, value: unknown) =>
        void entries.set(prefix + key, structuredClone(value)),
      delete: async (key: string) => void entries.delete(prefix + key),
      entries: async () =>
        (await keys()).map((key) => ({ key, value: structuredClone(entries.get(prefix + key)) })),
      clear: async () => {
        for (const key of await keys()) entries.delete(prefix + key);
      },
    };
  };
  return defineSubsystem({
    id: 'storage',
    scope: 'tab',
    kind: 'featurized',
    state: { initial: {} },
    control: (ctx) => createControlInterface(ctx, { commands: { collection } }),
  }) as unknown as ISubsystemDefinition;
}

/**
 * @summary Returns a stand-in for the hub. An envelope of one tab goes to every other tab.
 * @internal
 */
export function testHub(): ITestHub {
  const tabs = new Map<object, (envelope: unknown) => void>();
  const published: IPacketEnvelope[] = [];
  const faults = { answers: true };
  let opened = 0;
  /**
   * @summary Answers a tab, as the hub page does.
   * @throws {HubUnavailableError} When a rule set `answers` to `false`.
   */
  const answer = async () => {
    if (!faults.answers) throw new HubUnavailableError('The hub does not answer.');
  };
  return {
    published,
    faults,
    get opened() {
      return opened;
    },
    receive(envelope) {
      for (const deliver of [...tabs.values()]) deliver(envelope);
    },
    link() {
      const tab = {};
      return {
        async open(onEnvelope) {
          opened += 1;
          await answer();
          tabs.set(tab, onEnvelope);
          return { partitionId: null };
        },
        publish(envelope) {
          published.push(envelope);
          for (const [other, deliver] of [...tabs])
            if (other !== tab) deliver(structuredClone(envelope));
        },
        ping: answer,
        close: () => void tabs.delete(tab),
      };
    },
  };
}

/** The id of the envelope in a frame, when the data is an envelope. */
const messageIdOf = (data: unknown) =>
  (data as { readonly metadata?: { readonly messageId?: string } } | null)?.metadata?.messageId;

/**
 * @summary Returns a stand-in for the realtime server: a socket side and an HTTP side.
 * @internal
 */
export function testServer(): ITestServer {
  const received: IFrame[] = [];
  const faults = { accept: true, pongs: true, acks: true, copies: 1 };
  const clients = new Map<ISocketLike, { topics: Set<string>; deliver(frame: IFrame): void }>();
  const log: { readonly channel: string; readonly envelope: unknown }[] = [];
  let sockets = 0;

  const forward = (topic: string, data: unknown, except?: ISocketLike) => {
    log.push({ channel: topic, envelope: data });
    for (const [socket, client] of [...clients]) {
      if (socket === except || !client.topics.has(topic)) continue;
      for (let copy = 0; copy < faults.copies; copy++)
        client.deliver({ type: 'message', topic, data });
    }
  };
  const handle = (socket: ISocketLike, frame: IFrame) => {
    received.push(frame);
    const client = clients.get(socket);
    if (!client) return;
    const { type, topic = '', data } = frame;
    if (type === 'ping' && faults.pongs) client.deliver({ type: 'pong' });
    if (type === 'subscribe') client.topics.add(topic);
    if (type === 'unsubscribe') client.topics.delete(topic);
    if (type !== 'publish') return;
    forward(topic, data, socket);
    const id = messageIdOf(data);
    if (id !== undefined && faults.acks) client.deliver({ type: 'ack', data: id });
  };

  const connect = (): ISocketLike => {
    sockets += 1;
    let readyState = 0;
    const socket: ISocketLike = {
      get readyState() {
        return readyState;
      },
      onopen: null,
      onmessage: null,
      onclose: null,
      onerror: null,
      send(data) {
        const frame = JSON.parse(String(data)) as IFrame;
        after(0, () => handle(socket, frame));
      },
      close(code = 1000) {
        if (readyState === 3) return;
        readyState = 3;
        clients.delete(socket);
        after(0, () => socket.onclose?.({ code }));
      },
    };
    after(0, () => {
      if (readyState !== 0) return;
      if (!faults.accept) return socket.close(1006);
      readyState = 1;
      clients.set(socket, {
        topics: new Set(),
        deliver: (frame) =>
          void after(0, () => {
            if (readyState === 1) socket.onmessage?.({ data: JSON.stringify(frame) });
          }),
      });
      socket.onopen?.({});
    });
    return socket;
  };

  const answer = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/publish')) {
      const { channel, envelope } = JSON.parse(String(init?.body)) as {
        readonly channel: string;
        readonly envelope: unknown;
      };
      forward(channel, envelope);
      return Response.json(faults.acks ? { ack: messageIdOf(envelope) } : {});
    }
    // The first poll gets the position only. The next ones get what came after it, a short time later.
    const channels = new Set((url.searchParams.get('channels') ?? '').split(','));
    const cursor = url.searchParams.get('cursor');
    await new Promise<void>((resolve) => void after(5, resolve));
    init?.signal?.throwIfAborted();
    const envelopes =
      cursor === null
        ? []
        : log.slice(Number(cursor)).filter(({ channel }) => channels.has(channel));
    return Response.json({ envelopes, cursor: String(log.length) });
  };

  return {
    connect,
    fetch: answer as typeof fetch,
    received,
    faults,
    get sockets() {
      return sockets;
    },
    send: (topic, data) => forward(topic, data),
    drop() {
      for (const socket of [...clients.keys()]) socket.close(1006);
    },
  };
}
