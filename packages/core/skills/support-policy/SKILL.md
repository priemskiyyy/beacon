---
name: support-policy
description: "Use when forcing users to upgrade an old app build, blocking a release you no longer accept, showing an unsupported-version screen with a store button, writing your own rule for which builds are still acceptable, or comparing build numbers and versions, with @priemskiyyy/beacon. Not for finding out whether a newer release exists (beacon-runtime) or opening the store from an offer (route-commands)."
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

This skill builds on declare-beacon. An update asks whether something newer exists; support asks whether what runs is still acceptable to you. A build can be current and unsupported, or old and supported. You write the support policy, and Beacon evaluates it against the running facts and never lets a failure invent a verdict.

## Rules

- Block the app only for `unsupported`; `unknown` lets the user in ("Show the forced-upgrade screen only for `unsupported`").
- Offer a remediation only when it is `usable`, and always give a retry ("Show the forced-upgrade screen only for `unsupported`").
- Keep minimums as whole build numbers, never marketing versions ("Setup").
- Keep `evaluate` synchronous and pure: data comes through the policy's source, time limits through `expiresAt` ("Write a support policy of your own").
- Answer `unknown` for a subject that is not `known`; it is never version zero ("Write a support policy of your own").
- Order versions with a strategy from `@priemskiyyy/beacon/versions`, never by hand ("Order versions with a strategy").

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

- `minimumBuild` reads the `native` running fact, so the Beacon needs a native reader.
- `remediation` names a route of the same Beacon; a name it does not have fails to compile. `level: "recommended"` softens it, and `required` is the default.
- Support is evaluated on `beacon.check()` (or `checkOn`), which first waits for every running fact.
- A store's marketing version never satisfies a build-level minimum.

| What `minimumBuild` finds                                                                                        | Status        | Reason code               |
| ---------------------------------------------------------------------------------------------------------------- | ------------- | ------------------------- |
| the native fact is pending, failed or unconfigured                                                               | `unknown`     | `native-build-not-read`   |
| the identity is unknown, is not an Android version code or iOS build, or is not under the `authority` you passed | `unknown`     | `native-build-unreadable` |
| a build below the minimum                                                                                        | `unsupported` | `native-build-too-old`    |
| a build at or above the minimum                                                                                  | `supported`   | none                      |

Both sides compare as whole numbers. A dotted minimum like `"1.2.0"` fails evaluation with `INVALID_VERSION`. Support then becomes `unknown` with `evaluation-failed`, unless an earlier valid evaluation still holds; that one stays in force with the error beside it.

## Core Patterns

### Show the forced-upgrade screen only for `unsupported`

Use this to block an app build your support policy no longer accepts.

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

- `openStore` takes an optional offer, so a store route is usable as soon as the session opens.
- Commands and checks never reject (a failure is their outcome), so the handlers call them as they are.
- A store route answers `unsupported` with `other-distribution` for a build outside its store, so a development build is never sent to one.
- Each remediation entry is `{ route, level, usable }`. `usable` means there is something to run now, not that the update provider will accept it.

### Write a support policy of your own

Use this when the rule is not a minimum native build, such as a list of web releases you no longer accept.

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

`evaluate` answers `{ status, reasons, remediation }`:

| Field         | Holds                                                                                  |
| ------------- | -------------------------------------------------------------------------------------- |
| `status`      | unknown, supported, deprecated or unsupported                                          |
| `reasons`     | entries of `{ code, subject }`, with codes of your own                                 |
| `remediation` | entries of `{ route, level }`, where the level is required, recommended or alternative |

- Pass the policy as `policy` to `new Beacon`. Selecting from the route's source shares one read.
- `evaluate(view, running)` is synchronous and pure: no fetch, no modal, no download.
- It must handle a subject that is not `known`, which is never version zero.

### Read `beacon.support`

Use this outside a framework binding, or to explain why support is unknown.

```ts
import { beacon } from "src/beacon";

export const describeSupport = () => {
  const { status, reason } = beacon.support.get();

  return reason === null
    ? `Support: ${status}.`
    : `Support is unknown (${reason}).`;
};
```

`beacon.support.get()` is `{ revision, status, reason, evaluation, error }`. `reason` is set only when Beacon reached `unknown` itself:

