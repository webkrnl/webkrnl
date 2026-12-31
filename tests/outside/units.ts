/**
 * Two units of a third party, for `scripts/check-outside.ts`. The script copies this folder out of the
 * repository. `cart` follows the rules of a unit. `notes` breaks four of them, so the report must say this.
 */
import { createControlInterface, defineSubsystem, watchSignOut } from '@webkrnl/core';

/** A cart that wipes its items when the user changes. */
export const cart = defineSubsystem({
  id: 'cart',
  scope: 'tab',
  kind: 'featurized',
  requires: [{ target: 'security/auth', kind: 'optional' }],
  state: {
    initial: { items: [] as string[] },
    policy: { items: { readable: true, persisted: true } },
  },
  init: (ctx) => watchSignOut(ctx, () => ctx.state.update((s) => void (s.items = []))),
  control: (ctx) =>
    createControlInterface(ctx, {
      commands: { add: (item: string) => ctx.state.update((s) => void s.items.push(item)) },
    }),
});

/** Notes that stay after a sign-out, with a view that shows a private key. */
export const notes = defineSubsystem({
  id: 'notes',
  scope: 'tab',
  kind: 'featurized',
  requires: [{ target: 'security/auth', kind: 'optional' }],
  state: {
    initial: { texts: [] as string[], secret: 'private' },
    policy: { texts: { readable: true, persisted: true } },
  },
  control: (ctx) =>
    createControlInterface(ctx, {
      commands: { add: (text: string) => ctx.state.update((s) => void s.texts.push(text)) },
      views: { state: ctx.state.view },
    }),
});
