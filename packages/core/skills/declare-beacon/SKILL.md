---
name: declare-beacon
description: "Use when adding update checks or release awareness to an app with @priemskiyyy/beacon: creating the one Beacon, choosing a route for a web deployment, an app store or a release feed, telling Beacon which build is running, connecting a release manifest or your own release API, or typing route names for a framework binding. Not for starting, checking or reading state (beacon-runtime), or calling commands (route-commands)."
metadata:
  purpose: "Teach how to declare one Beacon whose routes compare what an authority wants with what a local reader says is running, so update decisions come from typed routes and comparable identities instead of hand-written version comparisons."
  type: core
  library: "@priemskiyyy/beacon"
  library_version: "0.1.1"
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

A Beacon compares three things and never mixes them up: what is running (from local readers), what an authority wants (from sources), and what an update provider has prepared (from drivers). You declare it once. beacon-runtime starts and observes it, and route-commands acts on it.

## Rules

- Create one Beacon per JavaScript runtime, at module scope in `src/beacon.ts`, and register its type ("Setup").
- Use `targetRoute` for a deployment that names the build to run; use `newerRoute` only where a newer version is the update ("Pick the route kind from who owns the question").
- Read what runs from the build, the native module or the browser, never from a remote manifest ("Give every feed route a reader for its subject").
- Keep one source per authority, and give each consumer its own view with `select` ("Keep one source per authority and select a view per consumer").
- Let a failed read reject; never answer `none` for a failure ("Write a source for your own release API").
- Compare releases through identities, never through version strings ("Name releases with comparable identities").

## Setup

```ts
// src/beacon.ts
/// <reference types="vite/client" />
import { Beacon, targetRoute } from "@priemskiyyy/beacon";
import { browserReload, webBuild } from "@priemskiyyy/beacon-browser";
import { standardManifestSource } from "@priemskiyyy/beacon-http";

export const scope = {
  application: "com.example.notes",
  environment: "production",
  platform: "web",
  distribution: "public-web",
};

export const releases = standardManifestSource({
  url: "/releases.json",
  routes: { web: { kind: "target" } },
});

export const beacon = new Beacon({
  scope,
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

- Constructing reads the options once and starts nothing: no timer, no clock read, no reader called, no request.
- Create one Beacon per JavaScript runtime, at module scope, and hand it to the framework binding's `BeaconProvider`.
- The `Register` block types every route name and offer the hooks read. Write one per binding package you use. The React one is above; the others name `beacon-vue`, `beacon-solid` or `beacon-svelte`.
- Declaration merging needs `interface`, not `type`.

| Option     | Meaning                                                                              |
| ---------- | ------------------------------------------------------------------------------------ |
| `scope`    | application, environment, platform and distribution, plus an optional partition      |
| `routes`   | named routes: `targetRoute`, `newerRoute`, or a driver route an adapter returns      |
| `running`  | one local reader per subject (web, native, bundle or worker), and an optional `boot` |
| `policy`   | a support policy (support-policy skill)                                              |
| `journal`  | the transition journal, off by default (transition-journal skill)                    |
| `timeouts` | running, check, settlement and journal, each 10,000 ms by default                    |
| `clock`    | a `BeaconClock`; tests pass `createTestClock()` (test-beacon skill)                  |

## Core Patterns

### Pick the route kind from who owns the question

Use this for every route: who decides what should run picks the kind.

```ts
import { Beacon } from "@priemskiyyy/beacon";
import { serviceWorker } from "@priemskiyyy/beacon-service-worker";
import { scope } from "src/beacon";

