---
name: svelte-beacon
description: "Use when reading a Beacon in Svelte 5.7+ or SvelteKit with @priemskiyyy/beacon-svelte: BeaconProvider (start prop, children), the Register augmentation, utilities useRoute, useRunning, useSupport, useTransitions, useBeaconStatus, useObservable returning a ReadableValue read through .current, selectors with { isEqual }, useBeacon().current for commands, useDisruption, {#key} for a changing route name, effect ordering, and server rendering with a Beacon per request. Covers destructuring .current in the script, utilities called in handlers or effects, $state inside selectors and stores-era $ syntax."
metadata:
  purpose: "Teach the Svelte 5 binding over one Beacon: the provider owns the session, utilities called at initialization return ReadableValue objects whose current follows Beacon through untracked selectors, and commands run from handlers."
  type: framework
  library: "@priemskiyyy/beacon-svelte"
  library_version: "0.1.0"
  framework: svelte
sources:
  - src/index.ts
  - priemskiyyy/beacon:docs/svelte.md
requires:
  - "@priemskiyyy/beacon#declare-beacon"
  - "@priemskiyyy/beacon#beacon-runtime"
  - "@priemskiyyy/beacon#route-commands"
---

# Beacon in Svelte

Read declare-beacon, beacon-runtime and route-commands first. The Beacon is created once at module scope (per request on a server); `BeaconProvider` holds its session while mounted and the utilities subscribe to it. Requires Svelte 5.7 or later; the package ships its sources for your bundler's Svelte plugin to compile.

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

