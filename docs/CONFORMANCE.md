# Conformance rules

These rules say what a conforming kernel and a conforming unit do. A team that did not write WebKrnl can check a build, a fork or its own unit against them, without the authors.

## How to use the rules

Each rule has an id, a level, the text of the rule, and a procedure with the expected result. A suite of the package carries out each procedure and reports the rule id.

| Rule set          | Prefix | Suite                                                                       | Runs in               |
| ----------------- | ------ | --------------------------------------------------------------------------- | --------------------- |
| Kernel            | `KRN`  | `runKernelConformance(options?)` of `@webkrnl/core/conformance`             | Node and the browsers |
| Any unit          | `UNIT` | `runUnitConformance(definition, options?)` of `@webkrnl/core/conformance`   | Node and the browsers |
| State             | `STA`  | `runStateConformance(options?)` of `@webkrnl/state/conformance`             | Node and the browsers |
| Security          | `SEC`  | `runSecurityConformance(options?)` of `@webkrnl/security/conformance`       | Node and the browsers |
| Transport         | `TRN`  | `runTransportConformance(options?)` of `@webkrnl/transport/conformance`     | Node and the browsers |
| Diagnostics       | `DGN`  | `runDiagnosticsConformance(options?)` of `@webkrnl/diagnostics/conformance` | Node and the browsers |
| Branding          | `BRD`  | `runBrandingConformance(options?)` of `@webkrnl/branding/conformance`       | Node and the browsers |
| A realtime server | `TRN`  | `runConformance(options)` of `@webkrnl/transport/conformance`               | Node and the browsers |

```ts
import { runKernelConformance, runUnitConformance } from '@webkrnl/core/conformance';

const kernel = await runKernelConformance();
const cart = await runUnitConformance(myCart, { seed, userData: ['items'] });
for (const result of [...kernel.results, ...cart.results]) {
  console.log(result.id, result.outcome, result.detail);
}
```

- **Levels.** "must" and "should" have the meaning of RFC 2119. A conforming build passes every "must" rule. A failed "should" rule is a warning.
- **Outcomes.** `pass`, `fail` or `skip`. A rule reports `skip` when it needs an option that the caller did not give. `report.passed` is `false` when a "must" rule failed.
- **Ids.** An id never changes. The id of a removed rule is not used again.
- **Traceability.** `pnpm check:conformance` checks that each rule of this document has an entry in a suite, with the same level. It also checks that each entry of a suite is in this document.
- **Your own rules.** `runConformanceRules(suite, rules, options?)` runs rules of your own in the same format. `assertRule`, `assertSame`, `assertThrows` and `waitUntil` fail a rule with a message.

## The kernel (`KRN`)

The suite boots small units of its own with `createTestPlatform`. It needs no browser.

### Lifecycle

#### KRN-01 (must)

A unit with a missing required dependency stays `UNINITIALIZED`, and its `waitingFor` names the dependency.

- **Procedure:** Start a kernel with a unit that requires `missing`. No unit has that id.
- **Expected:** The status of the unit is `UNINITIALIZED`, and `waitingFor` has `missing`.

#### KRN-02 (must)

A unit whose dependencies are met is `READY` after the start.

- **Procedure:** Start a kernel with `base`, and with `user`, which requires `base`.
- **Expected:** Both units are `READY`.

#### KRN-03 (must)

A unit whose `init` throws is `FAILED`, and the kernel reports the error.

- **Procedure:** Start a kernel with a unit whose `init` throws.
- **Expected:** The unit is `FAILED`, and the error handler of the kernel got an error for the unit.

#### KRN-04 (must)

A failed feature makes its parent `DEGRADED`, not `FAILED`, and the parent lists the feature in `offFeatures`.

- **Procedure:** Start a kernel with a subsystem that has two features. The `init` of one feature throws.
- **Expected:** The parent is `DEGRADED`, its `offFeatures` has the failed feature, and the other feature is `READY`.

#### KRN-05 (must)

The kernel calls the disposers in the reverse order of the initialization.

- **Procedure:** Start a kernel with a subsystem `a` that has a feature, and a subsystem `b` that requires `a`. Each `init` records its id and returns a disposer that records its id. Stop the kernel.
- **Expected:** The disposers ran in the reverse order of the `init` calls.

#### KRN-06 (must)

`suspend` moves a running unit to `SUSPENDED` and keeps its state, and `resume` makes it `READY` again.

- **Procedure:** Start a counter, set it to 5, suspend it, then resume it.
- **Expected:** The status is `SUSPENDED` after `suspend` and `READY` after `resume`. The counter is still 5.

#### KRN-07 (must)

A centralized subsystem refuses `disable`, `destroy` and `unload` on request.

- **Procedure:** Start a centralized subsystem. Call `disable` and `destroy` on its handle, and `unload` on the kernel.
- **Expected:** `disable` throws `CentralizedDisableError`. `destroy` and `unload` throw `CentralizedDestroyError`. The subsystem is still `READY`.

#### KRN-08 (must)

Centralized subsystems start before featurized subsystems.

- **Procedure:** Register a featurized subsystem, a centralized subsystem and another featurized subsystem, in this order. Start the kernel.
- **Expected:** The centralized subsystem starts first.

### State and views

#### KRN-09 (must)

A caller cannot change the state of a unit through a snapshot.

- **Procedure:** Start a counter with a list. Read a snapshot of its state view, and change a field and the list of the snapshot. Then make the unit change its state with a command.
- **Expected:** The new snapshot does not have the changes of the caller.

#### KRN-10 (must)

The readable view shows only the keys that the policy marks readable.

- **Procedure:** Start a unit with three keys. The policy marks two of them readable.
- **Expected:** The state view has the two readable keys only.

#### KRN-11 (must)

A snapshot keeps its identity while the value does not change, and gets a new identity after a change.

- **Procedure:** Read the state view twice. Change the state, and read it again.
- **Expected:** The first two reads give the same object. The read after the change gives a new object with the new value.

#### KRN-12 (must)

A view notifies its listeners once for the changes of one task.

- **Procedure:** Subscribe to the state view. Make three changes in one task.
- **Expected:** The listener runs once.

#### KRN-13 (must)

Subscribing to a view calls no listener and changes no state.

- **Procedure:** Subscribe to the state view, and wait until the kernel settles.
- **Expected:** The listener did not run, and the snapshot is the same object.

### Persistence

#### KRN-14 (must)

The kernel saves the persisted keys after a change and at the stop, and only those keys.

- **Procedure:** Start a unit with one persisted key and two keys that are not persisted, and an in-memory persistence. Change the persisted key and a private key, and wait one task. Then stop the kernel.
- **Expected:** The persistence has the new value before the stop and after the stop. The saved data has the persisted key only.

#### KRN-15 (must)

The kernel restores the persisted keys of the same version, and ignores the data of another version.

- **Procedure:** Start the unit with saved data of version 1, the version of its definition. Then start it with saved data of version 2.
- **Expected:** The first unit shows the saved value. The second unit shows the initial value.

### Control interface

#### KRN-16 (must)

`createControlInterface` adds `views.state` when the policy has a readable key, and no state view when it has none.

- **Procedure:** Start a unit with a readable key and a unit without one. Both build their control with `createControlInterface(ctx, {})` or with commands only.
- **Expected:** The first control has `views.state`. The second control has no `state` view.

#### KRN-17 (must)

`assertControlInterface` refuses a command that is not a function and a view that is not a view.

- **Procedure:** Call `assertControlInterface` with a command that is a number, then with a view that has no `subscribe`. Call `isControlInterface(NO_CONTROL)`.
- **Expected:** Both calls throw `ValidationError`. `NO_CONTROL` is a control interface.

### Dependencies

#### KRN-18 (must)

The kernel refuses a cycle of required dependencies.

- **Procedure:** Construct a kernel with `a`, which requires `b`, and `b`, which requires `a`.
- **Expected:** The constructor throws `DependencyCycleError`.

#### KRN-19 (must)

Two subsystems can need each other when their features have no cycle.

- **Procedure:** Start `net`, whose feature `interceptor` requires `auth`, and `auth`, which requires `net`.
- **Expected:** `net`, `net/interceptor` and `auth` are `READY`.

#### KRN-20 (must)

A dependency that becomes `READY` starts the unit that waits for it. A dependency that leaves `READY` suspends the units that need it.

- **Procedure:** Start `user`, which requires `cache`. Load `cache`. Suspend `cache`, then resume it.
- **Expected:** `user` is `READY` after the load, `SUSPENDED` after the suspend of `cache`, and `READY` after the resume.

#### KRN-21 (must)

A missing required dependency of a feature turns off that feature only, and its parent is `DEGRADED`.

- **Procedure:** Start a subsystem with two features. One feature requires `missing`.
- **Expected:** The parent is `DEGRADED`, that feature is `UNINITIALIZED`, and the other feature is `READY`.

#### KRN-22 (must)

`ctx.watch` tells a unit when an optional dependency starts and when it stops.

- **Procedure:** Start a unit that watches `dep`, an optional dependency. Load `dep`, then unload it.
- **Expected:** The listener got a control after the load, and `undefined` last.

#### KRN-23 (must)

`LateBinding` keeps the writes until `bind`, gives them in order, and drops the oldest write when it is full.

- **Procedure:** Make a `LateBinding` with a capacity of 2. Write 1, 2 and 3. Bind a sink, then write 4.
- **Expected:** The sink got 2, 3 and 4, in this order, and `dropped` is 1.

### Switch off, load and unload

#### KRN-24 (must)

`disable` makes a unit `DISABLED` and suspends the units that need it, and `enable` starts both again.

- **Procedure:** Start `base`, and `user`, which requires `base`. Disable `base`, then enable it.
- **Expected:** After `disable`, `base` is `DISABLED` and `user` is `SUSPENDED`. After `enable`, both are `READY`.

#### KRN-25 (must)

A disabled feature does not make its parent `DEGRADED`, and it is not in `offFeatures`.

- **Procedure:** Start a subsystem with a feature, and disable the feature.
- **Expected:** The parent is `READY`, and its `offFeatures` is empty.

#### KRN-26 (must)

A unit in the kernel option `disabled` does not start.

- **Procedure:** Start a kernel with the option `disabled: ['off']` and a unit `off`.
- **Expected:** The unit is `DISABLED`, and its `init` did not run.

#### KRN-27 (must)

`load` starts a subsystem in a running kernel. A load with an id in use throws `DuplicateUnitError` and changes nothing.

- **Procedure:** Start a kernel with `first`. Load `late`. Then load a second `first`.
- **Expected:** `late` is `READY`. The second load throws `DuplicateUnitError`, and the kernel has the same units as before it.

#### KRN-28 (must)

`unload` destroys a subsystem and frees its id for a new load.

- **Procedure:** Start a kernel with `temp`. Unload it, then load a new `temp`.
- **Expected:** After the unload, the kernel does not have `temp`. The new `temp` is `READY`.

#### KRN-29 (must)

`load` after `stop` throws `KernelStoppedError`.

- **Procedure:** Start a kernel and stop it. Then load a subsystem.
- **Expected:** The load throws `KernelStoppedError`.

#### KRN-30 (must)

`withFeatures` refuses a feature with the id of a feature that the subsystem has.

- **Procedure:** Call `withFeatures` on a subsystem with the feature `x`, and give another feature `x`.
- **Expected:** The call throws `FeatureConflictError`.

### Packets

#### KRN-31 (must)

A payload is read once for each delivery. A second `take` throws `PayloadConsumedError`.

- **Procedure:** Make a packet, and call `take` two times.
- **Expected:** The first call gives the payload. The second call throws `PayloadConsumedError`.

#### KRN-32 (must)

A trail keeps the first and the last fingerprints, and counts the others in `dropped`.

- **Procedure:** Add 10 fingerprints to an empty trail, with the limits `head: 2` and `tail: 3`.
- **Expected:** The trail has the fingerprints 0, 1, 7, 8 and 9, and `dropped` is 5.

#### KRN-33 (must)

A broadcast reaches each running subscriber of its event, and each subscriber reads its own copy of the payload.

- **Procedure:** Start two subsystems that subscribe to `e`. Each one reads the payload `{ n: 1 }` and then changes it. Broadcast `e`.
- **Expected:** Both subscribers read `n = 1`.

#### KRN-34 (must)

A request to one subsystem returns the reply of its `receive`.

