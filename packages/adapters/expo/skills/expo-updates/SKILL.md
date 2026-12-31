---
name: expo-updates
description: 'Use when an Expo or React Native app should offer over-the-air updates with @priemskiyyy/beacon-expo: adding an Update button that downloads and restarts without losing unsaved work, asking before a download, telling the user what a check found, developing the update UI in Expo Go with a fake, and reading the installed build number for store routes. Not for deciding when to check (check-triggers) or saying "Updated" after the restart (transition-journal).'
metadata:
  purpose: "Teach the Expo adapter: expo-updates stays in charge of discovery and selection, Beacon maps its answers onto one exclusive route, applies an update through participants and the journal, and reads the installed binary in the words the store adapters use."
  type: core
  library: "@priemskiyyy/beacon-expo"
  library_version: "0.2.1"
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

Read declare-beacon and route-commands first. This package gives an Expo app two pieces:

- `expoUpdates`, which turns the `expo-updates` module you pass in into a driver route;
- `expoApplication`, which reads the installed binary.

The adapter never imports or configures the SDKs. `runtimeVersion`, `updates.url` and the channels stay in your app config. That config is `app.json` or `eas.json`, as `eas update:configure` sets it up.

## Rules

- Pass the `expo-updates` module, or the fake in development, to `expoUpdates`, and open it from one Beacon only (Setup).
- Let `BeaconProvider` start the session, and schedule checks with `checkOn` (Setup).
- Apply an update with `applyUpdate(route)`, never with direct `Updates` calls (Apply an update from a button).
- Run `download` and `reload` yourself only when the user must agree before a download (Ask before downloading).
- Hide the update UI while the observation is `unknown`, because updates cannot run there (Show what a check found).
- Treat an accepted reload as a request. Only the next boot's journal says the update runs (Apply an update from a button).
- Read the installed binary with `expoApplication`, never `expo-constants` (Setup).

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

type AppProps = PropsWithChildren;

export const App = ({ children }: AppProps) => (
  <BeaconProvider beacon={beacon}>{children}</BeaconProvider>
);
```

- The provider starts the session while it is mounted. Schedule checks on startup and on the return to the foreground with `checkOn` (check-triggers skill).
- The module belongs to one open session at a time. A second session that opens a route on it says `DRIVER_FAILED`.
- The fake makes the banner visible in Expo Go, where updates never run.

### The running bundle

The route is on the `bundle` subject and supplies its own `bundle` reader, `expoBundle`.

- Its identity has the authority `expo-updates`, the domain `update` and the update id as value.
- Its `raw` holds `channel` and `runtimeVersion`. It also holds the flags `embedded` and `emergency`.

### Commands and receipts

| Command    | Needs             | Impact                       |
| ---------- | ----------------- | ---------------------------- |
| `download` | an offer          | `may-activate-on-next-start` |
| `reload`   | a prepared target | `javascript-restart`         |

| Receipt              | From       | What it says                                        |
| -------------------- | ---------- | --------------------------------------------------- |
| `update-prepared`    | `download` | The SDK downloaded an update.                       |
| `rollback-prepared`  | `download` | The SDK prepared a rollback to the embedded update. |
| `no-new-preparation` | `download` | The SDK answered, and prepared nothing new.         |
| `reload-requested`   | `reload`   | A restart was posted.                               |

### The installed binary

`expoApplication({ application, platform?, authority?, domain? })` names the build under `scope.application`, in the words the Play and App Store adapters, the journal and `minimumBuild` read.

| Platform | Domain                 | Value                 |
| -------- | ---------------------- | --------------------- |
| Android  | `android-version-code` | the version code      |
| iOS      | `ios-build`            | the `CFBundleVersion` |

- The label is the version name on Android and the marketing version on iOS.
- `raw` holds `applicationId`. On Android it also holds `versionName` and `versionCode`. On iOS it holds `shortVersion` and `buildNumber`.
- It never reports build zero. When it cannot name the build, the identity is unknown with one of these reasons:
  - `build-not-read`;
  - `application-not-read`;
  - `another-application`, which is what Expo Go reports, since it has its own id;
  - `unsupported-platform`.

### The fake module

`createFakeUpdates({ available?, disabled? })` goes where the module goes. Assign a method over it to script a failure:

```ts
import { createFakeUpdates } from "@priemskiyyy/beacon-expo/mock";

export const updates = createFakeUpdates({ available: true });

updates.fetchUpdateAsync = async () => {
  throw new Error("offline");
};
```

- `updates.calls` counts what the route asked for. Its counters are `checks`, `fetches` and `reloads`.
- `reloadAsync` restarts nothing, so the route stays unresolved after a reload, as on a device.
- For the Jest setup, see the test-beacon skill.

## Core Patterns

### Apply an update from a button

Use this for an Update button that downloads and restarts in one press.

```ts
import type { CommandOutcome } from "@priemskiyyy/beacon";
import { applyUpdate } from "@priemskiyyy/beacon-expo";
import type {
  ExpoDownloadReceipt,
  ExpoReloadReceipt,
} from "@priemskiyyy/beacon-expo";
import { beacon } from "src/beacon";