export const worker = new Beacon({
  scope,
  routes: {
    worker: serviceWorker({
      registration: () => navigator.serviceWorker.getRegistration(),
    }),
  },
});
```

| You have                                                                                | Route                                                 | Offers                                           |
| --------------------------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------ |
| a deployment that names the build to run, rollbacks included                            | `targetRoute({ source, mechanism })`                  | any comparable release different from what runs  |
| a store or feed where only a newer version is an update                                 | `newerRoute({ source, version, current, mechanism })` | a candidate the strategy admits and orders newer |
| an update provider that checks, prepares and acts itself (Expo, Play, a service worker) | the adapter's route, as it is                         | what the update provider reports                 |

- A feed route (`targetRoute` or `newerRoute`) takes offers from a source and commands from a mechanism. The mechanism names the subject its commands replace: `browserReload()` is web, and `appStoreHandoff()` is native.
- The route's methods come from the commands of its mechanism or driver, so `browserReload()` gives `route.reload`.

Read [newer routes](references/newer-route.md) when only a newer version is an update, such as an app store or a release feed.

### Keep one source per authority and select a view per consumer

Use this when a route and a support policy, or two routes, read the same manifest.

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

- Views of one source share one read and one accepted document, so a route and a policy never see two revisions.
- Two `standardManifestSource` calls for the same URL make two sources with two reads.

### Give every feed route a reader for its subject

Use this for every `targetRoute` and `newerRoute`: the reader says what runs.

```ts
import type { RunningReaders } from "@priemskiyyy/beacon";
import { webBuild } from "@priemskiyyy/beacon-browser";

export const running = {
  web: webBuild({ id: import.meta.env.VITE_BUILD_ID }),
} satisfies RunningReaders;
```

| Subject  | Reader                                               | Package                           |
| -------- | ---------------------------------------------------- | --------------------------------- |
| `web`    | `webBuild({ id })`, from the id the bundler injected | `@priemskiyyy/beacon-browser`     |
| `native` | `expoApplication`                                    | `@priemskiyyy/beacon-expo`        |
| `native` | `deviceInfo`                                         | `@priemskiyyy/beacon-device-info` |
| `bundle` | `expoBundle`                                         | `@priemskiyyy/beacon-expo`        |
| `bundle` | `codePushBundle`                                     | `@priemskiyyy/beacon-code-push`   |

- A reader answers what runs from the build, the native module or the browser, never from a remote manifest.
- `new Beacon` throws `INVALID_CONFIGURATION` for a feed route whose subject has no reader, because the route could never offer anything. The message reads: `Route "web" compares against the "web" subject, but running.web has no reader.`
- Driver routes need no reader: `expoUpdates` supplies the `bundle` reader itself, and a reader you pass always wins.
- A subject that is not `known` is never read as an old version: a route compared against it says `inconclusive`.

### Name releases with comparable identities

Use this when you write a reader or a source of your own.

```ts
import type { RunningReaders } from "@priemskiyyy/beacon";
import { WEB_ARTIFACT_DOMAIN } from "@priemskiyyy/beacon/adapter";

declare const BUILD_ID: string;

export const running = {
  web: ({ scope }) => ({
    identity: {
      status: "known",
      authority: scope.application,
      domain: WEB_ARTIFACT_DOMAIN,
      value: BUILD_ID,
    },
    label: null,
    raw: {},
  }),
} satisfies RunningReaders;
```

A reader of your own is a function, optionally of `{ scope }`, that answers `{ identity, label, raw }`. An identity is `{ status: "known", authority, domain, value }` or `{ status: "unknown", reason }`.

Use the words the readers use; a web build's authority is `scope.application`.

| Release                           | Domain word            | Constant from `@priemskiyyy/beacon/adapter` |
| --------------------------------- | ---------------------- | ------------------------------------------- |
| a web build under the application | `web-artifact`         | `WEB_ARTIFACT_DOMAIN`                       |
| an Android binary                 | `android-version-code` | `ANDROID_VERSION_CODE_DOMAIN`               |
| an iOS binary                     | `ios-build`            | `IOS_BUILD_DOMAIN`                          |

- Two known identities compare only within one authority and one domain. An unknown identity equals nothing, not even another unknown one.
- Labels, versions and URLs are not identities.
- The standard manifest's text identity on a target route already means `scope.application` and `web-artifact`.

### Write a source for your own release API

Use this when your releases come from your own backend instead of the standard manifest.

```ts
// src/deployments.ts
import type {
  NoneDecision,
  ReleaseScope,
  TargetDecision,
} from "@priemskiyyy/beacon";
import { createReleaseSource } from "@priemskiyyy/beacon/adapter";

type Deployment = { web: TargetDecision | NoneDecision };

declare const getDeployment: (options: {
  scope: ReleaseScope;
  signal: AbortSignal;
}) => Promise<{ deployment: Deployment; expiresAt: number }>;