export const createBeacon = () =>
  new Beacon({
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

export const beacon = createBeacon();

declare module "@priemskiyyy/beacon-svelte" {
  interface Register {
    beacon: ReturnType<typeof createBeacon>;
  }
}
```

```svelte
<!-- src/Root.svelte -->
<script lang="ts">
  import { BeaconProvider } from "@priemskiyyy/beacon-svelte";
  import type { RegisteredBeacon } from "@priemskiyyy/beacon-svelte";
  import type { Snippet } from "svelte";

  type RootProps = { beacon: RegisteredBeacon; children: Snippet };

  const { beacon, children }: RootProps = $props();
</script>

<BeaconProvider {beacon}>
  {@render children()}
</BeaconProvider>
```

The provider's pre effect calls `beacon.start()` (untracked) and returns its stop as cleanup; it runs before children's effects, so a check in a child's `onMount` finds the session running. It never disposes and never checks. `start={false}` leaves the session to you. Without `Register`, route-name utilities fail to compile; `Register` must be an `interface`.

## Core Patterns

### Read `.current` from utilities

```svelte
<!-- src/Status.svelte -->
<script lang="ts">
  import {
    useBeaconStatus,
    useRoute,
    useRunning,
    useSupport,
  } from "@priemskiyyy/beacon-svelte";

  const checking = useRoute("web", ({ check }) => check.state === "checking");
  const running = useRunning(({ web }) => web.state);
  const session = useBeaconStatus(({ state }) => state);
  const unsupported = useSupport(({ status }) => status === "unsupported");
  const summary = useRoute(
    "web",
    ({ observation }) => ({ status: observation.status }),
    { isEqual: (previous, next) => previous.status === next.status },
  );
</script>

<p>
  {session.current}
  {running.current}
  {summary.current.status}
  {#if checking.current}checking{/if}
  {#if unsupported.current}unsupported{/if}
</p>
```

Each reading utility returns a `ReadableValue` (`useDisruption` returns nothing): read `current` in markup, `$derived` or `$effect`, and Svelte tracks it; never write it. A selection is stored raw (no proxy) and changes only when it differs by `isEqual` (`Object.is` by default), so a selector that builds an object needs one. `useObservable(observable, selector?, options?)` reads any other observable, such as `beacon.current.route("web").native`. Call utilities while the component initializes, as with `getContext`.

### Know what is read once and what is untracked

The route name, observable, selector and options are read once at initialization; for a name that changes, wrap the component in `{#key name}`. The selector runs untracked: a `$state` it reads never re-runs it. Combine your own state in `$derived`:

```svelte
<!-- src/Label.svelte -->
<script lang="ts">
  import { useRoute } from "@priemskiyyy/beacon-svelte";

  type LabelProps = { prefix: string };

  const { prefix }: LabelProps = $props();

  const status = useRoute("web", ({ observation }) => observation.status);
  const label = $derived(`${prefix}: ${status.current}`);
</script>

<span>{label}</span>
```

Until mount, `current` holds the value from before any session; the first render, on the server and in the browser, shows it. The provider's Beacon is followed: `useBeacon().current` changes at once and each utility's value follows in an effect created when it was called, so write your `$effect`s after calling the utilities.

### Run commands from handlers

```svelte
<!-- src/UpdateBanner.svelte -->
<script lang="ts">
  import { useBeacon, useRoute } from "@priemskiyyy/beacon-svelte";

  const beacon = useBeacon();
  const observation = useRoute("web", (snapshot) => snapshot.observation);

  const update = async () => {
    if (observation.current.status !== "available") {
      return;
    }

    const outcome = await beacon.current
      .route("web")
      .reload({ offer: observation.current.offer });

    if (outcome.status === "blocked") {
      console.info(outcome.reasons.map((reason) => reason.code));
    }
  };
</script>

{#if observation.current.status === "available"}
  <button onclick={update}>Update</button>
{/if}
```

`useBeacon()` returns the provider's Beacon through `current`. It and every utility that reads the provider's Beacon throw `BeaconError` with `INVALID_CONFIGURATION` without a provider, naming the utility: `useRoute needs a BeaconProvider (from @priemskiyyy/beacon-svelte) above it.` `useObservable` needs no provider.

### Guard unsaved input with `useDisruption`

```svelte
<!-- src/Draft.svelte -->
<script lang="ts">
  import { useDisruption } from "@priemskiyyy/beacon-svelte";

  let draft = $state("");
  let saved = $state("");

  useDisruption({
    name: "draft",
    reserve: () =>
      draft === saved
        ? { status: "reserved" }
        : { status: "blocked", code: "unsaved-draft" },
  });
</script>

<textarea bind:value={draft}></textarea>
<button onclick={() => (saved = draft)}>Save</button>
```

It registers on mount and unregisters on destroy; Beacon reads the participant when it asks, so the closure sees current `$state`. A reservation outlives the component until the command ends, so work that must survive the view belongs in a service participant.

### Render on the server

Effects never run on the server, so a server render starts nothing and registers no participant. Create a Beacon per request (in SvelteKit, in the root layout's script) and pass it to the root as a prop; never start it on the server. `render` from `svelte/server` is lazy: read `body` before asserting what the render did.

## Common Mistakes

### HIGH: Destructuring `current` in the script

Wrong:

```svelte
<!-- src/Banner.svelte -->
<script lang="ts">
  import { useRoute } from "@priemskiyyy/beacon-svelte";

  const { current: observation } = useRoute(
    "web",
    (snapshot) => snapshot.observation,
  );
</script>

{#if observation.status === "available"}
  <button>Update</button>
{/if}
```

Correct: keep the object and read `observation.current.status` in markup, `$derived` or `$effect`. Destructuring reads `current` once at initialization, before mount, when it is still the snapshot from before any session. Source: docs/svelte.md#what-is-read-once.

### HIGH: Calling a utility in a handler or `$effect`

Wrong:

```ts
// src/update.ts
import { useBeacon } from "@priemskiyyy/beacon-svelte";

export const update = async () => {
  const beacon = useBeacon();
  const route = beacon.current.route("web");
  const { observation } = route.state.get();

  if (observation.status === "available") {
    await route.reload({ offer: observation.offer });
  }
};
```

Correct:

```ts
// src/useUpdate.ts
import { useBeacon } from "@priemskiyyy/beacon-svelte";

export const useUpdate = () => {
  const beacon = useBeacon();

  return async () => {
    const route = beacon.current.route("web");
    const { observation } = route.state.get();

    if (observation.status === "available") {
      await route.reload({ offer: observation.offer });
    }
  };
};
```

Utilities that read the provider use Svelte's `getContext`, which only works while a component initializes, so a call from a handler or an effect throws. Call them at the top of the component script (here, `const update = useUpdate()`) and use `beacon.current` in handlers. Source: docs/svelte.md#the-utilities.

### HIGH: A changing route name

The name is read once, so `useRoute(props.name)` keeps the first route. Key the component: `{#key name}<RouteStatus {name} />{/key}`. Source: docs/svelte.md#what-is-read-once.

### MEDIUM: `$state` inside a selector

The selector is untracked, so it never re-runs when that state changes. Select from Beacon's value only and combine in `$derived`. Source: docs/svelte.md#what-is-read-once.

### MEDIUM: Store syntax

The utilities return objects with a `current` getter, not Svelte stores, so `$observation` is a type error. Read `.current`. Source: docs/svelte.md#the-utilities.

### MEDIUM: An `$effect` written before the utility

When the provider's Beacon changes it runs once with the new Beacon and the old value. Call utilities first, write effects after. To act on a change, subscribe to the route's state (beacon-runtime) instead of reading `current` in an `$effect`. Source: docs/svelte.md#when-the-provider-s-beacon-changes.

## Completion

- One `BeaconProvider` per Beacon at the root; a Beacon per request on the server, registered with `interface Register`.
- Utilities are called at initialization with literal names (or under `{#key}`), and `.current` is read only in markup, `$derived` or `$effect`.
- Commands run in handlers through `useBeacon().current`.
