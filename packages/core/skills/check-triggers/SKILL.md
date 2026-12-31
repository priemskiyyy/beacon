---
name: check-triggers
description: "Use when deciding when a Beacon checks for updates with @priemskiyyy/beacon: at startup, when the app or tab comes back to the foreground, when the network returns, on a timer or when a push says something changed, and when tuning throttling, backoff and expiry checks. Also use to replace hand-written AppState, visibilitychange or setInterval checks. Not for reading or acting on what a check found (beacon-runtime, route-commands)."
metadata:
  purpose: "Teach the one scheduler Beacon offers, so applications check at startup and on meaningful moments through one gate instead of hand-wired timers and AppState listeners."
  type: core
  library: "@priemskiyyy/beacon"
  library_version: "0.2.1"
sources:
  - src/triggers/checkOn.ts
  - src/triggers/foreground.ts
  - src/triggers/browser/reconnect.ts
  - priemskiyyy/beacon:docs/triggers.md
requires:
  - beacon-runtime
---

# Check on the right moments

This skill builds on beacon-runtime. Beacon has no timer and subscribes to nothing, so when to check is the application's call. `checkOn` from `@priemskiyyy/beacon/triggers` is the scheduler: it checks once when each session opens, then whenever a trigger offers a reason. Every check goes through one gate that joins, throttles and backs off. It imports no SDK: you pass a Pulse, NetInfo or a source in. A Pulse, from `@priemskiyyy/pulse`, says whether the app or the page is in the foreground.

## Rules

- Call `checkOn` once at the app entry, outside any component (Setup).
- Pass a Pulse to `foreground`, and start it once at the app entry with `pulse.start()` (Setup).
- On the web, import `reconnect` from `@priemskiyyy/beacon/triggers/browser` (Setup).
- On React Native, pass NetInfo to the `reconnect` of `@priemskiyyy/beacon/triggers` (Check on foreground, reconnect and a timer in React Native).
- Never call `beacon.check()` from an event listener or a timer: pass the matching trigger (Common Mistakes).
- Keep `foreground` beside `interval`, because the timers of a backgrounded app or hidden tab are throttled.
- Tune timing on the gate, never inside a trigger, and let `checkOn` make the startup check (Tune the gate, not the triggers).
- Turn a push into an `invalidation` trigger (Let a push say "look again").

## Setup

```ts
// src/pulse.ts
import { Pulse } from "@priemskiyyy/pulse";
import { browser } from "@priemskiyyy/pulse/browser";

export const pulse = new Pulse({ adapter: browser() });
```

```ts
import { checkOn, foreground, interval } from "@priemskiyyy/beacon/triggers";
import { reconnect } from "@priemskiyyy/beacon/triggers/browser";
import { beacon } from "src/beacon";
import { pulse } from "src/pulse";

pulse.start();

export const stopChecks = checkOn(beacon, {
  triggers: [
    foreground({ source: pulse }),
    reconnect(),
    interval({ every: 10 * 60_000 }),
  ],
});
```

- `checkOn` subscribes to `beacon.status`. With `onExpiry: true` it also subscribes to each route's state.
- It installs its triggers each time a session opens, including the session `replaceScope` restarts, and removes them when the session ends.
- So it can be called before or after `start()`, and before a framework provider mounts.
- It answers a stop that removes every listener and timer. Checking is a reaction of the whole app, so call it once at the app entry, outside any component.

Every trigger, and the reason its checks carry:

| Trigger                            | Checks when                                                               | Reason         |
| ---------------------------------- | ------------------------------------------------------------------------- | -------------- |
| `foreground({ source, minAway? })` | a started Pulse says the app returned from the background                 | `foreground`   |
| `reconnect({ netInfo })`           | NetInfo was seen not connected and now is                                 | `reconnect`    |
| `interval({ every, jitter? })`     | `every` milliseconds after the last check of the gate settled             | `interval`     |
| `reachReconnect({ condition })`    | a Reach condition goes from unmet to met                                  | `reconnect`    |
| `invalidation({ source })`         | anything with `subscribe(listener)` calls back; the payload is never read | `invalidation` |
| browser `reconnect({ target? })`   | the window fires its `online` event                                       | `reconnect`    |

## Core Patterns

### Check on foreground, reconnect and a timer in React Native

Use this in a native app, where the Pulse reads `AppState` and `reconnect` takes NetInfo.

