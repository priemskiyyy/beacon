---
description: "Check a Beacon at startup, on a return from the background or a tab shown again, a network that came back, an interval or a push with checkOn, in React Native and in the browser: what each trigger subscribes to, how one gate times, joins and backs off a check, and what it does not do."
---

# Triggers

Beacon has no timer and subscribes to nothing, so when to check is yours. `@priemskiyyy/beacon/triggers` is the part every application writes the same way: a check at startup, another when the app returns from the background or the network comes back, one now and then, and one when a push says so. Each moment is a trigger, and one gate behind them shares reads, holds a burst to one start, backs off after a failure and stops when you say so.

```sh
pnpm add @priemskiyyy/beacon @priemskiyyy/pulse
```

It is a subpath of the core package, and an app that never imports it bundles none of it. Whether the app is in the foreground comes from [Pulse](https://github.com/priemskiyyy/pulse), a small package of its own for the web and React Native, and only `foreground` needs it. Beacon imports no SDK, nor Pulse: you pass a Pulse, NetInfo or a source of your own in, and what each needs of it is a structural type, so a test passes a fake and a server render loads nothing.

## React Native

```ts
// src/checks.native.ts
import {
  checkOn,
  foreground,
  interval,
  reconnect,
} from "@priemskiyyy/beacon/triggers";
import { Pulse } from "@priemskiyyy/pulse";
import { reactNative } from "@priemskiyyy/pulse/react-native";
import NetInfo from "@react-native-community/netinfo";
import { AppState, Platform } from "react-native";

const pulse = new Pulse({
  adapter: reactNative({ appState: AppState, platform: Platform.OS }),
});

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

`checkOn` checks once each time a session opens, with no trigger to list for it, and then on the moments its triggers name. `foreground` alone is the smallest useful set: `checkOn(beacon, { triggers: [foreground({ source: pulse })] })`.

`checkOn` installs its triggers only while a session is open, and takes them back when it ends, so it may run before the provider mounts or after. Checking belongs to the whole app, not to a component, so call it once at the app entry, outside React: in a component it would run once per mounted copy and stop checking when that copy unmounts. It answers its stop, for a test or a teardown of your own. [React Native](react-native.md#when-to-check) has the wiring of the whole app, and `@react-native-community/netinfo` is yours to install if you use `reconnect`.

## On the web

The Pulse takes another adapter, also in the web build of a React Native app, where `reactNative()` stays `unknown` and no return is checked. `reconnect` comes from the `@priemskiyyy/beacon/triggers/browser` subpath, where it listens to the browser instead of NetInfo:

```ts
// src/checks.web.ts
import { checkOn, foreground, interval } from "@priemskiyyy/beacon/triggers";
import { reconnect } from "@priemskiyyy/beacon/triggers/browser";
import { Pulse } from "@priemskiyyy/pulse";
import { browser } from "@priemskiyyy/pulse/browser";

const pulse = new Pulse({ adapter: browser() });

pulse.start();

export const stopChecks = checkOn(beacon, {
  triggers: [
    foreground({ source: pulse }),
    reconnect(),
    interval({ every: 10 * 60_000 }),
  ],
});
```

A tab that is hidden and shown again is a return, a page the browser restores from the back-forward cache is one too, and a page that was never hidden is not. `interval` pauses while the tab is hidden, where a browser throttles its timers, and waits its full delay again after the return. `reconnect({ target? })` listens to the window's `online` event, which fires only on a change, so a page that loads online is not a reconnect and nothing is checked at startup.

`reconnect` listens to the global `window`, reached when a session opens and never when the trigger is made, or to a `target` you pass, such as another frame's window or a fake in a test. Where there is no window, as in a server render, or where `window` is not a browser's, as React Native's global object is not, it installs nothing and costs nothing. Safari and Firefox are not run: see [what no device has run](#what-it-does-not-do).

## The triggers

`checkOn(beacon, { triggers })` subscribes to the Beacon's `status`, with [`onExpiry`](#advanced) to each route's state, and to nothing else. Nothing is subscribed or armed before you call it, and none of it while no session is open: each time a session opens, the triggers are installed, and each time it ends, they are taken back. Every trigger only offers a reason, and the gate decides.

| Trigger                            | Subscribes to                                 | Offers a check when                                                | Reason         |
| ---------------------------------- | --------------------------------------------- | ------------------------------------------------------------------ | -------------- |
| `foreground({ source, minAway? })` | a Pulse: its state and its `foreground` event | the Pulse says the app returned from the background                | `foreground`   |
| `reconnect({ netInfo })`           | NetInfo's state, one listener                 | NetInfo was seen not connected, and now is connected               | `reconnect`    |
| `reconnect({ target? })`           | the window's `online` event                   | the browser says the network came back                             | `reconnect`    |
| `interval({ every, jitter? })`     | nothing: one timer on the Beacon's clock      | `every` milliseconds after the last check the gate started settled | `interval`     |
| `reachReconnect({ condition })`    | a Reach condition                             | the condition was unmet, and now is met                            | `reconnect`    |
| `invalidation({ source })`         | anything with `subscribe(listener)`           | it says so; its payload is never read                              | `invalidation` |

The two `reconnect` are two imports: the one over NetInfo comes from `@priemskiyyy/beacon/triggers` and the browser's from `@priemskiyyy/beacon/triggers/browser`. The check at startup is not a trigger: each time a session opens, including the one `replaceScope` starts for a new scope, the gate checks once with the reason `startup`. Pass `startup: false` to `checkOn` where the first check belongs to something else. A check after a failure is labelled `retry`, and one because evidence expired `expiry`, so the diagnostics tell them from the timer's `interval`.

### foreground

React Native's `AppState` is not a return signal by itself, and the trap is in what it says:

- On iOS a system dialog, the control center or an incoming call takes the app from `active` to `inactive` and back. Only a trip through `background` is a return.
- On Android every pause of the activity is a `background`, a permission dialog included.

A Pulse keeps that rule, and the page's events on the web, so neither your code nor Beacon does. `foreground({ source: pulse })` follows its state and checks on its `foreground` event:

| The Pulse says                                                       | `foreground` does                                                            |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `background`, then `foreground`                                      | offers a check                                                               |
| `foreground` with another `interaction`, as behind a system dialog   | nothing: a dialog is not a trip                                              |
| `background` when the session opens, as in an app that started there | holds `interval`, and offers a check on the first `foreground`               |
| `unknown`, before or after anything else                             | nothing, and `interval` runs: nobody knows that the app is in the background |

Start the Pulse yourself, before the Beacon or after it: one that was never started says nothing. On iOS the way back passes through `inactive`, which a Pulse calls the foreground already, so the check starts there, and it is still one.

With `minAway`, a return after less than that many milliseconds is skipped. The time is the event's `observedAway`, which is an estimate, and `null` where the departure was not observed or the clock was set back: such a return is never skipped. It only throttles, and a skipped return still ends the absence.

### reconnect and reachReconnect

NetInfo calls a new listener with the state it knows as soon as it subscribes, and then on every change. So `reconnect({ netInfo })` does not read "connected" as a reconnect: only an observed change from `isConnected: false` to `true` is one, nothing is checked at startup, and an unknown state (`null`) is neither a loss nor a return. An app that starts offline checks when the network first comes. The browser's `online` event only fires on a change, so `reconnect()` of the browser subpath keeps the same rule without looking at `navigator.onLine`.

`reachReconnect({ condition })` keeps the same rule over a Reach condition: it was `unmet`, and now it is `met`. A reconnect does not wait out a backoff, and its check begins after any read that was under way, since that read may have met the dead network. It says the device is connected, not that the authority is reachable.

### interval

`interval({ every, jitter })` arms one timer on the Beacon's clock. When a check the gate started settles, whichever trigger started it, the timer starts again from its full delay, so a return that just checked does not check again a moment later. `jitter` adds up to that share of the delay at random, so a fleet does not check in step. A tick that the gate drops or delays does not end the cadence. `every` is a positive whole number of milliseconds and `jitter` a finite number of at least zero, and `interval` throws `INVALID_CONFIGURATION` when it is made with anything else, since a delay that is none would arm the timer again at once, for ever. A delay beyond what a host timer holds is clamped to the longest it holds.

While a trigger says the app is in the background, which `foreground` does and a trigger of your own can with `target.setAway(true)`, the timer is cancelled, and it waits its full delay again after the return. Without one, it never pauses.

### invalidation

`invalidation({ source })` takes anything that says "look again": a push channel, another tab, a value that changed. The source's payload is never read. What the authority says is what the check reads, so a push cannot offer a release the authority did not publish.

```ts
import { checkOn, invalidation } from "@priemskiyyy/beacon/triggers";
import type { Subscribable } from "@priemskiyyy/beacon/triggers";

declare const channel: Subscribable;

export const stop = checkOn(beacon, {
  triggers: [invalidation({ source: channel })],
});
```

### Write your own

A trigger is `(target) => stop`. It gets `target.signal(reason)` to offer a check, `target.clock` and `target.random`, and, when it knows where the app is, `target.setAway(away)`. A `setAway` or a settled check calls what `target.onChange` was given. It answers how to take back everything it subscribed to or armed, and one that throws on install costs only itself.

## The gate

Every signal goes through one gate, made anew for each session, so the rules hold across triggers:

| Situation                                       | What the gate does                                                                                        |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| signals in one moment                           | one read: a check the gate started answers every signal that comes while it is in flight                  |
| a signal within `minInterval` of the last start | waits, and everything that waited becomes one start when the interval ends                                |
| a `reconnect`                                   | checks with `mode: "after-current"`: a read that began before it cannot answer it, so a read begins after |
| a failed check, with a `backoff`                | waits, retries by itself a few times, then waits for the next signal                                      |
| a `reconnect` during that wait                  | checks without waiting for it, but not before `minInterval`                                               |
| a check that succeeded                          | starts the failure count again                                                                            |
| the session ending, or `replaceScope`           | closes the gate; the next session has no failure counted and no start remembered                          |

A check the application starts itself is not the gate's. The gate only knows its own. A clock whose `setTimer` throws is contained as Beacon contains it: the wait the gate would have made is not made, and the error reaches the host outside the call.

### Timing

Every duration is milliseconds on the Beacon's clock, which a test clock replaces, and each one is measured from a different moment:

| Setting                | Measured from                                               | Default                    |
| ---------------------- | ----------------------------------------------------------- | -------------------------- |
| `minInterval`          | the last start of a check                                   | 5,000                      |
| `backoff.first`, `max` | the settling of a failed check                              | no backoff                 |
| `backoff.jitter`       | added to a wait, as a share of it                           | 0.2                        |
| `interval.every`       | the last check the gate started that settled, or the return | required                   |
| `interval.jitter`      | added to `every`, as a share of it                          | 0                          |
| `minAway`              | the report of the departure                                 | 0, so no return is skipped |

The [advanced options](#advanced) have their own defaults: `backoff.attempts` counts consecutive failures and is 3, and `onExpiry` measures from the authority's own `expiresAt` and is off.

### Backoff

```ts
import { checkOn, interval } from "@priemskiyyy/beacon/triggers";

export const stop = checkOn(beacon, {
  triggers: [interval({ every: 30 * 60_000 })],
  backoff: { first: 10_000, max: 15 * 60_000 },
});
```

After a failed check, the gate waits `first` milliseconds, then twice as long for each consecutive failure up to `max`, with up to 20 percent of the wait added at random and never past `max`. When the wait ends, it starts a check by itself, for a few failures. Then it waits for the next signal, which starts a check as soon as its wait is over. Signals that come during a wait become one start at its end, together with the retry. One read that failed is one failure, however many signals it answered. The default is `backoff: false`: nothing is retried by itself and nothing is delayed beyond `minInterval`. A failure of the support policy counts as a failure, and so does any route's.

## Advanced

The defaults are right until a real authority says otherwise. These are the options that most applications never set.

### Retries, jitter and the random source

`backoff: { first, max, jitter, attempts }` also takes `jitter`, the share of a wait added at random (0.2 by default), and `attempts`, the retries the gate starts by itself before it waits for the next signal (3 by default). `random` is the source of every jitter, `Math.random` by default: pass a fixed one in a test.

```ts
import { checkOn, interval } from "@priemskiyyy/beacon/triggers";

export const stop = checkOn(beacon, {
  triggers: [interval({ every: 30 * 60_000 })],
  backoff: { first: 10_000, max: 15 * 60_000, jitter: 0.2, attempts: 3 },
  random: () => 0.5,
});
```

### Freshness

`whileFresh: "skip"` drops a `foreground` or `interval` signal while every route holds evidence that is fresh and can expire: its `expiresAt` is not `null`, and the authority has said the answer still holds. A startup, a reconnect and an invalidation are never skipped, since each says something changed. Neither is a `retry`, which follows a check that failed to renew the answer, nor an `expiry`. Evidence that never expires is never fresh, so a driver route, whose report has no `expiresAt`, always checks.

`onExpiry: true` checks when a route's evidence goes from fresh to expired. It hears the core's own change of the route's state at the authority's `expiresAt`, so it arms no timer of its own. Together, the two check when the authority said to, and on an event that says something changed.

## Stopping

`checkOn` answers its stop. It removes the status listener and every trigger's, cancels every timer the gate armed and ignores what a check that was under way says when it settles. A stopped gate leaves no listener and no timer, and a signal a trigger kept after the stop starts nothing. A session that ends does the same without the stop, and the next session installs the triggers again. A cleanup that throws costs only itself, and its error, like a trigger's on install, is rethrown to the host in a microtask, where Beacon rethrows a listener's.

## What it does not do

- **It makes no runtime run.** A timer of a backgrounded app or tab may be throttled, suspended or never fire: iOS suspends JavaScript soon after the app leaves, Android may keep it a while, and a hidden tab's timers are throttled. Keep `foreground` beside `interval`.
- **The away time is an estimate.** A Pulse's `observedAway` only throttles a check, and it is no stopwatch.
- **A reconnect does not prove the authority is reachable.** NetInfo, the browser's `online` and a condition say the device has a connection. A captive portal or a blocked host still fails the check.
- **The gate is per JavaScript runtime.** N tabs are N gates and N reads, and nothing here coordinates them.
- **`Retry-After` is not read.** A `429` fails the read like any failure, and the backoff is yours to configure.
- **`foreground` only checks.** Beacon has no `beacon.reconcile()` yet, so a driver reconciles when a session opens and not on a return.
- **It stores nothing.** A launch has no memory of the last check, so the check at startup runs every time.
- **A check is a read of the authority.** A trigger that fires often asks often: pick `minInterval`, `backoff` and `whileFresh` for the authority you have.

What no device has run with Beacon, and stays unverified: a system dialog over an app with a Pulse (iOS goes to `inactive` and back, every Android pause is `background`), a `reconnect` on an iPhone, an `invalidation` by a push service such as APNs or FCM, and the behavior of timers while the app is in the background. On the web, Chromium has run the `online` event through a real change of the network, and nothing here has run a real hidden tab, the back-forward cache, Safari or Firefox. The tests run the triggers over fakes of each source, the real Pulse over its own mock adapter, and the real Beacon and its test clock. [React Native](react-native.md#what-no-device-has-run) lists the rest.

## Verification

| Claim                                                                                                                                                      | Proven by                                                                                                   | State          |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | -------------- |
| Nothing is subscribed or armed before `checkOn`, `stop` leaves no listener and no timer, a session's end takes the triggers                                | scenarios over the real core, the test clock and fakes (`TRIG-01` to `08`)                                  | tested         |
| One read per moment, a reconnect reads after the current one, a burst is one start, backoff, jitter, freshness, expiry and a clock that cannot arm a timer | the same, with the mock source (`TRIG-09` to `19`, `TRIG-30`)                                               | tested         |
| A return of a Pulse, an app that starts in the background, `minAway`, NetInfo's first call, a condition, a push                                            | the same over the real Pulse and fakes of the other sources (`TRIG-20` to `29`)                             | tested         |
| A session checks at startup by itself, and `startup: false` leaves the first check to the triggers                                                         | the same, and a real Chromium (`examples/triggers-browser.spec.ts`)                                         | tested         |
| The browser's `reconnect`: a page online at startup, no window and a window that is React Native's global                                                  | scenarios over a fake page (`TRIG-01`, `TRIG-23`), also under the Hermes-like environment                   | tested         |
| The `online` event of a real browser is a reconnect, never at startup, and stopping removes the listener                                                   | a real Chromium going offline and back, by `examples/triggers-browser.spec.ts`                              | tested         |
| The real `window` satisfies the structural type of the browser's `reconnect`                                                                               | `packages/core/src/triggers/browser.contracts.ts`, typechecked                                              | tested         |
| A hidden tab and a page restored from the back-forward cache in a real browser, Safari and Firefox                                                         | nothing: a headless page cannot be hidden                                                                   | **UNVERIFIED** |
| A Pulse over React Native's `AppState`: a system dialog on iOS checks nothing, a trip through the background once                                          | the real Pulse 0.1.1 and its React Native adapter over a fake `AppState` (`TRIG-20`)                        | tested         |
| The real NetInfo 12.0.1 and Pulse 0.1.1 satisfy the structural types                                                                                       | `packages/core/src/triggers/checkOn.contracts.ts`, typechecked                                              | tested         |
| A Reach 0.1.0 condition satisfies them                                                                                                                     | typechecked once in a scratch directory                                                                     | not in CI      |
| A Pulse on a device: a return checks once, and nothing is checked in the background or for the notification shade over the app                             | [two phones](verification.md#a-return-and-a-forced-upgrade-on-two-phones), once by hand                     | not in CI      |
| An `interval` beside a Pulse on a device: it checks while the app is open, not in the background, and goes on after the return                             | [two phones](verification.md#an-interval-and-an-update-on-two-phones), once by hand                         | not in CI      |
| A system dialog over an app with a Pulse on a device: iOS goes to `inactive` and back, every Android pause is `background`                                 | nothing in this repository                                                                                  | **UNVERIFIED** |
| NetInfo on an Android device: a start on Wi-Fi is no reconnect, and Wi-Fi lost and back is one                                                             | [two phones](verification.md#a-reconnect-an-invalidation-and-a-silent-server-on-two-phones), once by hand   | not in CI      |
| An `invalidation` and the `jitter` of an `interval` on a device                                                                                            | [the same run](verification.md#a-reconnect-an-invalidation-and-a-silent-server-on-two-phones), once by hand | not in CI      |
| A `reconnect` on an iPhone, and an `invalidation` by APNs or FCM                                                                                           | nothing                                                                                                     | **UNVERIFIED** |
| Background timers: iOS suspending JavaScript, Android throttling it, a hidden tab throttling a timer                                                       | nothing                                                                                                     | **UNVERIFIED** |
| A check that is in flight when the app is suspended                                                                                                        | nothing                                                                                                     | **UNVERIFIED** |
| The triggers under Hermes                                                                                                                                  | the same scenarios in the Hermes-like environment, not a device                                             | tested         |