export const deployments = createReleaseSource<Deployment>({
  name: "internal-release-api",
  read: async ({ scope, signal }) => {
    const { deployment, expiresAt } = await getDeployment({ scope, signal });

    return { document: deployment, expiresAt };
  },
});
```

- `read` gets the scope, an abort signal, the attempt and the Beacon's clock. It answers a validated document or rejects.
- A rejection fails the check and keeps the last accepted observation; it never means "no release".
- Give `expiresAt` (epoch milliseconds) whenever the backend can, or the answer never goes stale by time. `revision`, `digest` and `issuer` let Beacon reject a stale copy.
- A full adapter package is the write-adapter skill.

### Scope one Beacon to one application, environment, platform and distribution

Use this to say whose releases the Beacon reads, and to separate accounts whose answers differ.

```ts
import { scope } from "src/beacon";

declare const accountId: string;

export const accountScope = { ...scope, partition: accountId };
```

Every read, cache and journal record belongs to the scope. Adapters read it:

- a standard manifest that states another scope is refused;
- `appStoreLookup` makes no request outside `app-store`;
- `googlePlay` reads the Android id from `scope.application`.

`partition` names an account as opaque text when answers differ by account. Switching accounts at runtime is `replaceScope` (beacon-runtime).

## Common Mistakes

### HIGH: Reading what runs from the manifest

Wrong:

```ts
import type { ReleaseIdentity, RunningReaders } from "@priemskiyyy/beacon";

declare const fetchManifest: () => Promise<{
  routes: { web: { release: { identity: ReleaseIdentity } } };
}>;

export const running = {
  web: async () => {
    const manifest = await fetchManifest();

    return {
      identity: manifest.routes.web.release.identity,
      label: null,
      raw: {},
    };
  },
} satisfies RunningReaders;
```

Correct:

```ts
import type { RunningReaders } from "@priemskiyyy/beacon";
import { webBuild } from "@priemskiyyy/beacon-browser";

export const running = {
  web: webBuild({ id: import.meta.env.VITE_BUILD_ID }),
} satisfies RunningReaders;
```

A reader that copies the authority's answer makes every check say `same-identity`, so nothing is ever offered. The running build is the id the bundler wrote into the code. Source: docs/mental-model.md#running-facts, docs/browser.md#what-the-running-fact-must-say.

### HIGH: Comparing version strings yourself

Wrong:

```ts
declare const manifest: { version: string };
declare const APP_VERSION: string;
declare const showBanner: () => void;

if (manifest.version !== APP_VERSION) {
  showBanner();
}
```

Correct:

```ts
import { beacon } from "src/beacon";

declare const showBanner: () => void;

export const stop = beacon.route("web").state.subscribe(() => {
  if (beacon.route("web").state.get().observation.status === "available") {
    showBanner();
  }
});
```

The string check offers on an unknown or empty version, cannot tell another authority's id from a newer one, and has no evidence lifetime. Read the route's observation instead: `available` is the only status with an offer, and `inconclusive` says why it cannot tell. Source: README.md#why-not-just-compare-two-version-strings.

### HIGH: `newerRoute` for a deployment that rolls back

Wrong:

```ts
import { newerRoute } from "@priemskiyyy/beacon";
import { semver } from "@priemskiyyy/beacon/versions";
import { browserReload } from "@priemskiyyy/beacon-browser";
import { standardManifestSource } from "@priemskiyyy/beacon-http";

const deployment = standardManifestSource({
  url: "/releases.json",
  routes: { web: { kind: "candidate", order: "text" } },
});

export const web = newerRoute({
  source: deployment.select((manifest) => manifest.routes.web),
  version: semver(),
  current: (release) => release?.label ?? null,
  mechanism: browserReload(),
});
```

Correct:

```ts
import { targetRoute } from "@priemskiyyy/beacon";
import { browserReload } from "@priemskiyyy/beacon-browser";
import { releases } from "src/beacon";

export const web = targetRoute({
  source: releases.select((manifest) => manifest.routes.web),
  mechanism: browserReload(),
});
```

Under `newerRoute`, a deployment that moves back to an older build answers `none` with `older-than-current`, so users keep the bad build. A deployment that names what should run is a `targetRoute`, where a rollback is an ordinary offer. Source: docs/routes.md#targetroute.

### HIGH: A feed route with no reader for its subject

Wrong:

```ts
import { Beacon, targetRoute } from "@priemskiyyy/beacon";
import { browserReload } from "@priemskiyyy/beacon-browser";
import { releases, scope } from "src/beacon";