```ts
// src/pulse.ts
import { Pulse } from "@priemskiyyy/pulse";
import { browser } from "@priemskiyyy/pulse/browser";
import { reactNative } from "@priemskiyyy/pulse/react-native";
import { AppState, Platform } from "react-native";

export const pulse = new Pulse({
  adapter:
    Platform.OS === "web"
      ? browser()
      : reactNative({ appState: AppState, platform: Platform.OS }),
});
```

```ts
import {
  checkOn,
  foreground,
  interval,
  reconnect,
} from "@priemskiyyy/beacon/triggers";
import NetInfo from "@react-native-community/netinfo";
import { beacon } from "src/beacon";
import { pulse } from "src/pulse";

pulse.start();

export const stopChecks = checkOn(beacon, {
  triggers: [
    foreground({ source: pulse, minAway: 30_000 }),
    reconnect({ netInfo: NetInfo }),
    interval({ every: 30 * 60_000, jitter: 0.2 }),
  ],
  backoff: { first: 10_000, max: 15 * 60_000 },
});
```

- The Pulse already handles the `AppState` traps: an iOS dialog (`inactive` and back) is not a return.
- A web build needs `browser()`. `reactNative()` alone stays `unknown` there without an error, and no return is checked.
- Each Android pause is `background`, so each return from it counts.
- `reconnect` ignores NetInfo's first call, so a launch while online is not a reconnect.
- `@react-native-community/netinfo` is the app's own dependency.

### Let a push say "look again"

Use this when a push channel, another tab or any source with `subscribe` knows that something changed.

```ts
import { checkOn, invalidation } from "@priemskiyyy/beacon/triggers";
import type { Subscribable } from "@priemskiyyy/beacon/triggers";
import { beacon } from "src/beacon";

declare const releaseChannel: Subscribable;

export const stop = checkOn(beacon, {
  triggers: [invalidation({ source: releaseChannel })],
});
```

- The check reads the authority, so a push cannot offer a release the authority did not publish.

### Tune the gate, not the triggers

Use this to throttle, back off or skip checks for every trigger at once.

```ts
import { checkOn, foreground, interval } from "@priemskiyyy/beacon/triggers";
import { beacon } from "src/beacon";
import { pulse } from "src/pulse";

export const stopChecks = checkOn(beacon, {
  triggers: [foreground({ source: pulse }), interval({ every: 30 * 60_000 })],
  minInterval: 5_000,
  backoff: { first: 10_000, max: 15 * 60_000 },
  whileFresh: "skip",
  onExpiry: true,
});
```

| Option               | Default       | Effect                                                                                                                                                        |
| -------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `minInterval`        | 5,000         | Signals within it of the last start wait and become one start.                                                                                                |
| `backoff`            | `false`       | After a failure, wait `first` milliseconds, doubling up to `max`. Retry by itself up to `attempts` times, 3 by default. The `jitter` share is 0.2 by default. |
| `startup`            | `true`        | `false` leaves the first check of each session to something else.                                                                                             |
| `whileFresh: "skip"` | off           | Drops `foreground` and `interval` signals while every route has fresh evidence that expires.                                                                  |
| `onExpiry: true`     | off           | Checks when a route's evidence goes from fresh to expired.                                                                                                    |
| `random`             | `Math.random` | The jitter source. Pass a fixed one in tests.                                                                                                                 |

- Signals in one moment share one read.
- A `reconnect` checks with `mode: "after-current"`. It skips the backoff wait, but not `minInterval`.
- While `foreground` reports the app away, also in an app that started in the background, `interval` is paused, and after the return it waits its full delay again.
- `interval` throws `INVALID_CONFIGURATION` for an `every` that is not a positive whole number.

### Write a trigger

Use this for a moment no shipped trigger covers, such as the user opening the About page.

```ts
import { checkOn } from "@priemskiyyy/beacon/triggers";
import type { BeaconTrigger } from "@priemskiyyy/beacon/triggers";
import { beacon } from "src/beacon";

declare const router: {
  subscribe(listener: (path: string) => void): () => void;
};

const aboutPageOpened: BeaconTrigger = (target) =>
  router.subscribe((path) => {
    if (path === "/about") {
      target.signal("manual");
    }
  });

export const stopChecks = checkOn(beacon, { triggers: [aboutPageOpened] });
```

- A trigger is `(target) => stop`.
- Call `target.signal(reason)` to offer a check.
- `target.clock`, `target.random` and `target.setAway(away)` are there when needed.
- Return a function that removes everything the trigger subscribed to or armed.