type Receipt = ExpoDownloadReceipt | ExpoReloadReceipt;

const accepted = {
  "update-prepared": "The update was downloaded.",
  "rollback-prepared": "A return to the built-in version was prepared.",
  "no-new-preparation": "Nothing new was prepared.",
  "reload-requested": "Restarting.",
} satisfies Record<Receipt["kind"], string>;

const assertNever = (value: { status: never }): never => {
  throw new Error(`Unhandled: ${JSON.stringify(value)}`);
};

const explain = (outcome: CommandOutcome<Receipt>) => {
  if (outcome.status === "accepted") {
    return accepted[outcome.receipt.kind];
  }

  if (outcome.status === "blocked") {
    return `Not now: ${outcome.reasons.map(({ code }) => code).join(", ")}.`;
  }

  if (outcome.status === "stale") {
    return `That update changed (${outcome.reason}). Check again.`;
  }

  if (outcome.status === "unsupported") {
    return `Updates cannot run here (${outcome.reason}).`;
  }

  if (outcome.status === "cancelled") {
    return `Stopped at ${outcome.stage}.`;
  }

  if (outcome.status === "failed") {
    return `It failed (${outcome.error.code}).`;
  }

  if (outcome.status === "indeterminate") {
    return `It may have started (${outcome.reason}).`;
  }

  return assertNever(outcome);
};

export const update = async () => {
  const applied = await applyUpdate(beacon.route("ota"));

  if (applied.step === "none") {
    return "Nothing to install.";
  }

  return explain(applied.outcome);
};
```

- `applyUpdate(route)` never throws. It downloads what is on offer, then reloads what is prepared, through every participant and the journal.
- It answers where it stopped, as `none`, `download` or `reload`, with that command's outcome. Word every outcome as route-commands does: an `indeterminate` one may have taken effect, so never answer it with "try again".
- An update that an earlier download prepared is reloaded even when nothing is on offer any more.
- An accepted reload leaves the route unresolved until `route.acknowledge()`. No code after it is guaranteed to run.

### Ask before downloading

Use the two commands when the user must agree before a download, since a downloaded update can be selected at the next start whether or not you reload.

```ts
import { beacon } from "src/beacon";

export const download = async () => {
  const route = beacon.route("ota");
  const { observation } = route.state.get();

  if (observation.status !== "available") {
    return null;
  }

  return route.download({ offer: observation.offer });
};

export const restart = async () => {
  const route = beacon.route("ota");
  const { prepared } = route.state.get();

  if (prepared.status !== "ready") {
    return null;
  }

  return route.reload({ prepared: prepared.value });
};
```

- Word both outcomes with `explain` from "Apply an update from a button".
- `download` fetches the SDK's current selection, which may differ from the offer. The `offered` of an `update-prepared` or `rollback-prepared` receipt says how the two relate:
  - `same`: it prepared the update the user was shown;
  - `different`: it prepared another update, which gets its own prepared reference;
  - `unknown`: Beacon cannot tell.
- `prepared` starts `unknown`. It becomes `ready` only through a `download` that runs through Beacon. Downloads the SDK makes on its own are not observed.

### Show what a check found

Use this to word the update UI from the observation.

```tsx
import type { Observation, RouteBody } from "@priemskiyyy/beacon";
import { useRoute } from "@priemskiyyy/beacon-react";
import { Text } from "react-native";

const messages = {
  unknown: null,
  none: "You are up to date.",
  available: "An update is available.",
  inconclusive: "Cannot tell whether an update is available.",
} satisfies Record<Observation<string, RouteBody>["status"], string | null>;

export const UpdateStatus = () => {
  const message = useRoute(
    "ota",
    ({ observation }) => messages[observation.status],
  );

  if (message === null) {
    return null;
  }

  return <Text>{message}</Text>;
};
```

| The SDK says                                               | Observation                                                                                                   |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| an update                                                  | `available`, with an offer of kind `update` named by its id                                                   |
| a rollback to the embedded update                          | `available`, with an offer of kind `rollback-to-embedded` and an unknown identity, reason `embedded-rollback` |
| nothing new                                                | `none`, with the SDK's reason as `detail`, such as `noUpdateAvailableOnServer`                                |
| updates are off, Expo Go, or a refusing development client | `unknown` with `unsupported-environment`. Commands are `unsupported` with `updates-disabled`.                 |
| a rejection, such as a timeout or a network error          | The check fails, and the last observation stays.                                                              |

- On iOS `expo-updates` keeps a request that the server never answers open for 60 seconds, and later checks, downloads and reloads wait behind it. Beacon's check fails with `SOURCE_TIMEOUT` after 10. Checks work again by themselves after that minute. Source: docs/expo.md#a-server-that-does-not-answer.
- The server only answers for the build's own runtime version and channel, so `none` says nothing about releases for other runtimes.
- A binary too old for any update is a support question: use `minimumBuild` over the `native` fact and a store route (support-policy skill).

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

Correct:

```ts
import { applyUpdate } from "@priemskiyyy/beacon-expo";
import { beacon } from "src/beacon";