- **Procedure:** Start a subsystem whose `receive` returns a text made from the payload. Deliver an envelope with this subsystem as the target.
- **Expected:** The delivery resolves with the text.

### Addressable features

#### KRN-40 (must)

A feature with its own scope sends and receives packets under its full id. A plain feature sends as the unit above it, and packets cannot name it.

- **Procedure:** Start a Tab-scope subsystem that has a `receive`, with two features: one with Window scope and a `receive`, and a plain one. Each feature broadcasts. Then send a request to each full id.
- **Expected:** The first broadcast has the full id of its feature as the source, and Window scope. The second has the id of the subsystem and Tab scope. The first request gets the reply of the feature. The second is refused with `UnitUnavailableError`.

#### KRN-41 (must)

A centralized feature cannot be disabled, and its subsystem cannot be disabled or unloaded. The other features can be disabled.

- **Procedure:** Start a subsystem with a centralized feature and a featurized one. Disable the centralized feature, then the subsystem. Unload the subsystem. Then disable the featurized feature.
- **Expected:** `CentralizedDisableError` two times, then `CentralizedDestroyError`. The featurized feature is `DISABLED`.

#### KRN-42 (must)

The kernel refuses a feature with only a part of the fields that make it addressable.

- **Procedure:** Construct a kernel with a feature that has a `receive` and no scope, and then with one that has a scope and no kind.
- **Expected:** Each constructor throws `UnitDefinitionError`.

### Sign-out

#### KRN-35 (must)

`watchSignOut` reports a sign-out and a change of user, and nothing for a refresh of the same user.

- **Procedure:** Start the test Auth unit and a unit that calls `watchSignOut`. Sign in `u1`, sign in `u1` again (a refresh), sign in `u2`, then sign out.
- **Expected:** The listener got `user-changed`, then `sign-out`, and nothing else.

#### KRN-38 (must)

The kernel remembers whose data a unit keeps, while the unit is off and after a reload. `watchSignOut` reports another user, and nothing for the same one.

- **Procedure:** Start a unit that calls `watchSignOut`, with the option `persistence`. Turn the unit off, sign `u1` in, and turn it on again. Do it again in a new kernel with the same persistence, first with `u1` and then with `u2`. Then change the user to `u3` while the unit is off.
- **Expected:** Nothing for `u1`. Then `user-changed` for `u2`, and `user-changed` for `u3`.

#### KRN-39 (must)

`currentUserId` gives the user who is signed in now, or `null`. `watchUser` calls its listener with this id at once and after each change of user.

- **Procedure:** Start the test Auth unit and a unit that calls both. Sign in `u1`, sign in `u1` again (a refresh), sign in `u2`, then sign out.
- **Expected:** `currentUserId` gives `null`, `u1`, `u1`, `u2` and `null`. The listener gets `null`, `u1`, `u2` and `null`.

### Processors

#### KRN-36 (must)

The kernel refuses a processor whose hosts do not end with `virtual`.

- **Procedure:** Construct a kernel with a unit whose processor has the hosts `['dedicated']`.
- **Expected:** The constructor throws `ProcessorDefinitionError`.

#### KRN-37 (must)

A processor whose worker cannot start runs on the virtual host, and its view records the failover.

- **Procedure:** Start a unit with a processor on `['dedicated', 'virtual']`. The worker factory throws.
- **Expected:** The processor runs on `virtual`, and its failovers have the trigger `unavailable`.

## Any unit (`UNIT`)

`runUnitConformance(definition, options?)` checks one subsystem definition: a subsystem of WebKrnl, a unit of a template, or a unit of a third party. To check a feature, put it in a subsystem of its own.

| Option     | What it gives                                                | Rules that need it                       |
| ---------- | ------------------------------------------------------------ | ---------------------------------------- |
| `with`     | The other subsystems that the unit needs, started with it    | Any rule, when the unit has dependencies |
| `seed`     | A function that puts data into the unit through its commands | UNIT-10, UNIT-11, UNIT-12, UNIT-13       |
| `userData` | The readable keys that hold the data of the signed-in user   | UNIT-11, UNIT-12, UNIT-13                |

For the sign-out rules, the suite adds the test Auth unit of `@webkrnl/core/testing`, in the `security` subsystem of `with` when there is one. The unit must watch Auth with `watchSignOut` and an optional dependency on `security/auth`.

#### UNIT-01 (must)

The kernel accepts the definition.

- **Procedure:** Construct a kernel with the units of `with` and the definition.
- **Expected:** The constructor does not throw.

#### UNIT-02 (must)

The initial state survives `structuredClone` with the same value.

- **Procedure:** Clone the initial state with `structuredClone`, and compare the copy with the original.
- **Expected:** The clone does not throw, and the copy has the same content.

#### UNIT-03 (must)

After the start, the unit is `READY`, or `DEGRADED` with a list of the features that are off.

- **Procedure:** Start the unit with the units of `with`.
- **Expected:** The status is `READY`, or `DEGRADED` with a list in `offFeatures` that is not empty. The report gives the features that are off.

#### UNIT-04 (must)

The control of the unit is a control interface.

- **Procedure:** Start the unit, and check its control with `isControlInterface`.
- **Expected:** The result is `true`.

#### UNIT-05 (must)

Each view keeps the identity of its snapshot while nothing changes.

- **Procedure:** Start the unit, and wait until it settles. Read each view twice.
- **Expected:** Each view gives the same object both times.

#### UNIT-06 (must)

The state view shows no key of the state that the policy does not mark readable.

- **Procedure:** Start the unit. Compare the keys of the snapshot of `views.state` with the keys of the initial state and the readable keys of the policy.
- **Expected:** No key of the initial state that is not readable is in the snapshot. A key that is not in the state, for example a value that the view computes, is allowed.

#### UNIT-07 (must)

Subscribing to a view calls no listener and changes no snapshot.

- **Procedure:** Start the unit, and wait until it settles. Subscribe to each view, and wait again.
- **Expected:** `subscribe` returns a function, no listener ran, and each snapshot is the same object.

#### UNIT-08 (must)

After the stop, the unit is `DESTROYED`, and the kernel saved its persisted state without an error.

- **Procedure:** Start the unit with an in-memory persistence, then stop it.
- **Expected:** The status is `DESTROYED`. The stop reported no error for the unit. When the policy has a persisted key, the persistence has the state of the unit, with the version of its definition.

#### UNIT-09 (must)

A featurized unit can be disabled and enabled. A centralized unit refuses `disable`.

- **Procedure:** Start the unit. For a featurized unit, disable it, then enable it. For a centralized unit, call `disable`.
- **Expected:** A featurized unit is `DISABLED` after `disable`, and `READY` or `DEGRADED` after `enable`. For a centralized unit, `disable` throws `CentralizedDisableError`.

#### UNIT-10 (should)

The persisted keys come back after a restart.

- **Procedure:** Start the unit with an in-memory persistence, call `seed`, and stop it. Start it again with the same persistence.
- **Expected:** The keys that are readable and persisted have the values from before the stop. The rule reports `skip` without `seed`, or when no key is both readable and persisted.

#### UNIT-11 (must)

On sign-out, the unit puts its user data back to the initial values, in its state and in its persisted state.

- **Procedure:** Start the unit with the test Auth unit and an in-memory persistence. When `with` has a subsystem `security`, the test Auth unit goes in it, in place of its Auth. Sign a user in, call `seed`, then sign the user out.
- **Expected:** `seed` changed the keys of `userData`. After the sign-out, these keys have their initial values in the state view, and the persisted ones have their initial values in the persistence. The rule reports `skip` without `seed` and `userData`.

#### UNIT-12 (must)

When another user signs in, the unit puts the user data of the first user back to the initial values.

- **Procedure:** Start the unit with the test Auth unit. Sign in a user, call `seed`, then sign in another user.
- **Expected:** The keys of `userData` have their initial values. The rule reports `skip` without `seed` and `userData`.

#### UNIT-13 (must)

When another user signs in after a restart, the unit puts the persisted user data of the first user back to the initial values.

- **Procedure:** Start the unit with the test Auth unit and an in-memory persistence. Sign in a user, call `seed`, and stop. Start it again with the same persistence, and sign in another user.
- **Expected:** The persisted keys of `userData` have their initial values. The rule reports `skip` without `seed` and `userData`, or when no key of `userData` is persisted.

## State (`STA`)

The suite checks the build of `@webkrnl/state` that it ships in. It boots Device, Settings, Storage and Sync many times, with small stand-ins for Consent, Auth and Network. It needs no browser.

- **Storage backends.** The option `storage` gives the hosts and the backends of Storage, for example `{ storage: { backends: ['opfs'] } }`. The default is the main thread with the default chain of backends.
- **Skips.** A rule reports `skip` when the runtime does not have an API that the rule needs. It also does this when the backend of Storage does not keep its data after a restart.
- **Isolation.** Each rule uses a database, a channel and a lock name of its own. So a run in a page does not change the data of an application. The suite removes its data at the end of each rule.
- **Ids of units.** The rules name the features by their full ids (`state/device`). The kernel rules KRN-40 to KRN-42 check what an addressable feature is.

### Device

#### STA-01 (must)

The status is `INITIALIZING` while a unit starts, and `IDLE` when all units run.

- **Procedure:** Start State with a unit whose `init` waits. Read the status of Device. Then let `init` end, and read the status again.
- **Expected:** The status is `INITIALIZING`, then `IDLE`.

#### STA-02 (must)

The status is `DEGRADED` while a unit is `FAILED`, is `DEGRADED`, or waits for a dependency.

- **Procedure:** Start State three times. Use a unit whose `init` throws, then a unit with a failed feature, then a unit that requires a missing unit.
- **Expected:** The status is `DEGRADED` each time.

#### STA-03 (must)

The status is `BUSY` while a unit is `BUSY`, and while the pending work is above the threshold.

- **Procedure:** Start State with `busyThreshold: 2` and a unit that can become `BUSY`. Make the unit `BUSY`, then `READY`. Then start three pieces of work, and end one.
- **Expected:** The status is `BUSY` with the busy unit and with three pieces of work. It is `IDLE` after the busy unit, with two pieces of work, and after the end of the third one.

#### STA-04 (must)

Device admits everything while `IDLE`, no `LOW` work while `DEGRADED`, and only `CRITICAL` work while `BUSY`.

- **Procedure:** Call `canAccept` with each importance while the status is `IDLE`, `BUSY` and `DEGRADED`.
- **Expected:** `IDLE` admits the four levels. `DEGRADED` admits `CRITICAL`, `HIGH` and `MEDIUM`. `BUSY` admits `CRITICAL`.

#### STA-05 (must)

`beginWork` records admitted work until `endWork`. It records nothing for work that Device refuses.

- **Procedure:** Start work while the status is `IDLE`. Make the status `BUSY`, and start more work with the importance `HIGH`. Then end the first work.
- **Expected:** The first call returns `true`, and `pending` has the work. The second call returns `false`, and `pending` does not change. After `endWork`, `pending` is empty.

#### STA-06 (must)

`online` and `visible` follow the environment.

- **Procedure:** Change the connection and the visibility of the environment three times.
- **Expected:** After each change, the state has the values of the environment.

#### STA-07 (must)

`setReachable(false)` makes `online` `false` while the environment is online. `setReachable(null)` removes the result.

- **Procedure:** In an online environment, call `setReachable` with `false`, `true`, `false` and `null`.
- **Expected:** `online` is `false` after `false`, and `true` after `true` and after `null`. `reachable` has the last value.

#### STA-08 (must)

After the stop, the status is `STOPPED`, and Device admits no work.

- **Procedure:** Start State, keep the control of Device, and stop the kernel. Read the status, and call `canAccept` with each importance.
- **Expected:** The status is `STOPPED`. Each call returns `false`, also for `CRITICAL`.

#### STA-09 (must)

A tab keeps its id after a reload.

- **Procedure:** Start State with a tab storage, read `tabId`, and stop. Start it again with the same storage.
- **Expected:** `tabId` is not empty, and it is the same both times.

#### STA-10 (must)

A duplicated tab gets an id of its own.

- **Procedure:** Start State with a tab storage. While it runs, start a second one with a copy of the storage. The runtime needs `BroadcastChannel`.
- **Expected:** The two ids are different.

#### STA-11 (must)

