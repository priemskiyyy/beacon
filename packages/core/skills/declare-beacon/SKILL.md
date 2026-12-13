---
name: declare-beacon
description: "Use when setting up release awareness or update checks with Beacon (@priemskiyyy/beacon): new Beacon({ scope, running, routes, policy, journal }), choosing targetRoute for a deployment, newerRoute for a store or release feed, or a driver route an adapter returns, one source per authority with source.select, running readers per subject (web, native, bundle), release identities and domains, writing a source with createReleaseSource, and the Register augmentation that types route names. Not for starting, checking or reading state (beacon-runtime) or calling commands (route-commands)."
metadata:
  purpose: "Teach how to declare one Beacon whose routes compare what an authority wants with what a local reader says is running, so update decisions come from typed routes and comparable identities instead of hand-written version comparisons."
  type: core
  library: "@priemskiyyy/beacon"
  library_version: "0.1.0"
sources:
  - src/utils/Beacon.ts
  - src/utils/targetRoute.ts
  - src/utils/newerRoute.ts
  - src/utils/createReleaseSource.ts
  - priemskiyyy/beacon:docs/mental-model.md
  - priemskiyyy/beacon:docs/routes.md
  - priemskiyyy/beacon:docs/scopes.md
---

# Declare a Beacon

A Beacon compares three things and never mixes them up: what is running (local readers), what an authority wants (sources), and what a provider has prepared (drivers). You declare it once; beacon-runtime starts and observes it, route-commands acts on it.

## Setup

```ts
// src/beacon.ts
/// <reference types="vite/client" />
import { Beacon, targetRoute } from "@priemskiyyy/beacon";
import { browserReload, webBuild } from "@priemskiyyy/beacon-browser";
import { standardManifestSource } from "@priemskiyyy/beacon-http";

const releases = standardManifestSource({
  url: "/releases.json",
  routes: { web: { kind: "target" } },
});

export const beacon = new Beacon({
  scope: {
    application: "com.example.notes",
    environment: "production",
    platform: "web",
    distribution: "public-web",
  },
  running: { web: webBuild({ id: import.meta.env.VITE_BUILD_ID }) },
  routes: {
    web: targetRoute({
      source: releases.select((manifest) => manifest.routes.web),
      mechanism: browserReload(),
    }),
  },
});

declare module "@priemskiyyy/beacon-react" {
  interface Register {
    beacon: typeof beacon;
  }
}
```

Constructing reads the options once and starts nothing: no timer, no clock read, no reader called, no request. Create one Beacon per JavaScript runtime, at module scope, and hand it to the framework provider. The `Register` block (one per binding package you use: `beacon-react`, `beacon-vue`, `beacon-solid`, `beacon-svelte`) types every route name and offer the hooks read. Declaration merging needs `interface`.

| Option     | Meaning                                                                                 |
| ---------- | --------------------------------------------------------------------------------------- |
| `scope`    | `application`, `environment`, `platform`, `distribution`, optional `partition`          |
| `routes`   | named routes: `targetRoute`, `newerRoute`, or a driver route an adapter returns         |
| `running`  | one local reader per subject (`web`, `native`, `bundle`, `worker`), and optional `boot` |
| `policy`   | a support policy (support-policy skill)                                                 |
| `journal`  | the transition journal, off by default (transition-journal skill)                       |
| `timeouts` | `running`, `check`, `settlement`, `journal`, each 10,000 ms by default                  |
| `clock`    | a `BeaconClock`; tests pass `createTestClock()` (test-beacon skill)                     |

## Core Patterns

### Pick the route kind from who owns the question

| You have                                                                        | Route                                                 | Offers                                           |
| ------------------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------ |
| a deployment that names the build to run, rollbacks included                    | `targetRoute({ source, mechanism })`                  | any comparable release different from what runs  |
| a store or feed where only a newer version is an update                         | `newerRoute({ source, version, current, mechanism })` | a candidate the strategy admits and orders newer |
| a provider that checks, prepares and acts itself (Expo, Play, a service worker) | the adapter's route, as it is                         | what the provider reports                        |

A feed route (`targetRoute`, `newerRoute`) takes offers from a source and commands from a mechanism. The mechanism names the subject its commands replace: `browserReload()` is `web`, `appStoreHandoff()` is `native`. The route's methods come from the mechanism's or driver's commands, so `browserReload()` gives `route.reload`.

