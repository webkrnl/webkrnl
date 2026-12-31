/**
 * The browser permissions in Consent, with the real Permissions API.
 */
import { createTestPlatform } from '@webkrnl/core/testing';
import { expect, it } from 'vitest';

import { CONSENT_ID, createConsent, type IConsentControl } from '../../src/consent';

it('reads the real permissions, and shows an unknown name as unsupported', async () => {
  const platform = createTestPlatform([
    createConsent({ permissions: ['notifications', 'no-such-permission'] }),
  ]);
  await platform.start();
  const { commands } = platform.unit<IConsentControl>(CONSENT_ID).control!;
  await expect.poll(() => commands.permission('no-such-permission')).toBe('unsupported');
  await expect
    .poll(() => commands.permission('notifications'))
    .toMatch(/^(granted|prompt|denied|unsupported)$/);
  expect(platform.errors).toEqual([]);
  await platform.stop();
});