`tabs` is the number of open tabs, and it goes down when a tab closes.

- **Procedure:** Start State, then a second one, then stop the second one. The runtime needs `BroadcastChannel`.
- **Expected:** `tabs` is 1, then 2 in both tabs, then 1.

#### STA-12 (must)

With the reachability probe, any answer of the server counts as reached, and a failed request makes `online` `false`.

- **Procedure:** Start Device with the probe. Give an answer with the status 500, and call `check`. Make the request fail, and call `check`. Then disable the probe.
- **Expected:** `online` is `true` after the answer, `false` after the failure, and `true` without the probe. `reachable` is `true`, `false` and `null`.

#### STA-13 (must)

The probe sends no request on its own while the page is hidden or the environment is offline.

- **Procedure:** Start Device with the probe in an offline environment. Set it online and hidden. Then show it.
- **Expected:** The probe sends no request before the page is shown, and one request after that.

#### STA-14 (must)

The probe refuses a local host, a URL with a password, and a URL that is not `http:` or `https:`.

- **Procedure:** Make a probe with each of these: `localhost`, a name that ends in `.localhost`, `127.0.0.1`, `[::1]`, a URL with a user name and a password, an `ftp:` URL, and a path.
- **Expected:** Each call throws `ProbeUrlError`.

#### STA-52 (must)

Device shows the memory and the battery of the environment, and `null` when it does not give them. A low battery does not change the status.

- **Procedure:** Start Device, and read the state. Give the environment 4 GiB and a battery of 3 % that does not charge. Start Device again with a source that has no `memory` and no `battery`.
- **Expected:** `null` for both at the start, then the two values, with the same status. The source without the functions gives `null`.

### Settings

The rules use two settings: `nickname` of the kind `user`, and `volume` of the kind `device` with a check.

#### STA-15 (must)

A setting has its default until a change. A change applies at once, in `get` and in the view of the values.

- **Procedure:** Read the settings. Call `set`, and read the setting before the promise resolves. Then call `reset`.
- **Expected:** The defaults come first. The new value is there at once, `set` resolves to `true`, and `reset` gives the default.

#### STA-16 (must)

A value that fails the check of its setting throws `SettingValueError`, which is a `RangeError`, and changes nothing.

- **Procedure:** Call `set` with a wrong value, `set` with an unknown key, and `update` with one good and one wrong value.
- **Expected:** Each call throws `SettingValueError`. All settings keep their values.

#### STA-17 (must)

The settings come back after a restart.

- **Procedure:** Start State with an in-memory persistence, change two settings, and stop. Start it again with the same persistence.
- **Expected:** The settings have the changed values.

#### STA-18 (must)

A change goes to the other tabs as the broadcast `settings:changed`.

- **Procedure:** Change a setting, and read the packets that the kernel routed.
- **Expected:** A packet `settings:changed` has the key and the new value.

#### STA-19 (must)

For each setting, the newer change of two tabs wins. A wrong value from another tab never applies.

- **Procedure:** Change a setting. Send `settings:changed` from another unit three times: with an older time, with a newer time and a wrong value, then with a newer time and a good value.
- **Expected:** Only the last packet changes the setting.

#### STA-20 (must)

A tab that starts asks the open tabs with `settings:sync`. A tab with changes answers with `settings:state`.

- **Procedure:** Start State, and read the packets. Change a setting, and send `settings:sync` from another unit.
- **Expected:** The kernel routed `settings:sync` after the start, and `settings:state` with the changed setting after the question.

#### STA-21 (must)

When the server refuses a change, the setting goes back to its old value, and Settings reports the error.

- **Procedure:** Give a handler `save` that rejects. Sign a user in, and change a `user` setting.
- **Expected:** The new value applies at once. After the refusal, `set` resolves to `false`, the setting has its old value, and the error handler of the kernel got the error.

#### STA-22 (must)

On sign-in, the `user` settings come from the server. On sign-out, they go back to their defaults. The `device` settings stay.

- **Procedure:** Give a handler `load` that returns both settings. Change the `device` setting, sign a user in, then sign the user out and stop.
- **Expected:** `load` changes only the `user` setting. After the sign-out, it has its default, also in the persisted state. The `device` setting keeps the value of the change.

#### STA-23 (must)

The analytics commands read and change the grant of Consent. Settings keeps no copy.

- **Procedure:** Call `enableAnalytics`, and read Consent. Revoke the grant in Consent, and call `isAnalyticsEnabled`.
- **Expected:** Consent has the grant after `enableAnalytics`. `isAnalyticsEnabled` is `false` after the revocation.

### Storage

#### STA-24 (must)

A collection gives back the value that it got, and `undefined` for a key that it does not have.

- **Procedure:** Write a value with nested data, read it, write the same key again, and delete it.
- **Expected:** Each read gives the last value. The second write makes no second entry. A missing key and a deleted key give `undefined`.

#### STA-25 (must)

Two collections never share an entry, and `clear` removes the entries of one collection.

- **Procedure:** Write the same key in two collections, and clear the first one.
- **Expected:** Each collection has its own value. After `clear`, the first one is empty, and the second one keeps its entry.

#### STA-26 (must)

With a persistent backend, the entries come back after a restart.

- **Procedure:** Write an entry, stop, and start again with the same database. The backend must be persistent.
- **Expected:** The entry has its value.

#### STA-27 (must)

A value that does not match the schema throws `StorageValidationError`, and Storage does not store it.

- **Procedure:** Write a value that the schema of the collection refuses.
- **Expected:** `set` throws `StorageValidationError`, and the collection is empty.

#### STA-28 (must)

A batch writes all of its operations or none of them.

- **Procedure:** Run a batch with a write, a delete and a write that fails. Then run a batch with the first two operations.
- **Expected:** The first batch throws, and it changes no entry. The second batch changes both entries.

#### STA-29 (must)

Storage does not give back an entry after its time to live.

- **Procedure:** Write an entry with a short `ttl` and one with `ttl: null`. Wait until the first one expires.
- **Expected:** `get` and `entries` give only the second entry.

#### STA-30 (must)

A read of an old entry runs its migrations and stores the result.

- **Procedure:** Write an entry with version 1 of a collection. Read it with version 3, which has two migrations. Then call `migrate`.
- **Expected:** The read gives the value after both migrations. `migrate` finds no old entry.

#### STA-31 (must)

A collection with `maxEntries` keeps the newest entries.

- **Procedure:** Write three entries in a collection with `maxEntries: 2`.
- **Expected:** The collection has the last two entries.

#### STA-32 (must)

Nobody reads an encrypted entry without the keys.

- **Procedure:** Write an encrypted entry, and stop. Start without keys, and read it. Start with the keys, and read it. The backend must be persistent.
- **Expected:** The read without keys throws. The read with the keys gives the value.

#### STA-33 (must)

Storage gives no value for a corrupt entry. It removes the entry, reports an error and broadcasts `storage:corrupt`.

- **Procedure:** Write an entry, and read it with a `deserialize` that throws.
- **Expected:** The read gives `undefined`, and the entry is gone. The broadcast has the collection and the key. The error handler of the kernel got an error.

#### STA-34 (must)

An index gives the entries that have the value now, and not the entries that had it before.

- **Procedure:** Write two entries with an indexed field. Change the field of one entry, and delete the other one. Call `lookup` after each step.
- **Expected:** Each `lookup` gives the entries that have the value at that time.

#### STA-35 (must)

Each write calls the listeners of its collection. Storage broadcasts `storage:changed` without the value.

- **Procedure:** Subscribe to a collection. Write and delete in it, and write in another collection. Unsubscribe, and write again.
- **Expected:** The listener got the write and the delete of its collection, with `remote: false`. Each write has a broadcast, and no broadcast has the value.

#### STA-36 (must)

While Storage and Crypto use different keys, Storage refuses encrypted writes and reports `KeyMismatchError`.

- **Procedure:** Start Storage and Crypto with different keys. Write an encrypted entry and a plain entry. Then start both with the same keys, and write an encrypted entry.
- **Expected:** `keyCheck` is `mismatch`, the encrypted write throws `KeyMismatchError`, the error handler of the kernel got the same error, and the plain write works. With the same keys, `keyCheck` is `match`, and the encrypted write works.

#### STA-37 (must)

At the warning level of the quota, Storage broadcasts `storage:quota`.

- **Procedure:** Start Storage with the memory backend, a warning level of 0 and a critical level that it cannot reach.
- **Expected:** The broadcast has the level `warning`, and the state has the estimate.

### Sync

The rules declare the entity `todos` with handlers of their own, so they send no request.

#### STA-38 (must)

A change leaves the outbox only after its push handler confirms it.

- **Procedure:** Give a push handler that waits. Create an entity, and read the outbox. Then let the handler end.
- **Expected:** The outbox has the change while the handler waits, and it is empty after the answer. The handler got the id, the operation and the data of the change.

#### STA-39 (must)

After a transient failure, Sync pushes the change again with the same id.

- **Procedure:** Make the push handler fail with a network error, a status 503 and a status 429. Then let it pass.
- **Expected:** The handler got the same id four times. The outbox is empty, and no change is `failed`.

#### STA-40 (must)

Changes to one entity that were never sent become one change.

- **Procedure:** While offline, create and update one entity, update and remove a second one, and create and remove a third one.
- **Expected:** The outbox has a `create` with the last data, and a `delete`. It has nothing for the third entity.

#### STA-41 (must)

A change that was sent keeps its id and its data. A later change to the same entity waits for it.

- **Procedure:** Update an entity, and make the push fail with no answer. While offline, update the entity again. Then go online.
- **Expected:** The second change has another id. The handler gets the first change again with its first data, then the second change.

#### STA-42 (must)

After a permanent failure, Sync keeps the change as `failed`, reports it and broadcasts `sync:failed`. `retryFailed` sends it again.

- **Procedure:** Make the push handler fail one time with a status 422. Call `syncNow`, then `retryFailed`.
- **Expected:** `failed` is 1, the broadcast has the id of the change, and the error handler of the kernel got the error. `syncNow` does not push the change. `retryFailed` returns 1, and the handler gets the same id again.

#### STA-43 (must)

Sync resolves a conflict with the strategy of the entity: `server-wins`, `client-wins` or `merge`.

- **Procedure:** For each strategy, make the push handler answer with a conflict until the change has `force`.
- **Expected:** `server-wins` applies the remote data and pushes no more. `client-wins` pushes the local data with `force`. `merge` pushes the merged data with `force`.

#### STA-44 (must)

With the strategy `manual`, Sync keeps a conflict until `resolve`.

- **Procedure:** Make two conflicts, and call `syncNow`. Resolve one with `local` and the other one with `remote`.
- **Expected:** `conflicts` is 2, and `syncNow` does not push them. `local` pushes the change with `force`. `remote` applies the remote data.

#### STA-45 (must)

Sync applies the pulled changes, and pulls the next ones from the new cursor. A local change that waits wins over a pulled one.

- **Procedure:** Update an entity with a push handler that fails. Give a pull handler that returns a change of the same entity and one of another entity. Call `syncNow` two times.
- **Expected:** The first pull gets the cursor `null`, and the second one gets the cursor of the first answer. Sync applies only the change of the other entity.

#### STA-46 (must)

Sync pushes nothing while the platform is offline or Sync is paused. It sends the outbox after that.

- **Procedure:** Update an entity while offline, wait for the status, call `syncNow`, and go online. Call `pause`, update another entity, wait for the status, call `syncNow`, and call `resume`.
- **Expected:** The status is `OFFLINE`, then `PAUSED`, with no push. Each change goes out after the connection comes back or after `resume`.

#### STA-47 (must)

With a persistent Storage, the outbox comes back after a restart.

- **Procedure:** Create an entity while offline, and stop. Start online with the same database. The backend must be persistent.
- **Expected:** The push handler gets the change with the same id.

#### STA-48 (must)

Two tabs with one outbox push each change one time.

- **Procedure:** Start State two times with the same database, both offline. Create five entities in the first one. Set both online at the same time. The backend must be persistent, and the runtime needs Web Locks.
- **Expected:** The push handlers of the two tabs together get each id one time.

#### STA-49 (must)

On sign-out, Sync wipes the outbox and the cursors, so the next user never sends them.

- **Procedure:** Sign a user in, and pull one time. Go offline, update an entity, and sign out. Sign another user in, and go online.
- **Expected:** The outbox is empty, in memory and in its collection. The push handler gets nothing, and the pull handler gets the cursor `null`.

