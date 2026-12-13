---
name: expo-updates
description: "Use when an Expo or React Native app runs over-the-air updates or reads its installed binary through Beacon with @priemskiyyy/beacon-expo: expoUpdates({ updates }) as a driver route on the bundle subject, applyUpdate(route) for an Update button, the download ({ offer }) and reload ({ prepared }) commands and receipts (update-prepared, rollback-prepared, no-new-preparation, offered same/different/unknown), expoBundle, expoApplication as the native reader for store routes, the journal and minimumBuild, unsupported-environment in Expo Go and development clients, runtime versions and channels, and createFakeUpdates from @priemskiyyy/beacon-expo/mock. Covers calling Updates.fetchUpdateAsync or reloadAsync directly, two Beacons on one module, and reading the binary from expo-constants."
metadata:
  purpose: "Teach the Expo adapter: expo-updates stays in charge of discovery and selection, Beacon maps its answers onto one exclusive route, applies an update through participants and the journal, and reads the installed binary in the words the store adapters use."
  type: core
  library: "@priemskiyyy/beacon-expo"
  library_version: "0.1.0"
sources:
  - src/expoUpdates.ts
  - src/applyUpdate.ts
  - src/expoApplication.ts
  - src/mock.ts
  - priemskiyyy/beacon:docs/expo.md
  - priemskiyyy/beacon:docs/react-native.md
requires:
  - "@priemskiyyy/beacon#declare-beacon"
  - "@priemskiyyy/beacon#route-commands"
---

# Run Expo Updates through Beacon

Read declare-beacon and route-commands first. `expoUpdates` turns the `expo-updates` module you pass in into a driver route; `expoApplication` reads the installed binary. The adapter never imports or configures the SDKs: `runtimeVersion`, `updates.url` and channels stay in `app.json`/`eas.json` (`eas update:configure`).

## Setup

```ts
// src/beacon.ts
import { Beacon } from "@priemskiyyy/beacon";
import { expoApplication, expoUpdates } from "@priemskiyyy/beacon-expo";
import { createFakeUpdates } from "@priemskiyyy/beacon-expo/mock";
import * as Application from "expo-application";
import * as Updates from "expo-updates";
import { Platform } from "react-native";

export const beacon = new Beacon({
  scope: {
    application: "com.example.notes",
    environment: "production",
    platform: Platform.OS,
    distribution: Platform.OS === "ios" ? "app-store" : "google-play",
  },
  running: { native: expoApplication({ application: Application }) },
  routes: {
    ota: expoUpdates({
      updates: __DEV__ ? createFakeUpdates({ available: true }) : Updates,
    }),
  },
});

declare module "@priemskiyyy/beacon-react" {
  interface Register {
    beacon: typeof beacon;
  }
}
```

```tsx
// src/App.tsx
import { BeaconProvider } from "@priemskiyyy/beacon-react";
import type { PropsWithChildren } from "react";
import { beacon } from "src/beacon";

export const App = ({ children }: PropsWithChildren) => (
  <BeaconProvider beacon={beacon}>{children}</BeaconProvider>
);
```

The provider starts the session while it is mounted; schedule checks on startup and on the return to the foreground with `checkOn` (check-triggers skill). The route is on the `bundle` subject and supplies its own `bundle` reader (`expoBundle`): identity authority `expo-updates`, domain `update`, the update id; `raw` has `channel`, `runtimeVersion`, `embedded`, `emergency`. The module belongs to one open session at a time: a second session that opens a route on it says `DRIVER_FAILED`. The fake makes the banner visible in Expo Go, where updates never run.

| Command    | Needs      | Impact                       | Receipt                                                      |
| ---------- | ---------- | ---------------------------- | ------------------------------------------------------------ |
| `download` | an offer   | `may-activate-on-next-start` | `update-prepared`, `rollback-prepared`, `no-new-preparation` |
| `reload`   | a prepared | `javascript-restart`         | `reload-requested`                                           |

## Core Patterns

### Apply an update from a button

```ts
import { applyUpdate } from "@priemskiyyy/beacon-expo";
import { beacon } from "src/beacon";

export const update = async () => {
  const applied = await applyUpdate(beacon.route("ota"));

  switch (applied.step) {
    case "none":
      return "Nothing to install.";
    case "download":
      return applied.outcome.status === "accepted"
        ? "Nothing new was prepared."
        : "The update could not be downloaded.";
    case "reload":
      if (applied.outcome.status === "blocked") {
        return "Save your work, then update.";
      }

      return applied.outcome.status === "accepted"
        ? "Restarting."
        : "Try again.";
  }
};
```

`applyUpdate(route)` never throws: it downloads what is on offer, then reloads what is prepared, through every participant and the journal, and answers where it stopped (`none`, `download`, `reload`) with that command's outcome. An update an earlier download prepared is reloaded even when nothing is on offer any more. An accepted reload leaves the route unresolved until `route.acknowledge()`; no code after it is guaranteed to run.

### Run the two commands yourself

