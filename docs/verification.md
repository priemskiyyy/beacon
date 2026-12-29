---
description: "What the tests prove about Beacon, how the scenario table is read from them, and what only a real browser or device can verify."
---

# Verification

The specification lists 202 required regression scenarios in 14 groups, and the triggers of the core (`@priemskiyyy/beacon/triggers`) add the group `TRIG`, which is its own and not the specification's. A test is named after the row it proves, such as `SAFE-03`, and one row can have several tests. A type-level row is proven by a `*.contracts.ts` file that carries the row's marker, and a build-level or documentation row by a script that does; a documentation row is a declared limit that `scripts/verify-limits.mjs` keeps in [the limits](limits.md). `pnpm test:package` checks that a built package imports only what its role allows. The table below is read from the tests, contract files and scripts by `scripts/verify-scenarios.mjs`, which fails when it disagrees with them or when a test names a row that does not exist. It counts rows with a test, not rows a device has passed.

<!-- scenarios:start -->

| Group   | Covers                              | Specified | Proven | Rows proven                                                                                                            |
| ------- | ----------------------------------- | --------- | ------ | ---------------------------------------------------------------------------------------------------------------------- |
| CORE    | Core state and observations         | 14        | 14     | 01, 02, 03, 04, 05, 06, 07, 08, 09, 10, 11, 12, 13, 14                                                                 |
| VER     | Identity, ordering, and revision    | 18        | 18     | 01, 02, 03, 04, 05, 06, 07, 08, 09, 10, 11, 12, 13, 14, 15, 16, 17, 18                                                 |
| HTTP    | HTTP, manifests, and shared feeds   | 18        | 17     | 01, 02, 03, 04, 05, 06, 07, 08, 09, 10, 12, 13, 14, 15, 16, 17, 18                                                     |
| POL     | Support policy                      | 14        | 13     | 01, 02, 03, 04, 05, 06, 07, 08, 09, 10, 11, 13, 14                                                                     |
| WEB     | Browser reload and deployment       | 12        | 11     | 01, 02, 03, 04, 05, 06, 07, 09, 10, 11, 12                                                                             |
| SW      | Service-worker and Workbox          | 16        | 13     | 01, 02, 03, 04, 05, 07, 08, 09, 12, 13, 14, 15, 16                                                                     |
| EXPO    | Expo Updates                        | 20        | 16     | 01, 02, 03, 04, 05, 06, 07, 08, 09, 10, 11, 16, 17, 18, 19, 20                                                         |
| PLAY    | Google Play native flows            | 18        | 17     | 01, 02, 03, 04, 05, 07, 08, 09, 10, 11, 12, 13, 14, 15, 16, 17, 18                                                     |
| STORE   | App Store metadata and handoff      | 10        | 10     | 01, 02, 03, 04, 05, 06, 07, 08, 09, 10                                                                                 |
| SAFE    | Disruption coordination             | 14        | 14     | 01, 02, 03, 04, 05, 06, 07, 08, 09, 10, 11, 12, 13, 14                                                                 |
| JOURNAL | Persistence and boot reconciliation | 14        | 14     | 01, 02, 03, 04, 05, 06, 07, 08, 09, 10, 11, 12, 13, 14                                                                 |
| LIFE    | Sessions and resource ownership     | 12        | 12     | 01, 02, 03, 04, 05, 06, 07, 08, 09, 10, 11, 12                                                                         |
| SEC     | Security and diagnostics            | 12        | 12     | 01, 02, 03, 04, 05, 06, 07, 08, 09, 10, 11, 12                                                                         |
| BIND    | Types, React, and SSR               | 10        | 10     | 01, 02, 03, 04, 05, 06, 07, 08, 09, 10                                                                                 |
| TRIG    | Triggers and checks on events       | 30        | 30     | 01, 02, 03, 04, 05, 06, 07, 08, 09, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30 |
| Total   |                                     | 232       | 221    |                                                                                                                        |

<!-- scenarios:end -->

## What the tests are

Every provider SDK, the clock and the network are faked in process. The Expo (Updates and `expo-application`), CodePush, Firebase Remote Config and device info adapters are also typechecked against the real SDK's types, in `*.contracts.ts` files that prove the structural types the adapters use are satisfied by the real modules. The triggers are typechecked against the real NetInfo and Pulse, and run against the real Pulse over its own mock adapter. A contract file is typechecked and never run.