#### STA-51 (must)

A change goes out only while the user who made it is signed in, also when the session ended while Sync was off. A guest does not wait for it, and another user never sends it.

- **Procedure:** Sign in a user, and make a change offline. Turn Sync off, end the session, and turn Sync on again with a connection. Make a change as a guest, then sign in another user. Do the first steps again with this user, and sign the same user in at the end.
- **Expected:** The server gets the change of the guest, and at the end the change of the user who came back. It never gets the change of the first user.

#### STA-50 (must)

The outbox is pending work in Device until the server confirms it, with one entry for each entity type.

- **Procedure:** While offline, update two entities of one type and one entity of another type. Then go online.
- **Expected:** `pending` of Device has two entries, with the counts 2 and 1 in their labels. After the push it has no entry.

## Security (`SEC`)

The suite checks the build of `@webkrnl/security` that it ships in. It boots Crypto, Consent and Auth many times, with small stand-ins for Storage, Network and the hub. It needs no browser and no server.

- **The hosts of Crypto.** The option `crypto` gives the hosts, for example `{ crypto: { hosts: ['dedicated', 'virtual'] } }`. The default is the main thread.
- **Skips.** A rule reports `skip` when the runtime does not have IndexedDB, Web Locks or `BroadcastChannel`, and the rule needs it.
- **Isolation.** Each rule uses a key database of its own, and the suite removes it at the end of the rule. The refresh of Auth uses the Web Lock of the platform. So in a page, a refresh of the application and a rule can wait for each other for a moment.
- **Ids of units.** The rules name the features by their full ids (`security/auth`). The kernel rules KRN-40 to KRN-42 check what an addressable feature is.

### Crypto

#### SEC-01 (must)

`decrypt` gives back the text of `encrypt`. Two tokens of the same text are different, and each one names its key.

- **Procedure:** Encrypt one text two times. Decrypt both tokens.
- **Expected:** The two tokens are different, and none has the text. Both give the text back. A token starts with `v1` and the id of the active key.

#### SEC-02 (must)

A changed token, a token of an unknown key and another text do not `decrypt`.

- **Procedure:** Decrypt a token with one changed bit, a token with another key id, and a plain text.
- **Expected:** Each call throws.

#### SEC-03 (must)

`verifyHmac` is true only for the data and the tag that belong together.

- **Procedure:** Make a tag. Verify it with the data, with other data, with one changed bit, and verify a text that is not a tag.
- **Expected:** `true` for the first call and `false` for the others.

#### SEC-04 (must)

A signature verifies only for its data, with verify and with the exported public key outside the platform.

- **Procedure:** Sign a text. Verify it with `verify`, with other data and with one changed bit. Then import the result of `publicKey` in WebCrypto, and verify the signature there.
- **Expected:** `true`, `false` and `false` from `verify`. `true` from WebCrypto. The signature names the `kid` of the public key.

#### SEC-05 (must)

`hash` gives the standard digest in hexadecimal, with SHA-256 as the default.

- **Procedure:** Hash "abc" with the default, SHA-256, SHA-384 and SHA-512.
- **Expected:** The digests of the standard FIPS 180-4.

#### SEC-06 (must)

No secret key can be exported: the stored keys are not extractable, and the public key has no private part.

- **Procedure:** Read the records of the key database. Read the public key.
- **Expected:** No stored key is extractable. The public key has no member `d`. The rule reports `skip` without IndexedDB.

#### SEC-07 (must)

`rotate` makes a new active key and broadcasts `crypto:keys-changed`. The old tokens, tags and signatures stay valid.

- **Procedure:** Make a token, a tag and a signature. Rotate the three keys. Use the old token, tag and signature.
- **Expected:** Each rotation changes the active key and broadcasts `rotated` with the purpose and the key id. A new token names the new key. The old token, tag and signature are valid.

#### SEC-08 (must)

After `forget` nobody reads the old data again, also not after a restart. Crypto makes new keys and broadcasts `crypto:keys-changed`.

- **Procedure:** Encrypt a text, rotate, and call `forget`. Decrypt the token, then restart with the same key database and decrypt it again.
- **Expected:** Both calls throw. The last broadcast is `forgotten`. Crypto encrypts and decrypts new text.

#### SEC-09 (must)

With IndexedDB, the keys come back after a restart, the rotated ones included.

- **Procedure:** Encrypt a text, rotate, encrypt another text, and restart with the same key database.
- **Expected:** `persistent` is `true`. The active keys are the same, and both tokens decrypt. The rule reports `skip` without IndexedDB.

#### SEC-10 (must)

The same key material gives the same keys on each device, and `previousEncrypt` reads the data of an older key.

- **Procedure:** Start two platforms with the same material and with a key database for each. Then start a third one with a new encryption key and the first one in `previousEncrypt`.
- **Expected:** The second platform reads the token and the tag of the first one, and has the same key ids. The third one reads the token, and its active key is the new one.

#### SEC-11 (must)

Crypto does not start with an encryption key that is not 32 bytes.

- **Procedure:** Start Crypto with an encryption key of 16 bytes.
- **Expected:** Crypto is `FAILED`, and the cause of its reported error names the correct length.

#### SEC-12 (must)

With the source fetch, Crypto gets its key material from the URL at the start.

- **Procedure:** Start Crypto with the source `fetch` and a `data:` URL with key material. Start another one with the same material.
- **Expected:** The two have the same key ids.

#### SEC-13 (must)

What one tab rotates or forgets, the other tabs follow, and a forgotten key never comes back.

- **Procedure:** Start two platforms with one key database. Rotate in the first one, and decrypt a new token in the second one. Forget in the first one. Rotate in the second one, and restart.
- **Expected:** The second platform decrypts the new token. After `forget` it has the new keys, broadcasts `forgotten`, and does not decrypt an old token. The old token does not decrypt after the restart. The rule reports `skip` without IndexedDB or `BroadcastChannel`.

### Consent

#### SEC-14 (must)

Without a decision only the category `necessary` has the grant, and nobody can revoke this one.

- **Procedure:** Start Consent with three categories. Read the grants. Grant all, then revoke `necessary` and all.
- **Expected:** Only `necessary` has the grant, at the start and at the end. The other two are open questions. An unknown category has no grant.

#### SEC-15 (must)

A decision changes the grant at once and answers the question. A decision about an unknown category throws, and changes nothing.

- **Procedure:** Grant and revoke a category. Then set a category together with an unknown one.
- **Expected:** Each call says if it changed the grant, and the grant changes at once. The last call throws `ConsentCategoryError`, and changes nothing.

#### SEC-16 (must)

Consent refuses a list of categories without `necessary`.

- **Procedure:** Create Consent with a list that has no `necessary`.
- **Expected:** The call throws `ConsentCategoryError`.

#### SEC-17 (must)

`consent:changed` has only the decisions that change a grant. A first "no" is a decision, but it changes no grant.

- **Procedure:** Answer "no" to a new category. Answer the same again with a "yes" to another category. Revoke all.
- **Expected:** The first answer is recorded, with no broadcast. Then there are two broadcasts, each with the one category that changed.

#### SEC-18 (must)

The decisions come back after a restart.

- **Procedure:** Make two decisions, and restart with the same persistence.
- **Expected:** The grants are the same, and no question is open.

#### SEC-19 (must)

A decision about an older policy version does not count, and Consent asks again.

- **Procedure:** Grant all. Restart with the next `policyVersion`.
- **Expected:** Only `necessary` has the grant, and the other categories are open questions. A new decision counts.

#### SEC-20 (must)

The newer decision of two tabs wins. A decision about `necessary` or an unknown category never applies.

- **Procedure:** Make a decision at the time 1000. Bring a decision of another tab from the time 999, then decisions from the time 1001, also about `necessary` and an unknown category.
- **Expected:** The older decision changes nothing. The newer ones apply, but not the ones about `necessary` and the unknown category.

#### SEC-21 (must)

A tab that starts asks the open tabs with `consent:sync`. A tab with decisions answers with `consent:state`.

- **Procedure:** Start Consent. Bring `consent:sync` from another tab before and after a decision.
- **Expected:** Consent sends `consent:sync` one time at the start. It answers with `consent:state` only after the decision.

#### SEC-22 (must)

The decisions belong to the device, so they stay after a sign-out.

- **Procedure:** Sign in, grant a category, and sign out.
- **Expected:** The grant stays.

#### SEC-43 (must)

Consent shows the state of each browser permission that it follows, also after a change. A permission that the browser does not know is `unsupported`.

- **Procedure:** Start Consent with a permission source that knows `camera` only. Follow `camera` and an unknown name. Change `camera` to `denied`, and stop.
- **Expected:** `camera` is `prompt`, then `denied`. The unknown name is `unsupported`, and Consent reports no error. A name that Consent does not follow is `unknown`. No listener stays after the stop.

#### SEC-44 (must)

A browser permission never changes a grant, and a grant never changes a permission.

- **Procedure:** Start Consent with a granted `camera`, and read the grants. Change `camera` to `denied`, and grant all categories.
- **Expected:** The granted permission gives no grant. The denied permission takes no grant away, and it stays `denied`.

### Auth

#### SEC-23 (must)

login signs the user of the handler in. A failed login throws the error of the handler, and nobody is signed in.

- **Procedure:** Log in with a name that the handler refuses, then with a good one.
- **Expected:** The first login throws the same error object, with the status `UNAUTHENTICATED` and no token. The second one gives the user, the status `AUTHENTICATED` and the token.

#### SEC-24 (must)

No token is in the view of Auth or in a packet.

- **Procedure:** Watch the view during a login, an elevation, a refresh and a sign-out. Read all packets.
- **Expected:** No access token, refresh token or elevation token is in the view, in the answer of `elevate` or in a packet.

#### SEC-25 (must)

After too many failed logins, login throws `AuthLockedError` without a call of the handler, until the lock ends.

- **Procedure:** Fail two logins with `maxAttempts: 2`. Log in with a good name before and after the end of the lock.
- **Expected:** The login during the lock throws `AuthLockedError`, and the handler gets no call. The login after it is good, and the count of failed logins is 0.

#### SEC-26 (must)

With Storage, the session is in an encrypted collection, and the user stays signed in after a restart.

- **Procedure:** Log in with a stand-in for Storage. Restart with the same entries.
- **Expected:** The collection has `encrypt: true`. After the restart the user is signed in with the same token, and the login handler gets no call.

#### SEC-27 (must)

With `persist: false`, Auth stores no session.

- **Procedure:** Log in and refresh with `persist: false` and a stand-in for Storage.
- **Expected:** `persistent` is `false`, and Storage has no entry.

#### SEC-28 (must)

Auth refreshes the access token a short time before it expires, not earlier, and at the start when the stored one expired.

- **Procedure:** Log in with a token that expires a short time after `refreshBeforeMs`. Log in with a token of 30 days. Start with a stored token that expired.
- **Expected:** The first token changes without a call. The token of 30 days does not change at once (one timer of the platform waits for 24.8 days at most). The stored session gets a new token, also in Storage.

#### SEC-29 (must)

One refresh runs at a time, and all callers get its result.

- **Procedure:** Refresh without a session. Then log in, and call `refresh` three times at the same moment.
- **Expected:** `false` without a session. Then three times `true`, with one call of the handler.

#### SEC-30 (must)

Two tabs with one stored session send one refresh, and both use its token.

- **Procedure:** Start two platforms with the same stored session. Refresh in both at the same moment.
- **Expected:** The handler gets one call, and both platforms have its token. The rule reports `skip` without Web Locks.

#### SEC-31 (must)

A refresh tries again after a transient failure. After a refusal of the server or the last try, the status is `EXPIRED`, and Auth reports the error.

- **Procedure:** Refresh with a handler that fails two times (offline, `503`) and then succeeds. Refresh with a handler that answers `401`, and with one that answers `503` each time, with `retries: 2`.
- **Expected:** The first refresh is good after 3 calls. `401` gets 1 call and `503` gets 3. Then `refresh` gives `false`, the status is `EXPIRED`, the broadcast is `expired`, and Auth reports the error.

#### SEC-32 (must)

logout removes the session from memory and from Storage and tells the other tabs, also when the logout handler fails.