| `reason`            | Means                                                                |
| ------------------- | -------------------------------------------------------------------- |
| `no-policy`         | the Beacon has no support policy                                     |
| `not-checked`       | no check has run yet                                                 |
| `read-failed`       | the policy's source failed and nothing is in force; `error` says why |
| `expired`           | the accepted policy lapsed; the last evaluation is kept beside it    |
| `evaluation-failed` | `evaluate` threw or answered something unusable                      |

- A failed check never turns `supported` into `unsupported`.
- A throwing policy keeps the last valid evaluation.
- A store handoff or a download never lifts a requirement. Only newly observed running facts, or a new accepted policy, do.

### Order versions with a strategy

Use this when a policy or a `newerRoute` compares versions or build numbers.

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

| Strategy                                    | Domain               | Rejects                      |
| ------------------------------------------- | -------------------- | ---------------------------- |
| `integer()`                                 | whole build numbers  | `"007"`, signs and fractions |
| `semver()`                                  | semantic versions    | a leading `v`                |
| `custom({ name, parse, compare, admits? })` | a domain of your own | what your `parse` refuses    |

- `parse` is strict: outside its domain it throws `BeaconError` with `INVALID_VERSION`.
- `compare` answers older, equal, newer or incomparable, and `incomparable` is never read as equal.
- `admits` filters candidates. `semver()` excludes prereleases unless `{ prereleases: "include" }`.

## Common Mistakes

### CRITICAL: Locking users out on `unknown`

Wrong:

```tsx
import { useSupport } from "@priemskiyyy/beacon-react";
import type { PropsWithChildren } from "react";
import { Text } from "react-native";

type UpgradeGateProps = PropsWithChildren;

export const UpgradeGate = ({ children }: UpgradeGateProps) => {
  const support = useSupport();

  if (support.status !== "supported") {
    return <Text>Please update the app.</Text>;
  }

  return children;
};
```

Correct:

```tsx
import { useSupport } from "@priemskiyyy/beacon-react";
import type { PropsWithChildren } from "react";
import { Text } from "react-native";

type UpgradeGateProps = PropsWithChildren;

export const UpgradeGate = ({ children }: UpgradeGateProps) => {
  const support = useSupport();

  if (support.status === "unsupported") {
    return <Text>Please update the app.</Text>;
  }

  return children;
};
```