## What they are not

Of the adapters, only Expo and the two store routes have run on a device: see [an Expo update](#an-expo-update-on-two-phones) and [a return and a forced upgrade](#a-return-and-a-forced-upgrade-on-two-phones) on two phones. Nothing has run against a real Play or App Store distribution or a Firebase project, and a fake bridge verifies state handling, not installation. A real browser has run five things, Chromium under Playwright: the minimal React app against a real build and a served manifest, the release labs over a scripted release lab, the browser package's `browserStorage` and `webBuild`, one takeover of a real service worker with its reload, and a manifest on another origin whose server allows the validator or refuses it. The minimal Expo app is rendered against fake modules through react-native-web and bundled by Metro for both platforms, which is no device either. What a stable release of each adapter still needs is in [the decision record](decisions.md#not-verified-on-a-device).

The 11 rows without a test are each a feature that is not built yet, or need a device to prove: `HTTP-11` (a `Retry-After` is not honoured), `POL-12` (dismissals), `WEB-08` (reload recovery for a stale chunk), `SW-06` (Workbox), `SW-10` (cross-tab acknowledgments), `SW-11` (the worker identity handshake), `EXPO-12` to `EXPO-15` (the hook bridge) and `PLAY-06` (an Activity recreated under a real native bridge). [The decision record](decisions.md#not-built-yet) lists what is not built. A row with a test is a row a test of this repository proves in process, and some of them are proven by a script or a document that states the limit, such as `SEC-11`, which a device could not add to.

## Ten minutes with a real phone

What no test here can show, shortest first. Write down the phone, the version of the SDK and what you saw, and only then move a line out of [the decision record](decisions.md#not-verified-on-a-device).

1. Expo, a preview build with a journal over `expo-sqlite/kv-store`: publish an update, press Update in the app, and look at `beacon.transitions` after the restart. `latest.outcome` is `target-running`, and `judgedHere` is true once.
2. The same with text in a field that a participant guards: the restart is `blocked`, and the text is still there.
3. Publish an update that throws at its first line, and restart into it. The app falls back, `latest.outcome` is `target-not-running`, and the next check offers nothing.
4. Put the app away for longer than `minAway`, and again for less: one check, and none.
5. Turn on flight mode, open the app and come back online: the check fails, support stays what it was, and `reconnect` asks again.
6. The store button on an iPhone and on an Android phone with and without the Play Store: the page of the app opens, and the route says no more than that it was asked for.

## An Expo update on two phones

On 28 December 2026 the example app ran as a release build on an iPhone 12 Pro with iOS 18.3 and on a Samsung Galaxy A14 with Android 15. It had `expo-updates` 57.0.24, no journal, and a small update server on the same network in place of EAS.

| What                                | iPhone 12 Pro                                                                                 | Galaxy A14                                                                                                                        |
| ----------------------------------- | --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| The server has nothing new          | Nothing is offered                                                                            | The same                                                                                                                          |
| A new version, found on the return  | Offered, downloaded and running after one press, in the same process and after the next start | The same                                                                                                                          |
| Text that is not saved              | Not tried                                                                                     | The restart waits until it is saved                                                                                               |
| The server answers 503              | The app goes on, and offers nothing                                                           | The same                                                                                                                          |
| The new version throws at its start | iOS runs the version before it at once, and the broken one is not offered again               | An empty screen or a crash, and the second start by hand runs an older version. After two broken versions in a row, the first one |
| The build is below the minimum      | The screen for it, instead of the app                                                         | The same, and the button asks which app shall open the store page                                                                 |

What happens after a broken version is the work of `expo-updates` and not of Beacon. On Android it keeps only the version that runs and the newest one before it, whether that one ever started or not. So never publish a second fix on top of a broken version that nobody has started: roll back first.

## A return and a forced upgrade on two phones

On 29 December 2026 the example app ran on the same two phones, as a release build of commit `effb628`, where `foreground` takes a Pulse. A small update server counted every request, and `checkAutomatically` was `NEVER`, so each one came from Beacon. The server had nothing new.

| What                                                                             | iPhone 12 Pro                                                      | Galaxy A14                                                                              |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| The app starts                                                                   | One check, after 0.6 s                                             | One check, after 1.0 s                                                                  |
| Notification Centre or the notification shade over the app for 18 s, then closed | No check                                                           | No check                                                                                |
| 19 s in the background                                                           | No check                                                           | No check                                                                                |
| Back in the app                                                                  | One check, after 0.8 s with the time of the command that opened it | One check, after 0.1 s                                                                  |
| The build is below the minimum                                                   | The screen for it, and its button opens the App Store              | The screen for it, and its button makes Android ask: the Play Store or the Galaxy Store |

The question on the Galaxy came from the `market://` link that `playStore` opened then. It opens an `https` address now, and with a release build of commit `67a746d` the button went straight to the Play Store app on the same phone.

An app that starts in the background was not tried.

## An interval and an update on two phones

On 29 December 2026 the example app also ran on these two phones as a release build of commit `67a746d`, with `interval({ every: 15_000 })` added beside `foreground({ source: pulse })`. The update server on the same network, in place of EAS, wrote down when each request came. Both phones did the same.

| What                                              | What happened                                                                                                                                  |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| The app starts and stays open                     | One check at once, and then one every 15 s: after 15.1 s and 30.4 s on the Galaxy, after 15.1 s and 30.6 s on the iPhone                       |
| The server offers an update while the app is open | The banner shows within 17 s, without a touch                                                                                                  |
| 34 s in the background, with the update waiting   | No request                                                                                                                                     |
| Back in the app                                   | One check in the same second, and the banner is there at the next look, 2.5 s later                                                            |
| Back in the app after 22 s in the background      | One check at once, and then one every 15 s again: after 15.1 s, 30.6 s and 45.7 s on the Galaxy, after 15.1 s, 30.7 s and 45.8 s on the iPhone |
| Update is pressed                                 | The app loads the bundle, reloads and runs the new version, which checks once after its start                                                  |

## A reconnect, an invalidation and a silent server on two phones

On 29 December 2026 the example app ran on these two phones once more, as a release build of commit `09db04f` with a lab screen in place of its own and one set of triggers at a time. The update server on the same network, in place of EAS, wrote down each request. It also sent the invalidations, over a request that the app kept open, so no push service was involved.

| What                                                            | iPhone 12 Pro                                                                                                                                                                              | Galaxy A14                                                                                                                     |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| The app starts on Wi-Fi, with `reconnect`                       | One check                                                                                                                                                                                  | One check in each of eight cold starts, where NetInfo's first call says connected                                              |
| `reconnect`: Wi-Fi off for 10 s, then on                        | Not run                                                                                                                                                                                    | One check, 4.9 s after the switch                                                                                              |
| `reconnect`: Wi-Fi off, away and back in the app, then Wi-Fi on | Not run                                                                                                                                                                                    | The check of the return reaches no server. One check comes within 5 s of the switch, and does not wait out the backoff of 60 s |
| `invalidation`: 30 s without one                                | No check                                                                                                                                                                                   | No check                                                                                                                       |
| One invalidation                                                | One check within 0.2 s                                                                                                                                                                     | The same                                                                                                                       |
| Five invalidations in 1.6 s                                     | Two checks, 5.2 s apart                                                                                                                                                                    | Two checks, 5.1 s apart                                                                                                        |
| A new version is published, then one invalidation               | The banner shows                                                                                                                                                                           | The same                                                                                                                       |
| `interval({ every: 10_000, jitter: 0.5 })`                      | 9 gaps, from 10.3 to 14.7 s                                                                                                                                                                | 12 gaps, from 10.2 to 14.9 s                                                                                                   |
| The server takes the request and never answers                  | The check fails with `SOURCE_TIMEOUT` after 10 s, and the request stays open for 60.4 s. The checks asked meanwhile send nothing until it ends, and then three requests leave within 43 ms | The check fails with `SOURCE_TIMEOUT` after 10 s, the request ends after 10.1 s, and the next invalidation checks at once      |

The last row is the work of `expo-updates`: see [a server that does not answer](expo.md#a-server-that-does-not-answer).

Not run on a phone: an invalidation by a push through APNs or FCM, EAS itself, a loss of Wi-Fi on the iPhone, mobile data and a captive portal.