export const notes = new Beacon({
  scope,
  routes: {
    web: targetRoute({
      source: releases.select((manifest) => manifest.routes.web),
      mechanism: browserReload(),
    }),
  },
});
```

Correct:

```ts
import { Beacon, targetRoute } from "@priemskiyyy/beacon";
import { browserReload, webBuild } from "@priemskiyyy/beacon-browser";
import { releases, scope } from "src/beacon";

export const notes = new Beacon({
  scope,
  running: { web: webBuild({ id: import.meta.env.VITE_BUILD_ID }) },
  routes: {
    web: targetRoute({
      source: releases.select((manifest) => manifest.routes.web),
      mechanism: browserReload(),
    }),
  },
});
```

Without `running.web`, the constructor throws `INVALID_CONFIGURATION`. Pass the reader under the subject the mechanism names. Source: docs/troubleshooting.md#the-beacon-throws-that-a-route-has-no-reader.

### HIGH: A source that answers `none` when the request fails

Wrong:

```ts
import type { NoneDecision, TargetDecision } from "@priemskiyyy/beacon";
import { createReleaseSource } from "@priemskiyyy/beacon/adapter";

type Deployment = { web: TargetDecision | NoneDecision };

declare const fetchDeployment: (signal: AbortSignal) => Promise<Deployment>;

export const deployments = createReleaseSource<Deployment>({
  name: "internal-release-api",
  read: async ({ signal }) => {
    try {
      return { document: await fetchDeployment(signal) };
    } catch {
      return { document: { web: { kind: "none", reason: "error" } } };
    }
  },
});
```

Correct:

```ts
import type { NoneDecision, TargetDecision } from "@priemskiyyy/beacon";
import { createReleaseSource } from "@priemskiyyy/beacon/adapter";

type Deployment = { web: TargetDecision | NoneDecision };

declare const fetchDeployment: (signal: AbortSignal) => Promise<Deployment>;

export const deployments = createReleaseSource<Deployment>({
  name: "internal-release-api",
  read: async ({ signal }) => ({ document: await fetchDeployment(signal) }),
});
```

The `catch` tells every route the authority has no release, which hides outages as "up to date". Let the read reject: the check says `failed`, and the last observation stays. Source: docs/routes.md#sources.

### HIGH: A Beacon per render or per call site

Wrong:

```ts
import { Beacon } from "@priemskiyyy/beacon";
import { scope } from "src/beacon";

export const checkForUpdates = () => {
  const beacon = new Beacon({ scope, routes: {} });

  beacon.start();

  return beacon.check({ reason: "manual" });
};
```

Correct:

```ts
import { beacon } from "src/beacon";

export const checkForUpdates = () => beacon.check({ reason: "manual" });
```

A `new Beacon(...)` inside a component, or in two modules, makes Beacons that never share a session, and a second one opening the same native module fails with `DRIVER_FAILED`. Export one from `src/beacon.ts`. Source: docs/troubleshooting.md#driver-failed-when-opening.

### MEDIUM: Mismatched identity words

A reader under `web-artifact` and a source under `git-sha` are `incomparable-identity`. The route says `inconclusive`, with both words in `detail`. Use the same authority and domain on both sides. Source: docs/routes.md#the-observation.

### MEDIUM: A token in `partition`

The partition reaches your client as part of the scope, and it is written in plain text into the journal key. Use an opaque account id. Source: docs/scopes.md#partitions.

## Completion

- Load `src/beacon.ts` in the app or in a test. `new Beacon(...)` must not throw; if it throws `INVALID_CONFIGURATION` for a missing reader, add the reader under the subject the route's mechanism names.
- Run `tsc` on a file that calls `beacon.route("web")` through the framework binding. Every route name you use must autocomplete from `Register`; if not, add the `Register` block for that binding package, written as an `interface`.
- Run a check (beacon-runtime) and read each route's observation. Expect `available`, `none`, or `inconclusive` with a reason you expect. `inconclusive` with `missing-current-identity` or `incomparable-identity` means a reader or an identity is wrong: give both sides the same authority and domain.
- Search for version comparisons outside a route or a version strategy (for example `version !==`). Expect none; replace each with a route's observation.
