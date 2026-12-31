/**
 * @fileoverview
 * @summary The conformance rules of Settings: `STA-15` to `STA-23`.
 * @description The text, the source and the procedure of each rule are in `docs/CONFORMANCE.md`.
 * @author MathAid
 */
import {
  createControlInterface,
  defineSubsystem,
  type IControlInterface,
  type ISubsystemDefinition,
} from '@webkrnl/core';
import {
  assertRule,
  assertSame,
  assertThrows,
  waitUntil,
  type IConformanceRule,
} from '@webkrnl/core/conformance';
import { createMemoryPersistence } from '@webkrnl/core/testing';

import {
  SETTINGS_CHANGED,
  SETTINGS_ID,
  SETTINGS_STATE,
  SETTINGS_SYNC,
} from '../../settings/settings.const';
import { SettingValueError } from '../../settings/settings.error';
import type {
  ISettingRecord,
  ISettingsData,
  ISettingsOptions,
  TSettingValue,
} from '../../settings/settings.types';
import type { IRunningState } from '../conformance.types';
import { fullId, waitForPacket, withState } from '../conformance.utils';

/** The settings of the rules: one of the user, and one of the device with a check. */
const settingsOptions = (handlers?: ISettingsOptions['handlers']): ISettingsOptions => ({
  definitions: {
    nickname: { default: 'guest', kind: 'user' },
    volume: { default: 5, validate: (value) => typeof value === 'number' && value <= 10 },
  },
  ...(handlers ? { handlers } : {}),
});

/** Reads the two settings of the rules from the command `get`. */
const values = ({ settings }: IRunningState) => ({
  nickname: settings.commands.get('nickname'),
  volume: settings.commands.get('volume'),
});

/** The stand-in for another tab: it sends the packets that the hub brings from that tab. */
type TOtherTabControl = IControlInterface & {
  readonly commands: { send(eventId: string, payload: unknown): Promise<void> };
};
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
const fromOtherTab = async (state: IRunningState, eventId: string, payload: unknown) => {
  await state.platform.unit<TOtherTabControl>('other-tab').control!.commands.send(eventId, payload);
  await state.platform.settle();
};

/** Finds a record in the payloads of the packets that Settings sent. */
const hasRecord = (payloads: readonly unknown[], key: string, value: TSettingValue) =>
  (payloads as readonly (readonly ISettingRecord[])[]).some((records) =>
    records.some((record) => record.key === key && record.value === value),
  );

/**
 * @summary Returns the rules of Settings, in the order of `docs/CONFORMANCE.md`.
 * @returns {readonly IConformanceRule[]} The rules.
 * @internal
 */