export const update = () => applyUpdate(beacon.route("ota"));
```

Direct calls skip participants, so an unsaved form is lost in the restart. They write no journal intent, so the next boot cannot say "Updated", and they leave the route's observation and prepared state stale. Source: docs/expo.md#apply-an-update.

### HIGH: Two Beacons over one `expo-updates` module

Wrong:

```tsx
// src/App.tsx
import { Beacon } from "@priemskiyyy/beacon";
import { expoUpdates } from "@priemskiyyy/beacon-expo";
import * as Updates from "expo-updates";

const beacon = new Beacon({
  scope: {
    application: "com.example.notes",
    environment: "production",
    platform: "ios",
    distribution: "app-store",
  },
  routes: { ota: expoUpdates({ updates: Updates }) },
});

beacon.start();

export const App = () => null;
```

Correct:

```tsx
// src/App.tsx
import { BeaconProvider } from "@priemskiyyy/beacon-react";
import type { PropsWithChildren } from "react";
import { beacon } from "src/beacon";

type AppProps = PropsWithChildren;

export const App = ({ children }: AppProps) => (
  <BeaconProvider beacon={beacon}>{children}</BeaconProvider>
);
```

Fast Refresh re-runs a module that creates and starts a Beacon, and the second Beacon fails to open with `DRIVER_FAILED` because the module is exclusive. Keep the Beacon in its own module and let `BeaconProvider` start it, which ends the old session first. Source: docs/troubleshooting.md#driver-failed-when-opening.

### HIGH: Treating `unknown` in Expo Go or a development client as "up to date"

Wrong:

```tsx
import { useRoute } from "@priemskiyyy/beacon-react";
import { Text } from "react-native";

export const UpdateStatus = () => {
  const isAvailable = useRoute(
    "ota",
    ({ observation }) => observation.status === "available",
  );

  return isAvailable ? (
    <Text>An update is available.</Text>
  ) : (
    <Text>You are up to date.</Text>
  );
};
```

Correct:

```tsx
import type { Observation, RouteBody } from "@priemskiyyy/beacon";
import { useRoute } from "@priemskiyyy/beacon-react";
import { Text } from "react-native";

const messages = {
  unknown: null,
  none: "You are up to date.",
  available: "An update is available.",
  inconclusive: "Cannot tell whether an update is available.",
} satisfies Record<Observation<string, RouteBody>["status"], string | null>;

export const UpdateStatus = () => {
  const message = useRoute(
    "ota",
    ({ observation }) => messages[observation.status],
  );

  if (message === null) {
    return null;
  }

  return <Text>{message}</Text>;
};
```

`unsupported-environment` means the SDK cannot check here. Hide the update UI, or use `createFakeUpdates` to develop it, and test real updates in a release build with a channel. Source: docs/expo.md#where-updates-cannot-run.

### HIGH: Saying "Updated" after an accepted download or reload

Wrong:

```ts
import { applyUpdate } from "@priemskiyyy/beacon-expo";
import { beacon } from "src/beacon";

export const update = async () => {
  const applied = await applyUpdate(beacon.route("ota"));

  if (applied.step !== "none" && applied.outcome.status === "accepted") {
    console.info("Updated.");
  }
};
```

Correct:

```ts
import { beacon } from "src/beacon";

export const isJustUpdated = () => {
  const { latest } = beacon.transitions.get();

  return latest?.judgedHere === true && latest.outcome === "target-running";
};
```

`update-prepared` says the SDK downloaded something, and `reload-requested` says a restart was posted. `reloadAsync` picks the most recently downloaded update, not necessarily the one shown, so only the next boot's journal outcome `target-running` says what runs (transition-journal). Source: docs/expo.md#reload.

### MEDIUM: Reading the binary from `expo-constants`

Manifest values there can come from an update. Read the binary with `expoApplication`, which uses the native build number the store adapters compare. Source: docs/expo.md#the-installed-binary.

### MEDIUM: Passing a reader for `running.bundle` without need

`expoUpdates` already supplies `expoBundle`, and a reader you pass wins and can disagree with the route's module. Pass `expoBundle` only for an app without an `expoUpdates` route. Source: docs/expo.md#the-running-bundle.

## Completion

- Search for `new Beacon(`: exactly one module creates the Beacon that opens the `expo-updates` module. If a component module creates one, move it to its own module.
- `expoUpdates({ updates })` gets the module, or the fake in `__DEV__`. If it gets the real module in development, the update UI never shows in Expo Go: pass `createFakeUpdates`.
- Search for `checkForUpdateAsync`, `fetchUpdateAsync` and `reloadAsync`. Every hit outside the fake is a bug: use `applyUpdate` or the two commands.
- Press the Update button in a development build with the fake. The button shows a message for every step and outcome; if one is missing, add it.
- The `native` reader is `expoApplication`. If it is a reader over `expo-constants`, replace it, so store routes, the journal and `minimumBuild` read the native build number.