Support is `unknown` before the first check, while the build is unread, in Expo Go (another application's build), and when the policy lapsed. Gate only on `unsupported`; a grace period for a lapsed `unknown` is your own decision. Source: docs/support.md#when-support-ends.

### HIGH: An endless redirect to the store

Wrong:

```ts
import { beacon } from "src/beacon";

await beacon.check({ reason: "startup" });

if (beacon.support.get().status === "unsupported") {
  await beacon.route("store").openStore();
}
```

Correct:

```ts
import { beacon } from "src/beacon";

export const remedy = () => {
  const support = beacon.support.get();

  if (support.status !== "unsupported") {
    return null;
  }

  const usable = (support.evaluation?.remediation ?? []).some(
    (entry) => entry.level === "required" && entry.usable,
  );

  return usable
    ? { label: "Update", run: () => beacon.route("store").openStore() }
    : { label: "Try again", run: () => beacon.check({ reason: "manual" }) };
};
```

Opening the store on every render or app start, or with no way back, traps users whose store has not published the build yet. Show the state, offer the remediation only when `usable`, and give a retry. Source: docs/support.md#when-support-ends.

### HIGH: Fetching or reading `Date.now()` inside `evaluate`

Wrong:

```ts
import { supportPolicy } from "@priemskiyyy/beacon";
import type { ReleaseSource, SupportVerdict } from "@priemskiyyy/beacon";

declare const sunsets: ReleaseSource<{ sunsetAt: number }>;
declare const supported: SupportVerdict<never>;
declare const sunset: SupportVerdict<never>;

export const policy = supportPolicy({
  source: sunsets.select((document) => document.sunsetAt),
  evaluate: (sunsetAt) => (Date.now() > sunsetAt ? sunset : supported),
});
```

Correct:

```ts
import { supportPolicy } from "@priemskiyyy/beacon";
import type { SupportVerdict } from "@priemskiyyy/beacon";
import { createReleaseSource } from "@priemskiyyy/beacon/adapter";

declare const fetchSunset: (
  signal: AbortSignal,
) => Promise<{ isSunset: boolean; expiresAt: number }>;
declare const supported: SupportVerdict<never>;
declare const sunset: SupportVerdict<never>;

const sunsets = createReleaseSource({
  name: "sunsets",
  read: async ({ signal }) => {
    const { isSunset, expiresAt } = await fetchSunset(signal);

    return { document: { isSunset }, expiresAt };
  },
});

export const policy = supportPolicy({
  source: sunsets.select((document) => document.isSunset),
  evaluate: (isSunset) => (isSunset ? sunset : supported),
});
```

`evaluate` is synchronous and pure: a fetch cannot be awaited, and a clock read makes the verdict change without new evidence. Read data through the policy's `source`, and put time limits in the source's `expiresAt`. Source: docs/support.md#a-policy.

### HIGH: Treating a subject that is not `known` as old

Wrong:

```ts
import { supportPolicy } from "@priemskiyyy/beacon";
import type { ReleaseSource, SupportVerdict } from "@priemskiyyy/beacon";

declare const minimums: ReleaseSource<{ minimumBuild: number }>;
declare const buildOf: (release: { raw: unknown }) => number;
declare const supported: SupportVerdict<never>;
declare const tooOld: SupportVerdict<never>;

export const policy = supportPolicy({
  source: minimums.select((document) => document.minimumBuild),
  evaluate: (minimum, { native }) => {
    const build = native.state === "known" ? buildOf(native.release) : 0;

    return build < minimum ? tooOld : supported;
  },
});
```

Correct:

```ts
import { supportPolicy } from "@priemskiyyy/beacon";
import type { ReleaseSource, SupportVerdict } from "@priemskiyyy/beacon";

declare const minimums: ReleaseSource<{ minimumBuild: number }>;
declare const buildOf: (release: { raw: unknown }) => number;
declare const supported: SupportVerdict<never>;
declare const tooOld: SupportVerdict<never>;

export const policy = supportPolicy({
  source: minimums.select((document) => document.minimumBuild),
  evaluate: (minimum, { native }) => {
    if (native.state !== "known") {
      return {
        status: "unknown",
        reasons: [{ code: "native-build-not-read", subject: "native" }],
        remediation: [],
      };
    }

    return buildOf(native.release) < minimum ? tooOld : supported;
  },
});
```

A `pending` native fact is not build 0. Return `unknown` with a reason, as `minimumBuild` does with `native-build-not-read`. Source: docs/support.md#a-policy.

### HIGH: Comparing the marketing version with a build minimum

Wrong:

```ts
import { minimumBuild } from "@priemskiyyy/beacon";
import type { ReleaseSource } from "@priemskiyyy/beacon";

declare const catalog: ReleaseSource<{ minimumVersion: string }>;

export const policy = minimumBuild({
  source: catalog.select((document) => document.minimumVersion),
  remediation: "store",
});
```

Correct:

```ts
import { minimumBuild } from "@priemskiyyy/beacon";
import type { ReleaseSource } from "@priemskiyyy/beacon";

declare const catalog: ReleaseSource<{ minimumBuild: number }>;

export const policy = minimumBuild({
  source: catalog.select((document) => document.minimumBuild),
  remediation: "store",
});
```

`"2.4.1"` from the App Store is not a build number, and a dotted minimum fails `minimumBuild` with `INVALID_VERSION`. Keep minimums as build numbers (`CFBundleVersion`, `versionCode`). Source: docs/support.md#a-minimum-native-build.

### MEDIUM: Using support as an update check

`supported` says nothing about whether a newer release exists, and `unsupported` does not mean one is on offer. Read route observations for updates. Source: docs/support.md.

## Completion

- Open every screen that blocks the app and search for `support.status`. Each one must block only on `=== "unsupported"`; change any `!== "supported"` so that `unknown` lets the user in.
- Run the app before the first check, or in Expo Go. It must open normally; if it shows the blocking screen, the gate reads `unknown` as unsupported.
- Find every remediation button. Each must check `usable`, and the screen must show a retry when nothing is usable; add whichever is missing.
- Search each `evaluate` body for network calls, awaits and clock reads. Expect none, and a branch for every running fact state that is not `known`; move data into the source and time limits into `expiresAt`.
- Make the minimum a dotted version in a test. Support must turn `unknown` with `evaluation-failed`; in the real source, keep minimums as whole build numbers, or use a strategy that parses its own domain.