- **Procedure:** Log in with a stand-in for Storage. Sign out with a logout handler that fails.
- **Expected:** The handler gets the session. There is no user, no token, no permission and no stored session. The broadcasts are `login` and `logout`, and Auth reports the error.

#### SEC-33 (must)

An answer to a refresh that comes after a sign-out or after a new login does not change the session.

- **Procedure:** Start a refresh, and sign out before the server answers. Do it again, with the login of another user after the sign-out.
- **Expected:** After the answer there is no session, in memory and in Storage. In the second case, the session is the one of the other user.

#### SEC-34 (must)

A sign-out in another tab signs this tab out. A sign-in in another tab loads its session from Storage.

- **Procedure:** Log in. Bring `auth:changed` with a sign-out from another tab. Put a session of another user in Storage, and bring `auth:changed` with a sign-in.
- **Expected:** This tab signs out. Then it has the user and the token of the stored session.

#### SEC-35 (must)

Without a stored session, Auth asks the `restore` handler at the start. A stored session comes first.

- **Procedure:** Start without a stored session, and with one, with a `restore` handler.
- **Expected:** Without a stored session, the user comes from the handler, and the session is stored. With one, the handler gets no call.

#### SEC-36 (must)

When `restore` gives null or fails, or when a sign-out comes before its answer, the user stays signed out. It does not count as a failed login.

- **Procedure:** Restore with a handler that gives `null`, and with one that fails, with `maxAttempts: 1`. Start a restore, and bring a sign-out of another tab before the answer.
- **Expected:** Each time `restore` gives `false`, and the status is `UNAUTHENTICATED`. There is no failed login and no lock. Auth reports the error of the handler.

#### SEC-37 (must)

Network sends the access token only to the protected origins, and only while a user is signed in.

- **Procedure:** Send requests to the protected origin, to another origin, and to a host name that starts with the protected one. Then send one to a URL that has the protected origin in its query. Send one before the login and one after the sign-out.
- **Expected:** Only the request to the protected origin after the login has the header `authorization`.

#### SEC-38 (must)

After a 401, Auth refreshes the token one time, and Network sends the request again. A request of a handler never starts a refresh.

- **Procedure:** Send a request to a server that refuses the first token. The refresh handler uses Network too. Then refresh with a server that refuses the refresh.
- **Expected:** The server gets the request, the refresh without a token, and the request with the new token. The refused refresh starts no other refresh.

#### SEC-39 (must)

The checks use the user of the session: every permission, one of the roles, and at least the level.

- **Procedure:** Check requirements without a user, with a user, and with a user that has the permission `*`.
- **Expected:** `false` without a user. With a user, each permission is necessary, one of the roles is sufficient, and the level is a minimum. `*` gives each permission, and no role.

#### SEC-40 (must)

An elevation gives its permissions until it expires.

- **Procedure:** Elevate for 500 ms. Check the permission before and after the end.
- **Expected:** The permission and the token are there until the end. After it they are gone, also from the view.

#### SEC-41 (must)

An elevation belongs to one user: it ends with a sign-out and with the login of another user, and a late answer is dropped.

- **Procedure:** Elevate, and refresh. Ask for another elevation, and change the user before the server answers, with a sign-out and without one.
- **Expected:** The elevation stays after the refresh. The late answer throws `AuthNotSignedInError`. The next user has no elevation.

#### SEC-42 (must)

`elevate` throws `AuthNotSignedInError` without a user, and `AuthElevationUnavailableError` without a handler.

- **Procedure:** Call `elevate` without a user, then with a user and without an `elevate` handler.
- **Expected:** `AuthNotSignedInError`, then `AuthElevationUnavailableError`.

## Transport (`TRN`)

Two suites of `@webkrnl/transport/conformance` check these rules.

- **`runTransportConformance(options?)`** checks the build of `@webkrnl/transport` that it ships in, with the rules `TRN-01` to `TRN-41` and `TRN-49`. It boots the Queue, the Notification Center, the hub, Network and Realtime many times. It uses small stand-ins for Device, Storage, the hub page and the server. It needs no browser, no server and no network, and it skips no rule.
- **`runConformance({ url, http?, token? })`** checks a realtime server, with the rules `TRN-42` to `TRN-48`. It returns a list with `id`, `rule`, `passed` and `detail`.
- **Ids of units.** The rules name the features by their full ids (`transport/queue`). The kernel rules KRN-40 to KRN-42 check what an addressable feature is.

### Queue

#### TRN-01 (must)

A request brings back the answer of its target. When the target throws, the sender gets that error, and the Queue does not send the packet again.

- **Procedure:** Send a request to a unit that answers, and one to a unit that throws a `RangeError`.
- **Expected:** The first request gives the answer. The second one throws the `RangeError`. The unit got each packet one time.

#### TRN-02 (must)

A `CRITICAL` packet goes at once. The others go by importance, and in the order of arrival when it is the same.

- **Procedure:** Set `maxActive: 1`, and send a packet that does not end. Send four packets with the importance `LOW`, `MEDIUM`, `HIGH` and `HIGH`, then a `CRITICAL` one. End the first packet.
- **Expected:** The `CRITICAL` packet arrives while the first one runs. Then the two `HIGH` packets arrive in the order of arrival, then `MEDIUM`, then `LOW`.

#### TRN-03 (must)

Packets with the same `orderingKey` arrive one at a time, in the order of arrival, also when their importance is different.

- **Procedure:** Send three packets with one `orderingKey` and the importance `MEDIUM`, `LOW` and `HIGH`.
- **Expected:** They arrive in the order of arrival, and never two at the same time.

#### TRN-04 (must)

A packet for a unit that does not run waits, and arrives when the unit runs again.

- **Procedure:** Suspend a unit, and send a packet to it. When the Queue waits for a retry, resume the unit.
- **Expected:** The packet does not arrive while the unit is suspended. It arrives after the resume, and the send ends.

#### TRN-05 (must)

A packet that runs out of retries is a dead letter, and its sender gets the error. A replay delivers it.

- **Procedure:** Set `retries: 0`. Suspend a unit, and send a packet to it. Resume the unit, and replay the dead letter.
- **Expected:** The send throws `UnitUnavailableError`. There is one dead letter with the reason `undeliverable`. After the replay the packet arrives, and there is no dead letter.

#### TRN-06 (must)

A packet whose `ttl` has passed does not arrive. It is a dead letter with the reason `expired`.

- **Procedure:** Hold up the Queue. Send a packet with a short `ttl` and one with a long `ttl`. Move the clock after the first limit, and continue.
- **Expected:** The first send throws `PacketExpiredError`, and its dead letter has the reason `expired`. The second packet arrives.

#### TRN-07 (must)

When `maxDepth` packets wait, the Queue refuses the next one with the reason `overflow`, but never a `CRITICAL` one.

- **Procedure:** Set `maxDepth: 1`, and hold up the Queue with one packet. Send two more packets, then a `CRITICAL` one.
- **Expected:** The last normal packet throws `QueueRejectedError` with the reason `overflow`. The other ones arrive.

#### TRN-08 (must)

Targets that never answer do not stop the packets for the other units.

- **Procedure:** Set `maxActive: 2` and a short `slotMs`. Send four packets to a unit that never answers, then one to another unit.
- **Expected:** The packet to the other unit arrives.

#### TRN-09 (must)

When Device does not admit the importance, the Queue refuses the packet with the reason `admission`. An admitted packet is pending work until it settles.

- **Procedure:** Use a stand-in for Device that does not admit `LOW`. Send a `LOW` packet, then a `MEDIUM` one.
- **Expected:** The first send throws `QueueRejectedError` with the reason `admission`. Device gets one work item for the other packet, and its end when the packet settles.

#### TRN-10 (must)

A sign-out wipes the dead letters, in memory and in Storage. A packet from before the sign-out does not become one later.

- **Procedure:** Sign in. Make a dead letter, which goes to Storage. Hold up the Queue, and send a packet with a short `ttl`. Sign out, move the clock after the limit, and continue.
- **Expected:** The dead letter is gone from the view and from Storage. The expired packet does not become a dead letter.

#### TRN-11 (must)

The view `trails` has each settled packet, with its outcome and every step of its way.

- **Procedure:** Send one packet, and read the view `trails`.
- **Expected:** One entry with the target, the outcome `completed` and the steps `sent`, `enqueued`, `dispatched`, `delivered` and `completed`.

#### TRN-12 (must)

When the Queue stops, a packet that waits ends with the reason `stopped`. No sender waits for ever.

- **Procedure:** Set `maxActive: 1`, and hold up the Queue with one packet. Send another one, and stop the kernel.
- **Expected:** The send throws `QueueRejectedError` with the reason `stopped`.

#### TRN-13 (must)

A broadcast that arrives two times from another tab is delivered one time. A request and a Tab broadcast from another tab are refused.

- **Procedure:** Bring a Window broadcast to `ingest` two times. Bring a Tab broadcast, and an envelope with a target.
- **Expected:** `ingest` gives `true`, then `false`, and the subscriber gets the broadcast one time. The other two throw `QueueRejectedError` with the reason `scope`.

### Notification Center

#### TRN-14 (must)

Each subscriber of a broadcast gets a copy of its own, one time. The sender does not get its own broadcast.

- **Procedure:** Send a broadcast from a unit that also subscribes to it. Two other units subscribe, and each one changes its payload.
- **Expected:** Each of the two units gets the original payload one time. The sender gets nothing.

#### TRN-15 (must)

A subscriber that throws, or that never answers, does not hold up the others. Its delivery is `failed`.

- **Procedure:** Send a broadcast to a subscriber that never answers, one that throws, and one that works. Do it again with a short `deliveryTimeoutMs`.
- **Expected:** The third subscriber gets each broadcast. The second broadcast ends, and its outcomes are `failed`, `failed` and `delivered`.

#### TRN-16 (must)

Only the publishers of an event can send it, and only its subscribers get it. In strict mode an unknown event is refused.

- **Procedure:** Use a catalog with `strict: true`: an event of another publisher, and an event for one subscriber. Send both, and an event that is not in the catalog.
- **Expected:** The event of another publisher and the unknown event throw `BroadcastRejectedError`. Only the named subscriber gets the other one.

#### TRN-17 (must)

A subscription in code gets the broadcasts by priority, only those that its filter accepts, and not more than `maxExecutions`. After its end it gets none.

- **Procedure:** Subscribe four listeners: with a low priority, with `maxExecutions: 1`, with a high priority and a filter, and one that ends after the first broadcast. Send two broadcasts.
- **Expected:** Each listener gets only its broadcasts, in the order of the priorities.

#### TRN-18 (must)

After `failureThreshold` failures in a row a subscriber gets no broadcast. After `resetTimeoutMs` it gets one, and a success closes the circuit.

- **Procedure:** Set `failureThreshold: 2`. Send four broadcasts to a subscriber that throws. Move the clock after `resetTimeoutMs`, repair the subscriber, and send two more.
- **Expected:** The subscriber gets two of the first four broadcasts, and both of the last two. The outcomes are `failed` two times, `skipped` two times, and `delivered` two times.

#### TRN-19 (must)

A broadcast goes to the relay of its scope, one time, and not to the relay of another scope. A broadcast from another tab does not go back.

- **Procedure:** Attach a relay for `window` and one for `global`. Send a Window broadcast, and bring one from another tab.
- **Expected:** The Window relay gets the first broadcast one time. The Global relay gets nothing. The subscriber gets both.

### Hub

#### TRN-20 (must)

A Window broadcast reaches the subscribers of every tab one time, and does not come back to its own tab.

- **Procedure:** Connect two tabs to one hub. Send a Window broadcast in each tab. The hub also delivers the first one again to both tabs.
- **Expected:** Each tab gets each broadcast one time. Two envelopes go through the hub.

#### TRN-21 (must)

Only Window broadcasts go through the hub. A request and a Tab broadcast never leave the tab, and never come in.

- **Procedure:** Send a Tab broadcast and a request in the tab. Bring a request, a Tab broadcast, an invalid envelope and a Window broadcast from the hub.
- **Expected:** Nothing leaves the tab. Of the envelopes of the hub, only the Window broadcast arrives.

#### TRN-22 (must)

While the hub does not answer, broadcasts wait. After the connection they go out in their order.

- **Procedure:** Start with a hub that does not answer. Send two Window broadcasts. After the second try to connect, let the hub answer.
- **Expected:** No envelope goes out before the connection. After it, both go out in their order.