```ts
import { beacon } from "src/beacon";

export const download = async () => {
  const route = beacon.route("ota");
  const { observation } = route.state.get();

  if (observation.status !== "available") {
    return null;
  }

  const outcome = await route.download({ offer: observation.offer });

  if (
    outcome.status === "accepted" &&
    outcome.receipt.kind !== "no-new-preparation"
  ) {
    return outcome.receipt.offered;
  }

  return null;
};

export const restart = async () => {
  const route = beacon.route("ota");
  const { prepared } = route.state.get();

  return prepared.status === "ready"
    ? route.reload({ prepared: prepared.value })
    : null;
};
```

`download` fetches the SDK's current selection, which may differ from the offer: `offered` is `same`, `different` or `unknown`, and a different update gets its own prepared reference. Do this when the user must agree before a download, since a downloaded update can be selected at the next start whether or not you reload. `prepared` starts `unknown` and becomes `ready` only through a `download` run through Beacon; autonomous SDK downloads are not observed.

### Read what a check reports

| SDK says                                 | Observation                                                                              |
| ---------------------------------------- | ---------------------------------------------------------------------------------------- |
| an update                                | `available`, offer `kind: "update"`, named by its id                                     |
| a rollback to the embedded update        | `available`, `kind: "rollback-to-embedded"`, identity unknown (`embedded-rollback`)      |
| nothing new                              | `none`, the SDK's reason as `detail` (`noUpdateAvailableOnServer`, ...)                  |
| updates off, Expo Go, dev client refusal | `unknown` with `unsupported-environment`; commands `unsupported` with `updates-disabled` |
| a rejection (timeout, network)           | the check fails and the last observation stays                                           |

The server only answers for the build's own runtime version and channel, so `none` says nothing about releases for other runtimes. A binary too old for any update is a support question: `minimumBuild` over the `native` fact and a store route (support-policy skill).

### Read the installed binary

`expoApplication({ application, platform?, authority?, domain? })` names the build under `scope.application`: `android-version-code` with the version code, or `ios-build` with `CFBundleVersion`, label the version name or marketing version, `raw` with `applicationId`, `versionName`/`shortVersion`, `versionCode`/`buildNumber`. It reports `unknown` with `build-not-read`, `application-not-read`, `another-application` (Expo Go reports its own id) or `unsupported-platform`, never build zero. The Play and App Store adapters, the journal and `minimumBuild` read these exact words.

### Fake the module in tests

`createFakeUpdates({ available?, disabled? })` goes where the module goes; `calls` counts `checks`, `fetches`, `reloads`, and a method assigned over it scripts a failure: `updates.fetchUpdateAsync = async () => { throw new Error("offline"); }`. `reloadAsync` restarts nothing, so the route stays unresolved after a reload, as on a device (test-beacon skill for Jest setup).

## Common Mistakes

### HIGH: Calling `Updates.fetchUpdateAsync()` and `reloadAsync()` directly

Wrong:

```ts
import * as Updates from "expo-updates";

export const update = async () => {
  const result = await Updates.checkForUpdateAsync();

  if (result.isAvailable) {
    await Updates.fetchUpdateAsync();
    await Updates.reloadAsync();
  }
};
```

Correct: `await applyUpdate(beacon.route("ota"))`. Direct calls skip participants (an unsaved form is lost in the restart), write no journal intent (the next boot cannot say "Updated") and leave the route's observation and prepared state stale. Source: docs/expo.md#apply-an-update.

### HIGH: Two Beacons over one `expo-updates` module

A second Beacon, often created by Fast Refresh re-running a module that calls `start()` at module scope, fails to open with `DRIVER_FAILED` because the module is exclusive. Keep the Beacon in its own module and let `BeaconProvider` start it, which ends the old session first. Source: docs/troubleshooting.md#driver-failed-when-opening.

### HIGH: Treating `unknown` in Expo Go or a dev client as "up to date"

`unsupported-environment` means the SDK cannot check here. Hide the update UI, or use `createFakeUpdates` to develop it; test real updates in a release build with a channel. Source: docs/expo.md#where-updates-cannot-run.

### HIGH: Saying "Updated" after an accepted download or reload

`update-prepared` says the SDK downloaded something; `reload-requested` says a restart was posted. `reloadAsync` picks the most recently downloaded update, not necessarily the one shown. Only the next boot's journal (`target-running`) says what runs (transition-journal). Source: docs/expo.md#reload.

### MEDIUM: Reading the binary from `expo-constants`

Manifest values there can come from an update. Read the binary with `expoApplication`, which uses the native build number the store adapters compare. Source: docs/expo.md#the-installed-binary.

### MEDIUM: Passing a reader for `running.bundle` without need

`expoUpdates` already supplies `expoBundle`; a reader you pass wins and can disagree with the route's module. Pass `expoBundle` only for an app without an `expoUpdates` route. Source: docs/expo.md#the-running-bundle.

## Completion

- `expoUpdates({ updates })` gets the module (or the fake in `__DEV__`), and only one Beacon ever opens it.
- The Update button calls `applyUpdate` (or the two commands) and explains every step and outcome.
- `expoApplication` is the `native` reader for store routes, the journal and `minimumBuild`.
- No code calls `checkForUpdateAsync`, `fetchUpdateAsync` or `reloadAsync` directly.
