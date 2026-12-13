---
name: check-triggers
description: "Use when deciding when a Beacon (@priemskiyyy/beacon) checks: checkOn from @priemskiyyy/beacon/triggers with foreground (AppState), reconnect (NetInfo), interval, pulseForeground, reachReconnect, invalidation (push), the browser foreground and reconnect from @priemskiyyy/beacon/triggers/browser, startup checks, minInterval, backoff, whileFresh and onExpiry, and writing a trigger. Covers hand-written AppState and setInterval polling, checking on every AppState change, and calling checkOn per render."
metadata:
  purpose: "Teach the one scheduler Beacon offers, so applications check at startup and on meaningful moments through one gate instead of hand-wired timers and AppState listeners."
  type: core
  library: "@priemskiyyy/beacon"
  library_version: "0.1.0"
sources:
  - src/triggers/checkOn.ts
  - src/triggers/foreground.ts
  - src/triggers/browser/foreground.ts
  - priemskiyyy/beacon:docs/triggers.md
requires:
  - beacon-runtime
---

# Check on the right moments

This skill builds on beacon-runtime. Beacon has no timer and subscribes to nothing, so when to check is the application's call. `checkOn` from `@priemskiyyy/beacon/triggers` is the scheduler: it checks once when each session opens and then whenever a trigger offers a reason, through one gate that joins, throttles and backs off. It imports no SDK; you pass `AppState`, NetInfo or a source in.

## Setup

```ts
import { checkOn, interval } from "@priemskiyyy/beacon/triggers";
import { foreground, reconnect } from "@priemskiyyy/beacon/triggers/browser";
import { beacon } from "src/beacon";

export const stopChecks = checkOn(beacon, {
  triggers: [foreground(), reconnect(), interval({ every: 10 * 60_000 })],
});
```

`checkOn` subscribes to `beacon.status`, and with `onExpiry: true` to each route's state. It installs its triggers each time a session opens (including the one `replaceScope` restarts) and removes them when it ends, so it can be called before or after `start()`, above or below a framework provider. It answers a stop that removes every listener and timer; in React that is the `useEffect` cleanup, and Strict Mode leaves one set of listeners.

## Core Patterns

### React Native: foreground, reconnect, interval

```tsx
import {
  checkOn,
  foreground,
  interval,
  reconnect,
} from "@priemskiyyy/beacon/triggers";
import NetInfo from "@react-native-community/netinfo";
import { useEffect } from "react";
import { AppState } from "react-native";
import { beacon } from "src/beacon";

export const useChecks = () => {
  useEffect(
    () =>
      checkOn(beacon, {
        triggers: [
          foreground({ appState: AppState, minAway: 30_000 }),
          reconnect({ netInfo: NetInfo }),
          interval({ every: 30 * 60_000, jitter: 0.2 }),
        ],
        backoff: { first: 10_000, max: 15 * 60_000 },
      }),
    [],
  );
};
```

| Trigger                                     | Checks when                                                               | Reason         |
| ------------------------------------------- | ------------------------------------------------------------------------- | -------------- |
| `foreground({ appState, minAway? })`        | the app returns after a trip through `background`                         | `foreground`   |
| `reconnect({ netInfo })`                    | NetInfo was seen not connected and now is                                 | `reconnect`    |
| `interval({ every, jitter? })`              | `every` ms after the last gate check settled                              | `interval`     |
| `pulseForeground({ source, minAway? })`     | a started Pulse reports a return                                          | `foreground`   |
| `reachReconnect({ condition })`             | a Reach condition goes from unmet to met                                  | `reconnect`    |
| `invalidation({ source })`                  | anything with `subscribe(listener)` calls back; its payload is never read | `invalidation` |
| browser `foreground({ target?, minAway? })` | a hidden tab is shown, or the page returns from the back-forward cache    | `foreground`   |
| browser `reconnect({ target? })`            | the window's `online` event                                               | `reconnect`    |

`foreground` already handles the `AppState` traps: an iOS dialog (`inactive` and back) is not a return, and each Android pause is `background`. `reconnect` ignores NetInfo's first call, so a launch online is not a reconnect. `@react-native-community/netinfo` is the app's own dependency.

### Let a push say "look again"