```ts
import { Beacon, newerRoute } from "@priemskiyyy/beacon";
import type { CandidateDecision, NoneDecision } from "@priemskiyyy/beacon";
import { createReleaseSource } from "@priemskiyyy/beacon/adapter";
import { semver } from "@priemskiyyy/beacon/versions";
import { appStoreHandoff } from "@priemskiyyy/beacon-app-store";
import { expoApplication } from "@priemskiyyy/beacon-expo";
import * as Application from "expo-application";
import { Linking } from "react-native";

type Catalog = { latest: CandidateDecision<string> | NoneDecision };

declare const fetchCatalog: (signal: AbortSignal) => Promise<Catalog>;

const catalog = createReleaseSource<Catalog>({
  name: "release-catalog",
  read: async ({ signal }) => ({ document: await fetchCatalog(signal) }),
});

export const native = new Beacon({
  scope: {
    application: "com.example.notes",
    environment: "production",
    platform: "ios",
    distribution: "app-store",
  },
  running: { native: expoApplication({ application: Application }) },
  routes: {
    binary: newerRoute({
      source: catalog.select((document) => document.latest),
      version: semver(),
      current: (release) => {
        const version = release?.raw.shortVersion;

        return typeof version === "string" ? version : null;
      },
      mechanism: appStoreHandoff({ appId: "284882215", linking: Linking }),
    }),
  },
});
```

The candidate's `order`, the strategy's input and what `current` returns share one type, so a mismatch does not compile. `current` answers `null` when it cannot say, which makes the route `inconclusive`, never "older".

### Keep one source per authority and select a view per consumer

```ts
import { supportPolicy, targetRoute } from "@priemskiyyy/beacon";
import { browserReload } from "@priemskiyyy/beacon-browser";
import { standardManifestSource } from "@priemskiyyy/beacon-http";

const releases = standardManifestSource({
  url: "/releases.json",
  routes: { web: { kind: "target" } },
});

export const web = targetRoute({
  source: releases.select((manifest) => manifest.routes.web),
  mechanism: browserReload(),
});

export const policy = supportPolicy({
  source: releases.select((manifest) => manifest.support),
  evaluate: (support) =>
    support === null
      ? { status: "supported", reasons: [], remediation: [] }
      : { status: "unknown", reasons: [], remediation: [] },
});
```

Views of one source share one read and one accepted document, so a route and a policy never see two revisions. Two `standardManifestSource` calls for the same URL make two sources with two reads.

### Give every feed route a reader for its subject

A reader answers what runs from the build, the native module or the browser, never from a remote manifest. `new Beacon` throws `INVALID_CONFIGURATION` for a feed route whose subject has no reader (`Route "web" compares against the "web" subject, but running.web has no reader.`), because it could never offer anything. Driver routes need none: `expoUpdates` supplies the `bundle` reader itself, and a reader you pass always wins.

| Subject  | Reader                                                                                                |
| -------- | ----------------------------------------------------------------------------------------------------- |
| `web`    | `webBuild({ id })` of `@priemskiyyy/beacon-browser`, from the id the bundler injected                 |
| `native` | `expoApplication` of `@priemskiyyy/beacon-expo`, or `deviceInfo` of `@priemskiyyy/beacon-device-info` |
| `bundle` | `expoBundle` of `@priemskiyyy/beacon-expo`, or `codePushBundle` of `@priemskiyyy/beacon-code-push`    |

A reader of your own is a function, optionally of `{ scope }`, that answers `{ identity, label, raw }`. A subject that is not `known` is never read as an old version: a route compared against it says `inconclusive`.

### Name releases with comparable identities

An identity is `{ status: "known", authority, domain, value }` or `{ status: "unknown", reason }`. Two known identities compare only within one authority and one domain; an unknown identity equals nothing, not even another unknown one. Labels, versions and URLs are not identities. Use the words the readers use: `web-artifact` for a web build under `scope.application`, `android-version-code` and `ios-build` for a binary (`WEB_ARTIFACT_DOMAIN`, `ANDROID_VERSION_CODE_DOMAIN`, `IOS_BUILD_DOMAIN` from `@priemskiyyy/beacon/adapter`). The standard manifest's text identity on a target route already means `scope.application` and `web-artifact`.

### Write a source for your own release API