## Common Mistakes

### HIGH: Hand-written AppState listeners

Wrong:

```ts
import { AppState } from "react-native";
import { beacon } from "src/beacon";

AppState.addEventListener("change", (state) => {
  if (state === "active") {
    beacon.check({ reason: "foreground" });
  }
});
```

Correct:

```ts
import { checkOn, foreground } from "@priemskiyyy/beacon/triggers";
import { beacon } from "src/beacon";
import { pulse } from "src/pulse";

export const stop = checkOn(beacon, {
  triggers: [foreground({ source: pulse })],
});
```

Every `active` checks, on each iOS permission dialog and control-center swipe. The listener also runs while no session is open, where the check settles as `failed` with `NOT_STARTED`. Source: docs/triggers.md#foreground.

### HIGH: `setInterval` around `beacon.check()`

Wrong:

```ts
import { beacon } from "src/beacon";

setInterval(() => {
  beacon.check({ reason: "interval" });
}, 10 * 60_000);
```

Correct:

```ts
import { checkOn, foreground, interval } from "@priemskiyyy/beacon/triggers";
import { beacon } from "src/beacon";
import { pulse } from "src/pulse";

export const stopChecks = checkOn(beacon, {
  triggers: [foreground({ source: pulse }), interval({ every: 10 * 60_000 })],
});
```

A raw timer keeps firing while the app is backgrounded or no session is open, never backs off, and checks again right after a foreground check. `interval({ every })` restarts from each settled check of the gate and pauses while a trigger reports the app away. Source: docs/triggers.md#interval.

### HIGH: Calling `checkOn` from a component

Wrong:

```tsx
import { checkOn, foreground } from "@priemskiyyy/beacon/triggers";
import { useEffect } from "react";
import { beacon } from "src/beacon";
import { pulse } from "src/pulse";

export const UpdateBanner = () => {
  useEffect(
    () => checkOn(beacon, { triggers: [foreground({ source: pulse })] }),
    [],
  );

  return null;
};
```

Correct:

```ts
import { checkOn, foreground } from "@priemskiyyy/beacon/triggers";
import { beacon } from "src/beacon";
import { pulse } from "src/pulse";

export const stopChecks = checkOn(beacon, {
  triggers: [foreground({ source: pulse })],
});
```

In an effect it runs once per mounted copy and stops checking when that component unmounts. Inside a render it installs another gate each time, and the earlier gates keep their listeners and timers and start their own checks. Call it once at the app entry, outside React, and keep its stop. Source: docs/triggers.md#stopping.

### MEDIUM: Checking at startup by hand as well

`checkOn` already checks once with reason `startup` at every session open. A `beacon.check()` after `start()` is redundant: it joins the startup read while that read is in flight, or reads the authority again once it settled. Delete the call, or pass `startup: false` if the first check really belongs elsewhere. Source: docs/triggers.md#the-triggers.

### MEDIUM: Relying on `interval` alone

The timers of a backgrounded app or hidden tab are throttled or suspended. Keep `foreground` beside `interval`. Source: docs/triggers.md#what-it-does-not-do.

### MEDIUM: Expecting `Retry-After` or reachability

A `429` fails like any read, and the gate never reads `Retry-After`: set `backoff`. A reconnect says the device has a network, not that the authority answers. Source: docs/triggers.md#what-it-does-not-do.

## Completion

- `grep -rn "checkOn(" src` finds one call per Beacon, in the app entry outside any component, with its stop kept at module scope. If a call sits in a component or appears twice, move one call to the entry and delete the rest.
- Run `grep -rnE "addEventListener|setInterval" src`: no match calls `beacon.check` directly. If an app state, visibility or online listener or a timer does, delete it and pass the matching trigger.
- `foreground` comes from `@priemskiyyy/beacon/triggers` everywhere. `reconnect` comes from there in a native app and from `@priemskiyyy/beacon/triggers/browser` in a web app. If a React Native app imports the browser one, it installs nothing: switch the import.
- `grep -rn "pulse.start()" src` finds one call at the app entry. If there is none, `foreground` never checks and `interval` never pauses.
- Log `type` and `reason` from `beacon.diagnostics.events.subscribe` in development. Hiding and showing the tab, or backgrounding and reopening the app for longer than `minAway`, logs `check-started` with reason `foreground`. If nothing is logged, make sure `checkOn` runs, a session is open and the Pulse is started.