```ts
import { checkOn, invalidation } from "@priemskiyyy/beacon/triggers";
import type { Subscribable } from "@priemskiyyy/beacon/triggers";
import { beacon } from "src/beacon";

declare const releaseChannel: Subscribable;

export const stop = checkOn(beacon, {
  triggers: [invalidation({ source: releaseChannel })],
});
```

The check reads the authority, so a push cannot offer a release the authority did not publish.

### Tune the gate, not the triggers

| Option                                        | Default       | Effect                                                                                         |
| --------------------------------------------- | ------------- | ---------------------------------------------------------------------------------------------- |
| `minInterval`                                 | 5,000         | signals within it of the last start wait and become one start                                  |
| `backoff: { first, max, jitter?, attempts? }` | `false`       | after a failure, wait `first`, doubling to `max`, retry up to `attempts` (3) times, jitter 0.2 |
| `startup`                                     | `true`        | `false` leaves the first check of each session to something else                               |
| `whileFresh: "skip"`                          | off           | drops `foreground` and `interval` signals while every route has fresh, expiring evidence       |
| `onExpiry: true`                              | off           | checks when a route's evidence goes from fresh to expired                                      |
| `random`                                      | `Math.random` | the jitter source; pass a fixed one in tests                                                   |

Signals in one moment share one read. A `reconnect` checks with `mode: "after-current"` and skips the backoff wait, but not `minInterval`. While `foreground` or `pulseForeground` reports the app away, `interval` is paused, and it waits its full delay again after the return. `interval` throws `INVALID_CONFIGURATION` for an `every` that is not a positive whole number.

### Write a trigger

A trigger is `(target) => stop`. Call `target.signal(reason)` to offer a check; `target.clock`, `target.random` and `target.setAway(away)` are there when needed. Return a function that removes everything it subscribed to or armed.

## Common Mistakes

### HIGH: Hand-written AppState listeners

Wrong:

```ts
import { AppState } from "react-native";
import { beacon } from "src/beacon";

AppState.addEventListener("change", (state) => {
  if (state === "active") {
    void beacon.check({ reason: "foreground" });
  }
});
```

Correct:

```ts
import { checkOn, foreground } from "@priemskiyyy/beacon/triggers";
import { AppState } from "react-native";
import { beacon } from "src/beacon";

export const stop = checkOn(beacon, {
  triggers: [foreground({ appState: AppState })],
});
```

Every `active` checks on each iOS permission dialog and control-center swipe, and the listener runs while no session is open, where the check settles as `failed` with `NOT_STARTED`. Source: docs/triggers.md#foreground.

### HIGH: `setInterval` around `beacon.check()`

A raw timer keeps firing while the app is backgrounded or no session is open, never backs off, and checks again right after a foreground check. `interval({ every })` restarts from each settled gate check and pauses while a trigger reports the app away. Source: docs/triggers.md#interval.

### HIGH: Calling `checkOn` without keeping its stop

`checkOn` inside a render, or in an effect that does not return its result, installs another gate each time; the earlier gates keep their listeners and timers, and each one starts its own checks. Return it from `useEffect`, or call it once at module scope. Source: docs/triggers.md#stopping.

### MEDIUM: Checking at startup by hand as well

`checkOn` already checks once with reason `startup` at every session open. A `beacon.check()` after `start()` is redundant: it joins the startup read while that is in flight, or reads the authority again once it settled; pass `startup: false` if the first check really belongs elsewhere. Source: docs/triggers.md#the-triggers.

### MEDIUM: Relying on `interval` alone

Timers of a backgrounded app or hidden tab are throttled or suspended. Keep `foreground` beside `interval`. Source: docs/triggers.md#what-it-does-not-do.

### MEDIUM: Expecting `Retry-After` or reachability

A `429` fails like any read and the gate never reads `Retry-After`; set `backoff`. A reconnect says the device has a network, not that the authority answers. Source: docs/triggers.md#what-it-does-not-do.

## Completion

- One `checkOn` per Beacon, with its stop returned from an effect or kept at module scope.
- No `AppState`, `visibilitychange`, `online` or `setInterval` code calls `beacon.check` directly.
- Native apps use `foreground` (and usually `reconnect`); web apps import `foreground` and `reconnect` from `@priemskiyyy/beacon/triggers/browser`.