#### TRN-23 (must)

When the hub stops to answer the pings, the tab connects again by itself.

- **Procedure:** Connect. Let the hub stop to answer, and let it answer again.
- **Expected:** The connection ends and comes back without a call. A broadcast of the hub then arrives.

#### TRN-24 (must)

The hub page lets in only the allowed origins, and its policy allows only its own script and these parents.

- **Procedure:** Ask for the answer for seven origins with the patterns `https://site.test` and `https://*.site.test`. Make the hub page. Make a page with no origin, with `*`, with `https://*` and with an origin that contains a directive.
- **Expected:** Only the site and its subdomain with `https:` and the same port are allowed. The policy has the hash of the script and the two patterns, and nothing else. The wrong lists throw `HubConfigError`.

### Network

#### TRN-25 (must)

A request sends its query and its body, and brings back the data by content type. An error status throws `HttpError`, except with `allowErrorStatus`.

- **Procedure:** Send a `POST` with a query and an object. Get a plain text. Get a status 404 with and without `allowErrorStatus`.
- **Expected:** The server gets the query, the JSON and its content type. The data is an object, then a text. The status 404 throws `HttpError`, and with the option it gives the data.

#### TRN-26 (must)

Network tries again only when it is safe: a `GET`, or a request with an `idempotencyKey`. It waits as long as `Retry-After` says.

- **Procedure:** Use a server that answers `503` with `Retry-After: 0` each first time, and a very long backoff. Send a `GET`, a `POST` with an `idempotencyKey` and a `POST` without one.
- **Expected:** The first two are good after two attempts, and both attempts of the `POST` have the same key. The last one throws `HttpError` after one attempt.

#### TRN-27 (must)

The time limit ends a request with `NetworkTimeoutError`, and an abort with `RequestAbortedError`, also while the body arrives.

- **Procedure:** Use a server that never answers, and one that sends the headers but never ends the body. Send a request with a short `timeoutMs` to each one. Send another one to each, and call `abortAll`.
- **Expected:** `NetworkTimeoutError` for the time limit, and `RequestAbortedError` for the abort, in both cases.

#### TRN-28 (must)

Identical `GET` requests in flight share one fetch, and each caller gets data of its own. Requests with other headers or options do not share.

- **Procedure:** Send four `GET` requests at the same moment: one normal, two with `allowErrorStatus`, and one that also has another header. One caller changes its data.
- **Expected:** The server gets three requests. The normal caller gets the `HttpError`. The change of one caller is not in the data of the other one.

#### TRN-29 (must)

At most `maxConcurrent` requests run at the same time. The others wait, and the more important ones go first.

- **Procedure:** Set `maxConcurrent: 1`. Send requests with the importance `MEDIUM`, `LOW`, `HIGH` and `CRITICAL`.
- **Expected:** The server gets one request. After its answer it gets `CRITICAL`, `HIGH` and `LOW`.

#### TRN-30 (must)

`cache-first` uses a fresh entry without a request. `network-first` falls back to the entry. An old entry with an `ETag` costs only a `304`. A caller cannot change the cache.

- **Procedure:** Get a resource with an `ETag` with `cache-first`, and again. Move the clock after the time to live, and get it again. Let the server fail, and get it with `network-first`. The caller changes its data after each answer.
- **Expected:** The second answer comes from the cache with no request. The third one costs a `304`. The last one comes from the cache. The data in the cache does not change.

#### TRN-31 (must)

Offline, a request fails at once with `OfflineError` and does not reach the server, except when the cache can answer.

- **Procedure:** Get a resource with `network-first`. Use a stand-in for Device that says offline. Get the resource and another one.
- **Expected:** The first one comes from the cache. The other one throws `OfflineError`, also with `cache-only`. The server gets no request.

#### TRN-32 (must)

After `threshold` failures the breaker of an origin refuses the requests. After `cooldownMs` one trial goes out. A trial without an outcome does not block the origin.

- **Procedure:** Set `threshold: 2`, and fail two requests. Send another one. Move the clock after `cooldownMs`, and send a trial that hangs. Send one more, abort the trial, and repair the server.
- **Expected:** `CircuitOpenError` for the third request and for the one during the trial. After the abort the next request goes out, and the ones after it too.

#### TRN-33 (must)

An interceptor can change a request, and can ask for it one more time, but not for ever. After its end it does nothing.

- **Procedure:** Add an interceptor that sets a header and asks for the request again on a `401`. Use a server that always answers `401`. Remove the interceptor, and send another request.
- **Expected:** The server gets the first request two times, each with a new header. It gets the last request one time, without the header.

#### TRN-34 (must)

A sign-out aborts the requests of the user and wipes the cache, in memory and in Storage. An answer from before the sign-out is not stored after it.

- **Procedure:** Sign in, and get a resource with `cache-first`. Start a request that hangs, and one whose answer waits in an interceptor. Sign out, then let the interceptor continue.
- **Expected:** Both requests throw `RequestAbortedError`. The cache has no entry, in memory and in Storage, also not the one of the late answer.

### Realtime

#### TRN-35 (must)

A message goes to the listeners of its topic only. The listeners of one topic share one subscription, which ends with the last of them.

- **Procedure:** Subscribe two listeners to one topic, and one to another topic. Send a message to the first topic. End one listener, and send another message. End the other listener.
- **Expected:** Each listener gets the messages of its topic. The server gets one `subscribe` for the first topic, and one `unsubscribe` after the last listener ended.

#### TRN-36 (must)

After a lost connection the socket opens again by itself, subscribes to every topic again, and sends what waited, in order.

- **Procedure:** Subscribe to a topic. Close the socket from the server, and refuse new ones. Publish two messages. Accept new sockets.
- **Expected:** The socket opens again without a call. The server gets the two messages in order, and the listener gets the next message of its topic.

#### TRN-37 (must)

When no pong comes within `heartbeatTimeoutMs`, the socket is replaced at once. It does not wait for a close event.

- **Procedure:** Use a server that does not answer a `ping`, and a socket that never tells that it is closed.
- **Expected:** The client opens a second socket.

#### TRN-38 (must)

A Global broadcast reaches the subscribers of another device one time, also when the server delivers it two times. It waits in the outbox until the server acknowledges it.

- **Procedure:** Connect two devices to a server that sends each envelope two times and does not acknowledge. Send a Global broadcast. After the second try, let the server acknowledge.
- **Expected:** The other device gets the broadcast one time. The outbox has the envelope until the server acknowledges it.

#### TRN-39 (must)

A Global broadcast without a connection waits in the outbox. With Storage it survives a restart, and goes out later.

- **Procedure:** Start without a connection, with a stand-in for Storage. Send a Global broadcast, and stop. Start again with the same entries and with a connection.
- **Expected:** The server gets the broadcast after the restart. Then the outbox is empty, in memory and in Storage.

#### TRN-40 (must)

A sign-out wipes the outbox, in memory and in Storage, and the publishes that wait. Nothing of the user goes out later.

- **Procedure:** Sign in without a connection, with a stand-in for Storage. Send a Global broadcast and a publish. Sign out, then let the socket open, and send one of each again.
- **Expected:** The outbox is empty after the sign-out, in memory and in Storage. The server gets only the two packets from after it.

#### TRN-49 (must)

A Global broadcast that waits goes out only while its user is signed in, also when the session ended while Realtime was off. A guest does not wait for it, and another user never sends it.

- **Procedure:** Sign in a user, and broadcast while the socket cannot open. Turn Realtime off, end the session, and turn Realtime on again with a server that answers. Broadcast as a guest, then sign in another user. Do the first steps again with this user, and sign the same user in at the end.
- **Expected:** The server gets the broadcast of the guest, and at the end the one of the user who came back. It never gets the broadcast of the first user.

#### TRN-41 (must)

When the socket cannot open, Global broadcasts go out and come in over HTTP, and each one arrives one time.

- **Procedure:** Start two devices with `global.http` and a server that refuses sockets. Send Global broadcasts from the first one.
- **Expected:** The other device and the first one get each broadcast one time, and the outbox becomes empty.

### The wire protocol of a server

#### TRN-42 (must)

A `ping` gets a `pong`.

- **Source:** [WIRE-PROTOCOL](WIRE-PROTOCOL.md).
- **Procedure:** Send the frame `ping`.
- **Expected:** The client gets the frame `pong`.

#### TRN-43 (must)

The server acknowledges each accepted envelope with its `messageId`.

- **Source:** [WIRE-PROTOCOL](WIRE-PROTOCOL.md).
- **Procedure:** Publish a valid Global envelope.
- **Expected:** The sender gets the frame `ack` with the `messageId`.

#### TRN-44 (must)

The other subscribers of a topic get the envelope, and the sender does not.

- **Source:** [WIRE-PROTOCOL](WIRE-PROTOCOL.md).
- **Procedure:** Subscribe two clients to `platform:global`. Publish an envelope from one of them.
- **Expected:** The other client gets it. The sender does not.

#### TRN-45 (must)

An envelope on `platform:window:<id>` reaches only the subscribers of the same id.

- **Source:** [WIRE-PROTOCOL](WIRE-PROTOCOL.md).
- **Procedure:** Subscribe two clients to the topics of two different window ids. Publish an envelope on the first topic.
- **Expected:** Only the client of the first topic gets it.

#### TRN-46 (must)

The server does not forward and does not acknowledge an invalid envelope.

- **Source:** [WIRE-PROTOCOL](WIRE-PROTOCOL.md).
- **Procedure:** Publish an envelope with an empty `eventId`.
- **Expected:** No client gets it, and there is no `ack`.

#### TRN-47 (must)

`POST <http>/publish` acknowledges the envelope, and the subscribers get it.

- **Source:** [WIRE-PROTOCOL](WIRE-PROTOCOL.md).
- **Procedure:** Publish an envelope over HTTP. This rule runs only with the option `http`.
- **Expected:** The answer has `ack` with the `messageId`, and a client with a socket gets the envelope.

#### TRN-48 (must)

`GET <http>/poll` gives a cursor, and the next poll with the cursor gives the envelopes after it.

- **Source:** [WIRE-PROTOCOL](WIRE-PROTOCOL.md).
- **Procedure:** Poll without a cursor, publish an envelope, and poll with the cursor. This rule runs only with the option `http`.
- **Expected:** The first answer has a cursor. The second one has the envelope.

## Diagnostics (`DGN`)

`runDiagnosticsConformance(options?)` of `@webkrnl/diagnostics/conformance` checks the build of `@webkrnl/diagnostics` that it ships in. It boots the Logger and Analytics many times, with small stand-ins for Consent, Storage, Device, Settings, Network, the Queue and the server.

- **Runtimes.** All rules run in Node and in the browsers, except `DGN-21`. It needs a page that can hide, so it reports `skip` in Node. In a browser it sends the event `pagehide` to the page, so run the suite in a page of its own.
- **Not covered.** The copy of the entries to the console (the option `console`), because a rule would have to replace the console of the application.

### Logger

#### DGN-01 (must)

The Logger keeps an entry only at or above the level of its subsystem, or the global level. The levels stay after a reload.

- **Procedure:** Log entries below and at the default level. Set a global level and the level of one subsystem, log again, and reset the level. Use a subsystem with the name `constructor`. Start a new kernel with the same persistence.
- **Expected:** Only the entries at or above the level that applies are in `views.entries`. `log` returns `null` for the others. After the reload, `isEnabled` gives the same answers.

#### DGN-02 (must)

An entry has its level, message, subsystem, component, time, session, trace and context. No other entry has its id, also not after a reload with the same session id.

- **Procedure:** Start the Logger two times with the same Storage and the same `sessionId`. Log two entries each time.
- **Expected:** The first entry has every field that the caller gave, the time of the kernel clock and the session id. The four ids are different, and Storage has four entries.

#### DGN-03 (must)

The context of an entry is a copy without secrets. No value in it makes log throw, and Storage can hold the copy.

- **Procedure:** Log a context with secret keys at each depth, a circular value, a `bigint` and a function. Add an invalid `Date`, a `Map`, an `Error` and a getter that throws. Change an array of the context after that. Then use a `Map` and a broken proxy as the context.
- **Expected:** `log` does not throw. `structuredClone` can copy the entry, and no secret value is in it. The change does not reach the entry.

#### DGN-04 (must)

