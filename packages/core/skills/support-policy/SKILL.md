---
name: support-policy
description: "Use when deciding whether the running build is still acceptable with Beacon (@priemskiyyy/beacon): a forced upgrade with minimumBuild and an appStore or playStore route, a support policy of your own with supportPolicy({ source, evaluate }), reading beacon.support (status, reason, evaluation, remediation usable, error), unknown versus unsupported, and ordering versions with semver, integer or custom from @priemskiyyy/beacon/versions. Covers locking users out on unknown, endless store redirects, fetching inside evaluate and treating support as an update check."
metadata:
  purpose: "Teach support as the application's own verdict on what runs, kept apart from updates, so forced-upgrade screens act on unsupported, never on unknown, and offer only remediation that is usable."
  type: core
  library: "@priemskiyyy/beacon"
  library_version: "0.1.0"
sources:
  - src/utils/supportPolicy.ts
  - src/utils/minimumBuild.ts
  - src/versions.ts
  - priemskiyyy/beacon:docs/support.md
  - priemskiyyy/beacon:docs/recipes.md
  - priemskiyyy/beacon:docs/react-native.md
requires:
  - declare-beacon
---

# Decide what is still supported

This skill builds on declare-beacon. An update asks whether something newer exists; support asks whether what runs is still acceptable to you. A build can be current and unsupported, or old and supported. You write the policy, Beacon evaluates it against the running facts and never lets a failure invent a verdict.

## Setup

A forced upgrade below a minimum native build, with a store route as the remedy:

```ts
// src/beacon.ts
import { Beacon, minimumBuild } from "@priemskiyyy/beacon";
import { createReleaseSource } from "@priemskiyyy/beacon/adapter";
import { appStore } from "@priemskiyyy/beacon-app-store";
import { expoApplication } from "@priemskiyyy/beacon-expo";
import { playStore } from "@priemskiyyy/beacon-google-play";
import * as Application from "expo-application";
import { Linking, Platform } from "react-native";

const APPLICATION = "com.example.notes";
const ios = Platform.OS === "ios";

declare const fetchMinimumBuild: (signal: AbortSignal) => Promise<number>;

const catalog = createReleaseSource({
  name: "support-catalog",
  read: async ({ signal }) => ({
    document: { minimumBuild: await fetchMinimumBuild(signal) },
  }),
});

export const beacon = new Beacon({
  scope: {
    application: APPLICATION,
    environment: "production",
    platform: Platform.OS,
    distribution: ios ? "app-store" : "google-play",
  },
  running: { native: expoApplication({ application: Application }) },
  routes: {
    store: ios
      ? appStore({ appId: "284882215", country: "us", linking: Linking })
      : playStore({ applicationId: APPLICATION, linking: Linking }),
  },
  policy: minimumBuild({
    source: catalog.select((document) => document.minimumBuild),
    remediation: "store",
  }),
});

declare module "@priemskiyyy/beacon-react" {
  interface Register {
    beacon: typeof beacon;
  }
}
```

`minimumBuild` reads the `native` running fact, so the Beacon needs a native reader. `remediation` names a route of the same Beacon (a name it does not have fails to compile); `level: "recommended"` softens it, `required` is the default. Support is evaluated on `beacon.check()` (or `checkOn`), which first waits for every running fact.

| `minimumBuild` verdict                                                                      | Status        | Reason code               |
| ------------------------------------------------------------------------------------------- | ------------- | ------------------------- |
| `native` is `pending`, `failed` or `unconfigured`                                           | `unknown`     | `native-build-not-read`   |
| identity unknown, not `android-version-code`/`ios-build`, or not the `authority` you passed | `unknown`     | `native-build-unreadable` |
| below the minimum                                                                           | `unsupported` | `native-build-too-old`    |
| at or above it                                                                              | `supported`   |                           |

Both sides compare as whole numbers, so a dotted minimum like `"1.2.0"` fails evaluation with `INVALID_VERSION`: support is `unknown` with `evaluation-failed`, unless an earlier valid evaluation still holds, which stays in force with the error beside it. A store's marketing version never satisfies a build-level minimum.

## Core Patterns

### Show the forced-upgrade screen only for `unsupported`

```tsx
// src/ForcedUpgrade.tsx
import { useBeacon, useSupport } from "@priemskiyyy/beacon-react";
import type { PropsWithChildren } from "react";
import { Button, Text, View } from "react-native";

type ForcedUpgradeProps = PropsWithChildren;

export const ForcedUpgrade = ({ children }: ForcedUpgradeProps) => {
  const beacon = useBeacon();
  const support = useSupport();

  if (support.status !== "unsupported") {
    return children;
  }

  const usable = (support.evaluation?.remediation ?? []).some(
    (entry) => entry.level === "required" && entry.usable,
  );

  return (
    <View>
      <Text>This version is no longer supported.</Text>
      {usable ? (
        <Button
          title="Update from the store"
          onPress={() => beacon.route("store").openStore()}
        />
      ) : (
        <Button
          title="Try again"
          onPress={() => beacon.check({ reason: "manual" })}
        />
      )}
    </View>
  );
};
```