export function settingsRules(): readonly IConformanceRule[] {
  return [
    {
      id: 'STA-15',
      level: 'must',
      title:
        'A setting has its default until a change, and a change applies at once in get and in the view of the values.',
      run: () =>
        withState({ settings: settingsOptions() }, async (state) => {
          const { commands, views } = state.settings;
          assertSame(values(state), { nickname: 'guest', volume: 5 }, 'The settings at the start');
          const changed = commands.set('volume', 8);
          assertSame(commands.get('volume'), 8, 'The volume right after set');
          assertSame(await changed, true, 'The answer of set');
          assertSame(views.values.getSnapshot().volume, 8, 'The volume in the view');
          await commands.reset(['volume']);
          assertSame(commands.get('volume'), 5, 'The volume after reset');
        }),
    },
    {
      id: 'STA-16',
      level: 'must',
      title:
        'A value that fails the check of its setting throws SettingValueError, a RangeError, and changes nothing.',
      run: () =>
        withState({ settings: settingsOptions() }, async (state) => {
          const { commands } = state.settings;
          await assertThrows(() => commands.set('volume', 11), SettingValueError, 'A wrong value');
          await assertThrows(() => commands.set('volume', 11), RangeError, 'A wrong value');
          await assertThrows(() => commands.set('unknown', 1), SettingValueError, 'A wrong key');
          await assertThrows(
            () => commands.update({ nickname: 'Ada', volume: 11 }),
            SettingValueError,
            'An update with one wrong value',
          );
          assertSame(values(state), { nickname: 'guest', volume: 5 }, 'The settings');
        }),
    },
    {
      id: 'STA-17',
      level: 'must',
      title: 'The settings come back after a restart.',
      async run() {
        const setup = { settings: settingsOptions(), persistence: createMemoryPersistence() };
        const changed = { nickname: 'Ada', volume: 8 };
        await withState(setup, (state) => state.settings.commands.update(changed));
        await withState(setup, (state) =>
          assertSame(values(state), changed, 'The settings after the restart'),
        );
      },
    },
    {
      id: 'STA-18',
      level: 'must',
      title: 'A change goes to the other tabs as the broadcast settings:changed.',
      run: () =>
        withState({ settings: settingsOptions() }, async (state) => {
          await state.settings.commands.set('volume', 8);
          assertRule(
            hasRecord(await waitForPacket(state, SETTINGS_CHANGED), 'volume', 8),
            'The broadcast does not have the new volume.',
          );
        }),
    },
    {
      id: 'STA-19',
      level: 'must',
      title:
        'For each setting, the newer change of two tabs wins, and a wrong value never applies.',
      run: () =>
        withState({ settings: settingsOptions(), units: [otherTab()] }, async (state) => {
          await state.settings.commands.set('volume', 8);
          const { records } = state.settings.views.state.getSnapshot();
          const at = records.volume!.timestamp;
          const change = (key: string, value: TSettingValue, timestamp: number) =>
            fromOtherTab(state, SETTINGS_CHANGED, [{ key, value, timestamp }]);
          await change('volume', 2, at - 1);
          assertSame(values(state).volume, 8, 'The volume after an older change');
          await change('volume', 11, at + 1);
          assertSame(values(state).volume, 8, 'The volume after a wrong value');
          await change('volume', 3, at + 2);
          assertSame(values(state).volume, 3, 'The volume after a newer change');
        }),
    },
    {
      id: 'STA-20',
      level: 'must',
      title:
        'A tab that starts asks the open tabs with settings:sync, and a tab with changes answers with settings:state.',
      run: () =>
        withState({ settings: settingsOptions(), units: [otherTab()] }, async (state) => {
          await waitForPacket(state, SETTINGS_SYNC);
          await state.settings.commands.set('volume', 8);
          await fromOtherTab(state, SETTINGS_SYNC, null);
          assertRule(
            hasRecord(await waitForPacket(state, SETTINGS_STATE), 'volume', 8),
            'The answer does not have the volume.',
          );
        }),
    },
    {
      id: 'STA-21',
      level: 'must',
      title:
        'When the server refuses a change, the setting goes back to its old value, and Settings reports the error.',
      async run() {
        const refused = new Error('refused on purpose');
        const settings = settingsOptions({ save: () => Promise.reject(refused) });
        await withState({ settings }, async (state) => {
          state.auth.signIn('conformance-user-1');
          await state.platform.settle();
          const saved = state.settings.commands.set('nickname', 'Ada');
          assertSame(values(state).nickname, 'Ada', 'The nickname before the answer');
          assertSame(await saved, false, 'The answer of set');
          assertSame(values(state).nickname, 'guest', 'The nickname after the refusal');
          assertRule(
            state.errorsOf(fullId(SETTINGS_ID)).includes(refused),
            'Settings did not report the error.',
          );
        });
      },
    },
    {
      id: 'STA-22',
      level: 'must',
      title:
        'On sign-in the user settings come from the server, and on sign-out they go back to their defaults. The device settings stay.',
      async run() {
        const persistence = createMemoryPersistence();
        const settings = settingsOptions({ load: async () => ({ nickname: 'Ada', volume: 1 }) });
        await withState({ settings, persistence }, async (state) => {
          await state.settings.commands.set('volume', 8);
          state.auth.signIn('conformance-user-1');
          await waitUntil(() => values(state).nickname === 'Ada', 'The nickname of the user');
          assertSame(values(state).volume, 8, 'The device setting after the sign-in');
          state.auth.signOut();
          await state.platform.settle();
          assertSame(
            values(state),
            { nickname: 'guest', volume: 8 },
            'The settings after the sign-out',
          );
        });
        const saved = persistence.saved.get(fullId(SETTINGS_ID))?.data as ISettingsData | undefined;
        assertSame(
          Object.keys(saved?.records ?? {}),
          ['volume'],
          'The list of the persisted settings after the sign-out',
        );
      },
    },
    {
      id: 'STA-23',
      level: 'must',
      title:
        'The analytics commands read and change the grant of Consent, and Settings keeps no copy.',
      run: () =>
        withState({ settings: settingsOptions() }, (state) => {
          const { commands } = state.settings;
          const consent = state.platform.unit<
            IControlInterface & {
              readonly commands: {
                isGranted(category: string): boolean;
                revoke(category: string): boolean;
              };
            }
          >('security/consent').control!.commands;
          assertSame(commands.isAnalyticsEnabled(), false, 'The grant at the start');
          commands.enableAnalytics();
          assertSame(consent.isGranted('analytics'), true, 'The grant in Consent');
          consent.revoke('analytics');
          assertSame(commands.isAnalyticsEnabled(), false, 'The grant after a change in Consent');
        }),
    },
  ];
}