The memory of the Logger has a limit for entries and for traces. The oldest go first, and the state counts them.

- **Procedure:** Start the Logger with `maxEntries: 2` and `maxTraces: 1`. Log three entries, and record two trails. Call `clear`.
- **Expected:** The two newest entries and the newest trace stay, and `dropped` is 1. After `clear`, the counts are 0.

#### DGN-05 (should)

query selects entries by level, subsystem, time, trace and text, and limit keeps the newest. export gives the same entries as JSON or as text.

- **Procedure:** Log three entries with other levels, subsystems, times and traces. Call `query` with each criterion, and `export` in both formats.
- **Expected:** Each call gives only the entries that match, the oldest first. `limit: 0` gives none.

#### DGN-06 (must)

The Logger records each packet of the Queue and each broadcast of the Notification Center, also when they start later. A failure is also an entry, and one trace id gives both.

- **Procedure:** Start the Logger with stand-ins for the Queue and the Notification Center. Turn the second one off and on, then the Logger. Give packets, a failed packet and a broadcast with a failed delivery.
- **Expected:** The Logger stops to observe while it is off. After that, `trace` gives one record for each packet of the trace. It also gives an `ERROR` entry for the failed packet, and a `WARN` entry for the failed delivery.

#### DGN-07 (must)

A sink gets each entry one time, in order, also the newest entries from before it came. An entry that it refuses does not stop the next ones.

- **Procedure:** Start the Logger with `sinkCapacity: 2`. Log three entries, bind a sink, and log three more. The sink throws for one of them. Unbind it, log one entry, and bind it again.
- **Expected:** The sink gets the two newest entries from before, and each later one, one time and in order. The error is reported one time.

#### DGN-08 (must)

With Storage, the entries stay after a reload, also those from before Storage came. An entry that Storage refuses is reported, and the next ones are stored. With persist false nothing is stored.

- **Procedure:** Turn Storage off, log three entries, and turn it on. Storage refuses one of them. Log one more. Start again with `persist: false`, and then with the defaults.
- **Expected:** Storage has the three other entries, and one error is reported. `history` gives them after the reload. Nothing of the start with `persist: false` is there.

#### DGN-09 (must)

A sign-out wipes the entries and the traces, in memory, in the buffers and in Storage. An entry from before the sign-out does not come back later.

- **Procedure:** Sign in, log an entry, and record a trail. Log an entry whose write is slow, and sign out before it lands. Do it again while Storage is off. Then bind a sink.
- **Expected:** The entries and the traces are gone from the memory, the buffers and Storage. The slow entry does not come back. The sink gets only what came after the last sign-out.

#### DGN-10 (must)

While the Logger is off, its commands do not throw and log keeps nothing. After it starts again, the counts are right.

- **Procedure:** Log an entry, and turn the Logger off. Call each command of the control that you have. Turn the Logger on, and log again.
- **Expected:** No command throws, and `log` returns `null`. After the start, the state counts the entries that are in memory.

#### DGN-26 (must)

A report of the browser becomes one entry of the subsystem `browser`. An equal report makes no second entry, and no URL in an entry has a query or a hash.

- **Procedure:** Start the Logger with a report source. Send a CSP violation two times, with two line numbers. Send it from a policy that only reports, and send a deprecation. The URLs have a query.
- **Expected:** Three entries, with the type of the report as `componentId`. The blocked action is `ERROR`, and the others are `WARN`. No entry has the query.

#### DGN-27 (must)

The Logger keeps at most `maxReports` different browser reports, and starts again after a sign-out. A Logger that is off follows no reports.

- **Procedure:** Start the Logger with `maxReports: 2`. Send three different reports, sign out, and send one again. Switch the Logger off.
- **Expected:** Two entries before the sign-out, and one after it. The source has no listener while the Logger is off.

### Analytics

#### DGN-11 (must)

Analytics collects nothing and sends nothing without the analytics grant of Consent.

- **Procedure:** Record an event, a counter, a gauge and a histogram before the user answers, after a "no", and after the grant. Call `flush` each time.
- **Expected:** The buffer is empty and nothing is sent before the grant. After it, one batch goes out.

#### DGN-12 (must)

A revoke deletes the buffer and the waiting batches, in memory and in Storage, also when Analytics or Storage is off at that time. A later grant does not send them.

- **Procedure:** Let one batch wait in Storage and one event in the buffer, and revoke the grant. Do it again with a revoke while Analytics is off, and again while Storage is off. Then grant, and let the server answer.
- **Expected:** The buffer, the waiting batches and Storage are empty each time. The server gets only the event from after the last grant.

#### DGN-13 (must)

The sample is decided one time for each session. A session outside the sample collects nothing.

- **Procedure:** Start Analytics with `sampleRate: 0.5` and a random source that gives 0.49. Change the source to 0.5. Revoke and grant, then sign out.
- **Expected:** The first session is in the sample until its end. The next session is not, and it collects nothing.

#### DGN-14 (must)

A batch has the sums of the counters, the last gauges, the summaries of the histograms and the events in order. It has an id of its own and the id of the session.

- **Procedure:** Record two values of a counter and of a gauge, five values of a histogram with `maxHistogramValues: 4`, and two events. Send two batches.
- **Expected:** The first batch has the sum, the last gauge, the summary of four values and the events in order. The second batch has only what came later. The batch ids are different, and the session id is the same.

#### DGN-15 (must)

A batch goes out when batchSize events wait, after each flushIntervalMs, and before a flush ends. An empty batch never goes out.

- **Procedure:** Record three events with `batchSize: 2`. In a second kernel, record two events with a short `flushIntervalMs`, and wait for each one. In a third kernel, call `flush` without an event, and record and flush an event some steps later.
- **Expected:** The first two events go out as one batch, and the third one waits. The timer sends one batch for each event, and never an empty one. When the second `flush` ends, the server has the event.

#### DGN-16 (must)

A batch that fails, or that gets no answer in time, waits and goes out again with the same id. The batches go one after another, in order.

- **Procedure:** Let the server answer 503 and 429, and then not at all. After that, let it accept, record a second event, and call `flush` two times at once.
- **Expected:** The batch goes out again with the same id each time, and before the second batch. At the end nothing waits, and `lastError` is `null`.

#### DGN-17 (must)

A batch that the server refuses for good does not stop the next ones. It is dropped, counted and reported.

- **Procedure:** Let the server answer 413 for one batch, and accept the next one.
- **Expected:** The first batch goes out one time. It is dropped, counted in `dropped`, reported and deleted from Storage. The next batch goes out.

#### DGN-18 (must)

With Network, a batch is a POST in the background with a low importance, and the batch id is its Idempotency-Key.

- **Procedure:** Start Analytics with an `endpoint` and a stand-in for Network. Send one batch.
- **Expected:** Network gets one `POST` to the endpoint, with `importance: 'LOW'`, `background: true`, and the batch id as `idempotencyKey`.

#### DGN-19 (must)

While the platform is offline, the batches wait. They go out when it is online again.

- **Procedure:** Start with a Device that is offline. Record and flush two events. Go online.
- **Expected:** Nothing is sent while offline. Both batches go out after the connection, in order.

#### DGN-20 (must)

With Storage, the waiting batches stay after a reload, in order. More than maxStored batches do not wait: the oldest go first, and are counted. A damaged one does not stop the others.

- **Procedure:** Start with `maxStored: 2` and a server that fails. Send three batches. Add two damaged batches to Storage. Start again with a server that accepts.
- **Expected:** The oldest batch is dropped and counted. After the reload the two others go out in order. The damaged ones are not sent, and Storage is empty.

#### DGN-21 (must)

When the page hides, each batch goes out as a beacon, the buffer too. A batch that the browser refuses waits.

- **Procedure:** Let one batch wait and one event in the buffer. Send the event `pagehide` to the page. The browser accepts two beacons and refuses the third one. The rule reports `skip` without a page, for example in Node.
- **Expected:** Two beacons have the two batches. The refused batch waits, and goes out with the next `flush`.

#### DGN-22 (should)

With the data saver, or a bandwidth mode that is not FULL, a batch goes out only when it is full. It does not go out after an interval.

- **Procedure:** Start with `dataSaver: true`, then with `bandwidthMode: 'MINIMAL'`. Use `batchSize: 2` and a short `flushIntervalMs`. Record one event, wait for several intervals, and record a second one.
- **Expected:** Nothing goes out before the second event. Then one batch has both.

#### DGN-23 (must)

The properties of an event are a copy that JSON can hold. No value makes track throw. A metric that is not a finite number is reported and left out.

- **Procedure:** Record an event with a circular value, a `bigint`, a function and a getter that throws. Change a property after that. Record a counter, a gauge and a histogram with `NaN` or `Infinity`. Send, and record one more event.
- **Expected:** No command throws. Both events arrive, and the change does not reach the event. The three wrong metrics are reported, and are not in the batch.

#### DGN-24 (must)

A sign-out deletes the buffer and the waiting batches, in memory and in Storage, and starts a new session. Another user after Analytics was off has the same effect. A send of the old session does not hold up the new one.

- **Procedure:** Sign in. Let one batch wait for a server that never answers, and one event in the buffer. Sign out, and record an event as a guest. Do it again, but change the user while Analytics is off.
- **Expected:** The buffer, the waiting batches and Storage are empty after each change. The server gets the event of the guest at once, with a new session id, and the event of the last user. It gets no event of the other two.

#### DGN-25 (must)

While Analytics is off, its commands do not throw and nothing is collected. The buffer from before goes to Storage, and goes out after the next start.

- **Procedure:** Record an event, and turn Analytics off. Call the commands of the control that you have. Turn Analytics on.
- **Expected:** No command throws. The first event goes to Storage, and goes out after the start with the session id that it had. Nothing from the time in between is there.

#### DGN-28 (must)

The profiler measures only while Analytics collects, and one work at a time. When the grant goes away during the work, the result is deleted, also when the grant comes back.

- **Procedure:** Add the profiler to Analytics. Profile a work without the grant. Give the grant, and profile a work that profiles another one. Then revoke the grant and give it again during a work.
- **Expected:** No profile starts without the grant. The two works in one make one profile, and one event `profile` with the name of the outer work. The last profile ends, and Analytics has no event of it.

#### DGN-29 (must)

The work under the profiler runs one time and gives its own result or error, also when the profiler fails.

- **Procedure:** Profile a work that succeeds and a work that throws. Do this with a profiler that does not start, with one that fails at its end, and with none.
- **Expected:** Each work gives its own result or its own error, and runs one time.

## Branding (`BRD`)

`runBrandingConformance(options?)` of `@webkrnl/branding/conformance` checks the build of `@webkrnl/branding` that it ships in. It boots Translation and the Design System many times, with small stand-ins for Settings, Storage, Device, Network, the root element and the media queries.

- **Runtimes.** All rules run in Node and in the browsers. In a browser, Translation compiles the catalogs in its worker. The suite does not change the page.
- **Not covered.** The functions `renderThemeCss` and `renderThemeScript`. The tests of the package check them on real elements.

### Translation

#### BRD-01 (must)

The locale is the first preferred one that the application supports, or its language. The chain goes from it to its parents and the default locale, and the direction follows it.

- **Procedure:** Start Translation with other lists of device languages. Use a known one, one with a region that is not supported, and a language without a region. Then use one with a script and a region, a right-to-left one, and wrong tags.
- **Expected:** The state has the expected locale, chain and direction each time.

#### BRD-02 (must)

t finds a key in the first locale of the chain that has it. It looks in all loaded namespaces, or in the one that the caller names. A key can have any name.

- **Procedure:** Load catalogs for three locales of the chain and for two namespaces. Ask for keys that only some of them have, for an empty text, and for a key with the name `constructor`.
- **Expected:** Each key gives the text of the first locale that has it. With a namespace, only this namespace counts. `has` is `false` for `toString`.

#### BRD-03 (must)

A message has arguments, plural, selectordinal and select, also inside each other. The plural category comes from the locale, an exact number wins, and other is the default.

- **Procedure:** Format plurals in Polish, a plural with an offset and exact numbers in English, ordinals, and a `select` with a `plural` in it. Give the values `constructor` and `toString` to the `select`. Leave one argument out.
- **Expected:** Each text has the right form. The value `toString` uses `other`. An argument that is not given shows as its name in braces.

#### BRD-04 (must)