```ts
// src/deployments.ts
import type {
  NoneDecision,
  ReleaseScope,
  TargetDecision,
} from "@priemskiyyy/beacon";
import { createReleaseSource } from "@priemskiyyy/beacon/adapter";

type Deployment = { web: TargetDecision | NoneDecision };

declare const api: {
  getDeployment(options: {
    scope: ReleaseScope;
    signal: AbortSignal;
  }): Promise<{ deployment: Deployment; expiresAt: number }>;
};

export const deployments = createReleaseSource<Deployment>({
  name: "internal-release-api",
  read: async ({ scope, signal }) => {
    const { deployment, expiresAt } = await api.getDeployment({
      scope,
      signal,
    });

    return { document: deployment, expiresAt };
  },
});
```

`read` gets the `scope`, an abort `signal`, the `attempt` and the Beacon's `clock`, and answers a validated document or rejects. A rejection fails the check and keeps the last accepted observation; it never means "no release". Give `expiresAt` (epoch milliseconds) whenever the backend can, or the answer never goes stale by time. `revision`, `digest` and `issuer` let Beacon reject a stale copy. A full adapter package is the write-adapter skill.

### Scope one Beacon to one application, environment, platform and distribution

Every read, cache and journal record belongs to the scope. Adapters read it: a standard manifest that states another scope is refused, `appStoreLookup` makes no request outside `app-store`, and `googlePlay` reads the Android id from `scope.application`. `partition` names an account as opaque text when answers differ by account. Switching accounts at runtime is `replaceScope` (beacon-runtime).

## Common Mistakes

### HIGH: Reading what runs from the manifest

Wrong:

```ts
import type { ReleaseIdentity, RunningReaders } from "@priemskiyyy/beacon";

export const running: RunningReaders = {
  web: async () => {
    const response = await fetch("/releases.json");
    const manifest: {
      routes: { web: { release: { identity: ReleaseIdentity } } };
    } = await response.json();

    return {
      identity: manifest.routes.web.release.identity,
      label: null,
      raw: {},
    };
  },
};
```

Correct: `running: { web: webBuild({ id: import.meta.env.VITE_BUILD_ID }) }`. A reader that copies the authority's answer makes every check say `same-identity`, so nothing is ever offered. The running build is the id the bundler wrote into the code. Source: docs/mental-model.md#running-facts, docs/browser.md#what-the-running-fact-must-say.

### HIGH: Comparing version strings yourself

Wrong: `if (manifest.version !== APP_VERSION) showBanner()`. It offers on an unknown or empty version, cannot tell another authority's id from a newer one, and has no evidence lifetime. Declare a route and read its observation: `available` is the only status with an offer, and `inconclusive` says why it cannot tell. Source: README.md#why-not-just-compare-two-version-strings.

### HIGH: `newerRoute` for a deployment that rolls back

A deployment that moves back to an older build answers `none` with `older-than-current` under `newerRoute`, so users keep the bad build. A deployment that names what should run is a `targetRoute`, where a rollback is an ordinary offer. Source: docs/routes.md#targetroute.

### HIGH: A feed route with no reader for its subject

`new Beacon({ routes: { web: targetRoute({ source, mechanism: browserReload() }) } })` without `running.web` throws `INVALID_CONFIGURATION` when constructed. Pass the reader under the subject the mechanism names. Source: docs/troubleshooting.md#the-beacon-throws-that-a-route-has-no-reader.

### HIGH: A source that answers `none` when the request fails

Returning `{ kind: "none", reason: "error" }` from a `catch` tells every route the authority has no release, which hides outages as "up to date". Let the read reject: the check says `failed` and the last observation stays. Source: docs/routes.md#sources.

### HIGH: A Beacon per render or per call site

`new Beacon(...)` inside a component, or in two modules, makes Beacons that never share a session; a second one opening the same native module fails with `DRIVER_FAILED`. Export one from `src/beacon.ts`. Source: docs/troubleshooting.md#driver-failed-when-opening.

### MEDIUM: Mismatched identity words

A reader under `web-artifact` and a source under `git-sha` are `incomparable-identity`, and the route says `inconclusive` with both words in `detail`. Use the same authority and domain on both sides. Source: docs/routes.md#the-observation.

### MEDIUM: A token in `partition`

The partition reaches your client as part of the scope and is written in plain text into the journal key. Use an opaque account id. Source: docs/scopes.md#partitions.

## Completion

- `new Beacon(...)` does not throw, and every route name you use autocompletes from `Register`.
- After a check (beacon-runtime), each route's observation is `available`, `none` or `inconclusive` with a reason you expect; `inconclusive` with `missing-current-identity` or `incomparable-identity` means a reader or identity is wrong.
- No code compares version strings outside a route or a version strategy.