`openStore` takes an optional offer, so a store route is usable as soon as the session opens. Commands and checks never reject (a failure is their outcome), so the handlers call them as they are. It answers `unsupported` with `other-distribution` for a build outside its store, so a development build is never sent to one. Each remediation entry is `{ route, level, usable }`: `usable` means there is something to run now, not that the provider will accept it.

### Write a policy of your own

```ts
import { supportPolicy } from "@priemskiyyy/beacon";
import { standardManifestSource } from "@priemskiyyy/beacon-http";

const releases = standardManifestSource({
  url: "/releases.json",
  routes: { web: { kind: "target" } },
});

export const policy = supportPolicy({
  source: releases.select((manifest) => manifest.support),
  evaluate: (support, running) => {
    if (support === null) {
      return { status: "supported", reasons: [], remediation: [] };
    }

    const { web } = running;

    if (web.state !== "known") {
      return {
        status: "unknown",
        reasons: [{ code: "web-build-not-read", subject: "web" }],
        remediation: [],
      };
    }

    const { identity } = web.release;

    if (
      identity.status === "known" &&
      support.deniedReleaseIds.includes(identity.value)
    ) {
      return {
        status: "unsupported",
        reasons: [{ code: support.reasonCode, subject: support.subject }],
        remediation: [{ route: support.remediationRoute, level: "required" }],
      };
    }

    return { status: "supported", reasons: [], remediation: [] };
  },
});
```

Pass it as `policy` to `new Beacon`. `evaluate(view, running)` is synchronous and pure: no fetch, no modal, no download. It must handle a subject that is not `known`, which is never version zero. It answers `{ status, reasons, remediation }`: status `unknown`, `supported`, `deprecated` or `unsupported`; reasons `{ code, subject }` with your own codes; remediation `{ route, level }` with `required`, `recommended` or `alternative`. Selecting from the route's source shares one read.

### Read `beacon.support`

`beacon.support.get()` is `{ revision, status, reason, evaluation, error }`. `reason` is set only when Beacon reached `unknown` itself:

| `reason`            | Means                                                                |
| ------------------- | -------------------------------------------------------------------- |
| `no-policy`         | the Beacon has no policy                                             |
| `not-checked`       | no check has run yet                                                 |
| `read-failed`       | the policy's source failed and nothing is in force; `error` says why |
| `expired`           | the accepted policy lapsed; the last evaluation is kept beside it    |
| `evaluation-failed` | `evaluate` threw or answered something unusable                      |

A failed check never turns `supported` into `unsupported`, a throwing policy keeps the last valid evaluation, and a store handoff or a download never lifts a requirement: only newly observed running facts or a new accepted policy do.

### Order versions with a strategy

```ts
import { integer, semver } from "@priemskiyyy/beacon/versions";

const build = integer();
const releases = semver({ prereleases: "include" });

export const older = build.compare(build.parse(108), build.parse("112"));
export const beta = releases.compare(
  releases.parse("2.4.0-beta.1"),
  releases.parse("2.4.0"),
);
```

`parse` is strict and throws `BeaconError` with `INVALID_VERSION` outside its domain (`semver()` rejects a leading `v`, `integer()` rejects `"007"`, signs and fractions). `compare` answers `older`, `equal`, `newer` or `incomparable`, and `incomparable` is never read as equal. `admits` filters candidates; `semver()` excludes prereleases unless `{ prereleases: "include" }`. `custom({ name, parse, compare, admits? })` is a domain of your own.

## Common Mistakes

### CRITICAL: Locking users out on `unknown`

Wrong: `if (support.status !== "supported") return <ForcedUpgrade />`. Support is `unknown` before the first check, while the build is unread, in Expo Go (another application's build), and when the policy lapsed. Gate only on `unsupported`; a grace period for a lapsed `unknown` is your own decision. Source: docs/support.md#when-support-ends.

### HIGH: An endless redirect to the store

Opening the store on every render or app start, or with no way back, traps users whose store has not published the build yet. Show the state, offer the remediation only when `usable`, and give a retry. Source: docs/support.md#when-support-ends.

### HIGH: Fetching or reading `Date.now()` inside `evaluate`

`evaluate` is synchronous and pure; a fetch cannot be awaited and a clock read makes the verdict change without new evidence. Read data through the policy's `source`, and put time limits in the source's `expiresAt`. Source: docs/support.md#a-policy.

### HIGH: Treating a subject that is not `known` as old

`running.native.state === "pending"` is not build 0. Return `unknown` with a reason, as `minimumBuild` does with `native-build-not-read`. Source: docs/support.md#a-policy.

### HIGH: Comparing the marketing version with a build minimum

`"2.4.1"` from the App Store is not a build number, and a dotted minimum fails `minimumBuild` with `INVALID_VERSION`. Keep minimums as build numbers (`CFBundleVersion`, `versionCode`). Source: docs/support.md#a-minimum-native-build.

### MEDIUM: Using support as an update check

`supported` says nothing about whether a newer release exists, and `unsupported` does not mean one is on offer. Read route observations for updates. Source: docs/support.md.

## Completion

- The blocking screen renders only for `status === "unsupported"`; `unknown` lets the user in.
- Every remediation button checks `usable`, and a retry exists when nothing is usable.
- `evaluate` handles every running fact state and never fetches.
- Minimums are whole build numbers, or the policy uses a strategy that parses its own domain.