Numbers, dates and times in a message have the format of the locale of this message, also when the message comes from a fallback locale.

- **Procedure:** Format a number, an integer, a percentage, an amount, a date and a time in German. Format a `bigint` that a `number` cannot hold. Then use a message of the English fallback in German.
- **Expected:** The texts are equal to the ones of `Intl` for the locale of the message. The large number has all its digits.

#### BRD-05 (must)

An apostrophe quotes the syntax of a message. A message with an error, or with a value that has no format, is reported, and gives its key. The other messages of the catalog work.

- **Procedure:** Load a catalog with a quoted text, one good message, and five messages with an error. The errors are an open brace, an unknown type, no `other`, a repeated option and a wrong currency code. Then give a wrong date to a good message.
- **Expected:** The start reports the five messages. They give their keys, and the good message works. The wrong date is reported, and gives the key.

#### BRD-06 (must)

The text of a parameter is escaped for HTML, unless escapeParams is false. The text of the catalog is not escaped.

- **Procedure:** Give a parameter with `<`, `>`, `&` and both quotation marks to a message that has HTML of its own, also inside a `select`. Do it again with `escapeParams: false`.
- **Expected:** The parameter is escaped, and the HTML of the message is not. With `escapeParams: false`, nothing is escaped.

#### BRD-07 (must)

A missing key gives the key. It is counted and broadcast one time for each locale. In strict mode t throws.

- **Procedure:** Ask two times for a key that no catalog has. Change the locale, and ask again. Do it again with `strict: true`.
- **Expected:** `t` gives the key. `missing` is 2, and there is one broadcast for each locale. In strict mode, `t` throws `MissingTranslationError`.

#### BRD-08 (must)

setLocale loads the catalogs of the new chain, changes the state, and broadcasts the change one time. A wrong tag is refused, and changes nothing.

- **Procedure:** Call `setLocale` two times with a right-to-left locale, and then with a wrong tag.
- **Expected:** The text, the locale and the direction change. Each catalog loads one time, and there is one broadcast. The wrong tag throws `LocaleTagError`, and the locale stays.

#### BRD-09 (must)

With Settings, the setting locale decides, also when it changes later, and setLocale writes it. The value null gives the choice back to the device.

- **Procedure:** Start with a stand-in for Settings that has the setting `locale`. Change the setting, call `setLocale`, and call `setLocale(null)`.
- **Expected:** The text follows the setting each time. `setLocale` writes the setting. After `null`, the locale of the device is active.

#### BRD-10 (must)

A catalog comes from the options, then from load, then from the URL. A source without the catalog gives the turn to the next one.

- **Procedure:** Put one catalog in the options, one in `load`, and two on the server. One namespace has a `/` in its name. Storage has an old catalog for the one of `load`.
- **Expected:** Each text comes from the first source that has the catalog. `load` and the server get only the calls that are necessary. The URL is encoded.

#### BRD-11 (must)

With Storage, a catalog of the server serves at once after a reload, also offline. Translation asks the server with the ETag, and a new version replaces the old one. A damaged one is loaded again.

- **Procedure:** Open five pages with one Storage and a server that waits. The server has a new version for the third page, and fails for the fifth one. Then damage the entry in Storage.
- **Expected:** From the second page on, the text is there before the server answers. The requests have the `ETag`. The third page changes to the new version, and Storage keeps it. The damaged entry is loaded again.

#### BRD-12 (must)

A catalog that fails is reported, does not stop the others, and is loaded again at the next need. A server that does not answer does not hold up the start.

- **Procedure:** Let one of two namespaces fail, repair it, and call `loadNamespace`. Then start with a server that does not answer, and let it answer later.
- **Expected:** The other namespace works, and the error is in `lastError` and reported. After the repair, the text is there. The start ends after `startWaitMs`, and the text comes with the answer.

#### BRD-13 (must)

loadNamespace adds a namespace, and unloadNamespace removes this one only, also while it loads or compiles. Above maxCatalogs, the catalogs that nobody needs leave the memory.

- **Procedure:** Load a namespace with a `/` in its name, and unload the one that has the same end. Unload a namespace while its catalog loads, and another one while its catalog compiles. Then use `maxCatalogs: 3` and change the locale four times.
- **Expected:** Only the unloaded namespaces are gone, and they do not come back. The catalog that nobody used for the longest time is the one that loads again. The catalog of the default locale stays.

#### BRD-14 (must)

A catalog that the application adds replaces the one in use at once. A late answer of the server does not replace it.

- **Procedure:** Call `addCatalog` while the server has not answered, and let it answer. Add a second one. Then add one with a wrong locale.
- **Expected:** The added text is there at once, and stays after the answer. The second one replaces it. The wrong locale throws `LocaleTagError`.

#### BRD-15 (must)

The format commands follow the active locale. While Translation is off, a command that needs it throws TranslationNotRunningError.

- **Procedure:** Call each format command in German, and again after a change to Swedish. Then turn Translation off, and call `t` of the control that you have.
- **Expected:** The texts are equal to the ones of `Intl` for the active locale. While Translation is off, `t` throws `TranslationNotRunningError`.

#### BRD-16 (must)

When the platform is online again, Translation loads the catalogs that failed, and asks the server about the stored ones that it could not check.

- **Procedure:** Start offline, with one catalog in Storage and one that is only on the server. Go online. Then go offline and online again.
- **Expected:** Both new texts are there after the connection. The second change sends no request, because nothing is missing.

### Design System

#### BRD-17 (must)

A preference with the value system follows the device, also when the device changes. Each other value wins over the device.

- **Procedure:** Start on a device without preferences. Change the three media queries. Then choose the opposite values with `setAppearance`.
- **Expected:** The theme follows the device first, and the choice of the user after that.

#### BRD-18 (must)

The root gets each token as a custom property, with the values of the active modes. The font scale changes only the font sizes, and reduced motion makes the durations 0ms.

- **Procedure:** Use a small token set with a value for each mode. Change the color scheme, the contrast, the density, the font scale and the motion, one after the other.
- **Expected:** After each change, the custom properties of the root and the command `value` have the values of the active modes.

#### BRD-19 (must)

The root gets the theme as attributes, before the start ends. The direction and the language come from Translation. Without it, the direction of the page stays.

- **Procedure:** Start on a page with `dir="rtl"` and a scheduler that never writes, then on a page with `dir="auto"`. Start again with Translation, and change its locale to Arabic.
- **Expected:** The attributes are there when the start ends. The two directions stay without Translation. With it, `dir` and `lang` follow the locale.

#### BRD-20 (must)

setAppearance refuses an unknown preference or value, and then changes nothing. With Settings it writes the settings, and a change of the settings changes the theme.

- **Procedure:** Call `setAppearance` with a wrong value next to a good one, with numbers out of range, and with unknown names, such as `constructor`. Then use a stand-in for Settings, call `setAppearance`, and change a setting.
- **Expected:** Each wrong call throws `AppearanceValueError`, and the theme stays. With Settings, the setting has the new value, and the theme follows a change of the settings.

#### BRD-21 (must)

A preview changes the theme and is not saved. Its end gives the saved theme back, and the end of an older preview changes nothing.

- **Procedure:** Start a preview, and a second one. End the first one, then the second one.
- **Expected:** The theme shows the preview, and the saved preferences stay. The end of the first preview changes nothing. The end of the second one gives the saved theme back.

#### BRD-22 (must)

Each change of the theme is broadcast one time, with the new theme. A preference that does not change the theme is not broadcast.

- **Procedure:** Set the color scheme that the device already has, then the other one two times, and then the font scale.
- **Expected:** There are two broadcasts, each with the new theme.

#### BRD-23 (must)

token and value refuse an unknown token. A token set with a wrong name, or with a mode value that has no base value, is refused at the start.

- **Procedure:** Ask for a token that does not exist, and for `constructor`. Start with a token set that has a wrong name, and with one that has a mode value without a base value.
- **Expected:** Each one throws `DesignTokenError`.

#### BRD-24 (must)

The saved preferences go to the storage of the head script. A storage that is full or blocked does not change the theme.

- **Procedure:** Change two preferences, and read the entry for the head script. Do it again with a storage that throws.
- **Expected:** The entry has the saved preferences. With the other storage, the theme changes and nothing throws.

#### BRD-25 (must)

When the Design System stops, the page keeps its theme and nothing listens to the device. A command that needs it throws DesignSystemNotRunningError.

- **Procedure:** Choose the dark scheme, and turn the Design System off. Call `setAppearance` of the control that you have.
- **Expected:** The page stays dark, and no listener is on the media queries. `setAppearance` throws `DesignSystemNotRunningError`.

#### BRD-26 (should)

The built-in colors for text have the contrast that WCAG 2.2 asks for: 4.5 in each color scheme, and 7 with more contrast.

- **Procedure:** Compute the contrast of six pairs of built-in colors, in both color schemes and both contrasts.
- **Expected:** Each pair has at least 4.5, and at least 7 with more contrast.

## What the rules do not cover yet

There are no rules yet for a storage backend that the application gives.

## Design patterns (`PAT`)

A conforming unit uses these patterns. A pattern is advice, not a rule, so it has no test.

### PAT-01: Define a subsystem with `defineSubsystem`

- **When:** each subsystem of a package or an application.
- **How:** give the definition to `defineSubsystem`, and let it infer the types. The readable keys come from the policy literal.
- **Anti-pattern:** explicit type arguments on `defineSubsystem`. They lose the readable keys, so `views.state` gets a wider type.

### PAT-02: Build the control with `createControlInterface`

- **When:** every `control(ctx)`.
- **How:** `createControlInterface(ctx, { commands })`. It adds `views.state` from the policy, and it checks the parts.
- **Anti-pattern:** a control whose state view returns `ctx.state.get()`. It shows the private keys (UNIT-06 fails).

### PAT-03: Bind late with `ctx.watch`

- **When:** a unit uses a subsystem that can start after it, or stop before it.
- **How:** declare the dependency as `optional`, keep the writes in a `LateBinding`, and bind in the listener of `ctx.watch`.
- **Anti-pattern:** a required dependency on a subsystem that the unit can work without. The unit then stays off while that subsystem is off.

### PAT-04: Wipe the user data with `watchSignOut`

- **When:** the unit keeps any data of the signed-in user.
- **How:** an optional dependency on `security/auth`, and `watchSignOut(ctx, wipe)` in `init`. The wipe resets the state keys, clears the collections, and empties the memory and the processors.
- **Anti-pattern:** a wipe that the application does for the unit. Only the unit knows all that it keeps.

### PAT-05: Keep the I/O in `*.io.ts`

- **When:** code calls a browser API, the network, storage or a timer that the runtime owns.
- **How:** put that code in `<module>.io.ts`, and return a cleanup function where you can.
- **Anti-pattern:** a `fetch` or an `indexedDB.open` in a utility file. Tests then need the real API.

### PAT-06: Throw typed errors

- **When:** any failure.
- **How:** an error class in `<module>.error.ts` that extends `Error` and has a readonly `name`. The function has a `@throws` tag.
- **Anti-pattern:** a returned `Result` object, or a thrown string. The library throws, and the application chooses its own style.

### PAT-07: Check values at the boundary

- **When:** a value comes from outside the unit: a packet, the wire, storage, or the arguments of a public command.
- **How:** a validator `isX` or `assertX` in `<module>.schema.ts`, used where the value enters.
- **Anti-pattern:** a cast (`as IX`) of a value from outside. A wrong value then fails far from its source.

### PAT-08: Extend a subsystem with `withFeatures`

- **When:** an application adds state, processors or behavior to a subsystem of WebKrnl.
- **How:** give features to the `features` option of `createX`, which calls `withFeatures`. A feature changes the state of its parent only through the commands of the parent.
- **Anti-pattern:** a feature with the id of a built-in feature. `withFeatures` refuses it (KRN-30). To remove a built-in feature, disable it.

### PAT-09: Keep a feature plain

- **When:** you add a feature to a subsystem.
- **How:** write it with `defineUnit`. Give it a `scope` and a `kind` (with `defineSubsystem`) only for one of these reasons. Its broadcasts need another scope, it must receive packets, or its packets must show its own id. Or it must renew with the page alone, or nobody can turn it off.
- **Anti-pattern:** a feature with a scope "for later". Each address is a contract: other units can name it, so you cannot move the feature without a break.
