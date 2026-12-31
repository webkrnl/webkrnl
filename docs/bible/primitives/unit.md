# Unit

A **unit** is the one building block of WebKrnl. A subsystem is a unit, and a feature is a unit. Both have the same parts, so the kernel runs both with the same code.

```text
Subsystem  = Unit + id + scope + packet port
Feature    = Unit, inside a subsystem (a plain feature uses the identity of its parent)
```

## The parts of a unit

| Part         | What it is                                                                                      |
| ------------ | ----------------------------------------------------------------------------------------------- |
| `id`         | A stable name. A feature has a full id with its parent: `storage/idb`.                          |
| `state`      | The initial value, and the policy of each key: `private`, `readable` or `persisted`.            |
| `requires`   | The units that must run before this unit can run.                                               |
| `init`       | The "on" switch. It can return a function, the "off" switch, that the kernel calls at teardown. |
| `processors` | The code that does the work (see [Processor](processor.md)).                                    |
| `features`   | The child units.                                                                                |
| `control`    | Builds the [control interface](#the-control-interface): the commands and the views.             |

A unit is a **definition**: data and functions. The kernel makes the state cell, the context and the port. The definition never makes them. Use `defineSubsystem` and `defineUnit` of `@webkrnl/core`, and let them infer the types.

## The state

- Only the unit changes its own state, with `ctx.state.update(fn)`.
- The state survives `structuredClone`: no functions, class instances or DOM nodes.
- A `readable` key is in the view `ctx.state.readable`, and so in the control interface. A `private` key is not.
- A `persisted` key is saved after each change, and comes back at the next start.
- When the user signs out, or another user signs in, each subsystem wipes the data of the user that it keeps (`watchSignOut`).

## The lifecycle

```text
UNINITIALIZED --> INITIALIZING --> READY <--> BUSY
                       |             |
                       v             v
                    FAILED <----- SUSPENDED          READY --(a feature fails)--> DEGRADED
                                                     any status --(disable)--> DISABLED
destroy() --> DESTROYING --> DESTROYED
```

- A unit whose required dependency does not run stays `UNINITIALIZED`, and tells what it is `waitingFor`. It starts when the dependency runs.
- A feature that fails moves its parent to `DEGRADED`, not `FAILED`.
- `kernel.unit(id).disable()` switches a unit off on purpose, and `enable()` switches it on.
- `kernel.load(definition)` adds a subsystem after the start, and `kernel.unload(id)` removes it.
- The centralized units (Device, the Queue, the Notification Center) cannot be disabled or unloaded.

## The control interface

The control interface is the public part of a unit:

- **Commands**: functions that ask the unit to do something. The unit checks the input, then changes its own state.
- **Views**: read-only values that a caller can observe (see [View](view.md)).

`createControlInterface(ctx, { commands, views })` builds it. It adds `views.state` when the policy has a readable key. A caller never gets a reference that can change the state.

## Plain and addressable features

Most features are **plain**. A plain feature has no scope. It sends packets as the unit above it, and packets cannot name it.

An **addressable** feature declares a `scope` and a `kind`, so you write it with `defineSubsystem`. Packets name it by its full id, for example `state/settings`.

```text
kernel
  state                    subsystem, Tab scope
    state/device           addressable, centralized: it cannot be turned off
      state/device/tab-count   plain
    state/settings         addressable, Window scope: a change goes to every tab
    state/storage          addressable: it receives packets
    state/sync             addressable: its packets show its own id
```

| Property                | Subsystem             | Plain feature        | Addressable feature        |
| ----------------------- | --------------------- | -------------------- | -------------------------- |
| Identity in packets     | its own               | of the unit above it | its own (`state/settings`) |
| Scope                   | its own               | of the unit above it | its own                    |
| Receives packets        | yes                   | no                   | yes                        |
| Other units reach it by | packets, dependencies | dependencies         | packets, dependencies      |
| Can be unloaded         | yes                   | no, disable it       | no, disable it             |

**Which one?** Start with a plain feature. Give it a scope and a kind only for one of these reasons:

- Its broadcasts must go further, or less far, than those of its subsystem.
- It must receive packets, or its packets must show its own id.
- It must renew with the page, while its subsystem keeps running.
- It must not be turned off (`kind: 'centralized'`). Then its subsystem cannot be disabled or unloaded either.

The pre-made subsystems are State, Security, Transport, Diagnostics and Branding. Device, the Queue and the Notification Center are centralized features, so State and Transport cannot be disabled or unloaded. In a feature, a dependency names a feature of the same subsystem by its short id (`device`). Another subsystem uses the full id.

## Dependencies

- `requires: [{ target: 'transport/network' }]`: the unit runs only while Network runs.
- `requires: [{ target: 'security/auth', kind: 'optional' }]`: the unit runs without Auth. It binds to Auth when Auth starts (`ctx.watch`).
- A dependency can name a feature: `'storage/idb'`.
- The kernel refuses a cycle between features.

## Examples that run

| Task                                        | Example                                                                                           |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Boot two subsystems with a dependency       | [`core/boot-with-a-dependency`](../../../packages/core/src/shared/kernel/EXAMPLES.md)             |
| Keep running when a feature fails           | [`core/degraded-feature`](../../../packages/core/src/shared/kernel/EXAMPLES.md)                   |
| Build a control interface                   | [`core/control-constructor`](../../../packages/core/src/shared/kernel/EXAMPLES.md)                |
| Load, unload, switch off and on             | [`core/load-and-unload`, `core/switch-off`](../../../packages/core/src/shared/kernel/EXAMPLES.md) |
| Add a feature to a subsystem                | [`core/extra-feature`](../../../packages/core/src/shared/kernel/EXAMPLES.md)                      |
| Give a feature its own scope and packets    | [`core/addressable-feature`](../../../packages/core/src/shared/kernel/EXAMPLES.md)                |
| Bind to a subsystem that starts later       | [`core/late-binding`](../../../packages/core/src/unit/EXAMPLES.md)                                |
| Add a subsystem of your app to the platform | [`bible/app-subsystem`](../cookbooks/subsystems.md)                                               |
