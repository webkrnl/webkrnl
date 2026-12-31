/**
 * @fileoverview
 * @summary The helpers of the conformance rules of `@webkrnl/state`: boot State with stand-ins for its neighbors.
 * @description
 * The rules check State, so Consent, Auth and Network are small stand-ins here. The stand-ins keep the ids
 * and the commands that State uses.
 * @author MathAid
 */
import {
  createControlInterface,
  defineSubsystem,
  type IControlInterface,
  type ISubsystemDefinition,
} from '@webkrnl/core';
import { RuleSkippedError, assertRule, waitUntil } from '@webkrnl/core/conformance';
import { createTestAuth, createTestSubsystem, withTestPlatform } from '@webkrnl/core/testing';

import { DEVICE_ID } from '../device/device.const';
import { createStaticEnvironment } from '../device/environment';
import { SETTINGS_ID } from '../settings/settings.const';
import { createState } from '../state';
import { STATE_ID } from '../state.const';
import { STORAGE_ID } from '../storage/storage.const';
import type { IStorageOptions } from '../storage/storage.types';
import { SYNC_ID } from '../sync/sync.const';

import { CONFORMANCE_DOMAIN } from './conformance.const';
import { deleteDatabase } from './conformance.io';
import type { IRunningState, IStateConformanceOptions, IStateSetup } from './conformance.types';

/**
 * @summary Returns the full id of a feature of State, for example `state/device`.
 * @internal
 */
export function fullId(id: string): string {
  return `${STATE_ID}/${id}`;
}

/**
 * @summary Makes a small featurized unit of the Tab scope with no commands.
 * @internal
 */
export function smallUnit(
  id: string,
  extra: Partial<ISubsystemDefinition> = {},
): ISubsystemDefinition {
  return {
    ...defineSubsystem({
      id,
      scope: 'tab',
      kind: 'featurized',
      state: { initial: {} },
      control: (ctx) => createControlInterface(ctx),
    }),
    ...extra,
  } as ISubsystemDefinition;
}

/** The stand-in for Consent: a list of granted categories. */
function testConsent(): ISubsystemDefinition {
  return defineSubsystem({
    id: 'consent',
    scope: 'tab',
    kind: 'featurized',
    state: { initial: { granted: [] as string[] }, policy: { granted: { readable: true } } },
    control: (ctx) =>
      createControlInterface(ctx, {
        commands: {
          isGranted: (category: string) => ctx.state.get().granted.includes(category),
          grant(category: string) {
            ctx.state.update((s) => void s.granted.push(category));
            return true;
          },
          revoke(category: string) {
            ctx.state.update((s) => void (s.granted = s.granted.filter((c) => c !== category)));
            return true;
          },
        },
      }),
  }) as unknown as ISubsystemDefinition;
}

/** The stand-in for Network. The push handlers of the rules do not send requests. */
function testNetwork(): ISubsystemDefinition {
  return createTestSubsystem({
    id: 'transport',
    features: [smallUnit('network')],
  }) as ISubsystemDefinition;
}

/**
 * @summary Boots State with the features of `setup`, runs `body`, and stops the platform.
 * @returns {Promise<T>} The result of `body`.
 * @internal
 */
export function withState<T>(
  setup: IStateSetup,
  body: (state: IRunningState) => T | Promise<T>,
): Promise<T> {
  const environment = createStaticEnvironment();
  const auth = createTestAuth({ features: [testConsent(), ...(setup.security ?? [])] });
  const state = createState({
    device: { environment, tabIdentity: false, tabCount: false, ...setup.device },
    settings: setup.settings ?? false,
    storage: setup.storage ?? false,
    sync: setup.sync ?? false,
  }) as unknown as ISubsystemDefinition;
  const units = [state, auth.unit, ...(setup.sync ? [testNetwork()] : []), ...(setup.units ?? [])];
  return withTestPlatform(units, { persistence: setup.persistence }, (platform) => {
    const control = <C extends IControlInterface>(id: string): C => {
      const found = platform.unit<C>(fullId(id)).control;
      assertRule(
        found !== undefined,
        `${fullId(id)} has no control. Its status is ${platform.status(fullId(id))}.`,
      );
      return found;
    };
    return body({
      platform,
      auth,
      environment,
      device: control(DEVICE_ID),
      get settings() {
        return control<IRunningState['settings']>(SETTINGS_ID);
      },
      get storage() {
        return control<IRunningState['storage']>(STORAGE_ID);
      },
      get sync() {
        return control<IRunningState['sync']>(SYNC_ID);
      },
      sent: (eventId) => platform.routed.filter((envelope) => envelope.eventId === eventId),
      errorsOf: (unitId) =>
        platform.errors.filter((entry) => entry.unitId === unitId).map((entry) => entry.error),
    });
  });
}

/**
 * @summary Gives `body` the options of a Storage with a database of its own, and removes the data after it.
 * @description A rule boots State one or more times with these options, so the data survives between two boots.
 * @internal
 */
export async function withDatabase<T>(
  options: IStateConformanceOptions,
  body: (storage: IStorageOptions) => T | Promise<T>,
): Promise<T> {
  const database = `webkrnl-conformance-${crypto.randomUUID()}`;
  const storage: IStorageOptions = {
    domain: CONFORMANCE_DOMAIN,
    database,
    keys: null,
    quota: false,
    hosts: options.storage?.hosts ?? ['virtual'],
    ...(options.storage?.backends ? { backends: options.storage.backends } : {}),
  };
  try {
    return await body(storage);
  } finally {
    await withState({ storage }, (state) => state.storage.commands.clear());
    await deleteDatabase(database);
  }
}

/**
 * @summary Skips the rule when the backend of Storage does not keep its data after a restart.
 * @throws {RuleSkippedError} When the backend is not persistent.
 * @internal
 */
export function needPersistence(state: IRunningState): void {
  const { backend, persistent } = state.storage.views.state.getSnapshot();
  if (!persistent) {
    throw new RuleSkippedError(`The storage backend is ${backend}, which is not persistent.`);
  }
}

/**
 * @summary Waits until a packet with this event id was sent, and returns the payloads.
 * @throws {RuleFailedError} When no packet with this event id comes.
 * @internal
 */
export async function waitForPacket(
  state: IRunningState,
  eventId: string,
): Promise<readonly unknown[]> {
  await waitUntil(() => state.sent(eventId).length > 0, `The packet ${eventId}`);
  return state.sent(eventId).map((envelope) => envelope.payload);
}
