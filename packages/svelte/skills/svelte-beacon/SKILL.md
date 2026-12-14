---
name: svelte-beacon
description: "Use when showing update state from a Beacon in a Svelte 5.7 or later or SvelteKit app with @priemskiyyy/beacon-svelte: putting the Beacon into the component tree, rendering a banner or status from a route, running an update from a button, keeping unsaved input from being lost to a reload, and rendering on the server. Not for scheduling checks (check-triggers), explaining command outcomes (route-commands) or declaring the Beacon (declare-beacon)."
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

Read declare-beacon, beacon-runtime and route-commands first. This binding requires Svelte 5.7 or later. The package ships its sources for your bundler's Svelte plugin to compile.

## Rules

- Create the Beacon once at module scope, or once per request on a server, and mount one `BeaconProvider` for it at the root (Setup).
- Call utilities at the top of the component script, with a literal route name or under `{#key}` (Read current from utilities).
- Read `.current` in markup, `$derived` or `$effect`, never once in the script (Common Mistakes: Destructuring current in the script).
- Combine a selection with your own state in `$derived` (Combine a selection with your own state).
- Run commands from handlers through the `useBeacon()` value you took at initialization (Run commands from handlers).
- Act on a change by subscribing to the route's state, never by reading `current` in an `$effect` (Common Mistakes: An effect written before the utility).
- Guard unsaved input with `useDisruption` (Guard unsaved input with useDisruption).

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

- The provider's pre effect calls `beacon.start()` untracked and returns the stop as its cleanup.
- That effect runs before the children's effects, so a check in a child's `onMount` finds the session running.
- The provider never disposes the Beacon and never checks.
- `start={false}` leaves the session to you.
- Without `Register`, utilities that take a route name fail to compile. `Register` must be an `interface`.

## Core Patterns

### Read `current` from utilities

Use a reading utility whenever a component renders something from the Beacon.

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

- Each reading utility returns a `ReadableValue`. Read `current` in markup, `$derived` or `$effect`, and Svelte tracks it. Never write it.
- A selection is stored raw, without a proxy. It changes only when it differs by `isEqual`, which is `Object.is` by default, so a selector that builds an object needs one.
- `useObservable(observable, selector?, options?)` reads any other observable, such as `beacon.current.route("web").native`.
- Call utilities while the component initializes, as with `getContext`. `useDisruption` returns nothing.

### Combine a selection with your own state

Use `$derived` when a value depends on Beacon and on your own state.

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

- The route name, observable, selector and options are read once, at initialization. For a name that changes, wrap the component in `{#key name}`.
- The selector runs untracked, so a `$state` it reads never runs it again.
- Until mount, `current` holds the value from before any session. The first render shows it, on the server and in the browser.
- The provider's Beacon is followed. `useBeacon().current` changes at once, and each utility's value follows in an effect created when it was called, so write your `$effect`s after calling the utilities.

### Run commands from handlers

Use the `useBeacon()` value when a button runs a command or a check.

```svelte
<!-- src/UpdateBanner.svelte -->
<script module lang="ts">
  import type { CommandOutcome } from "@priemskiyyy/beacon";
  import type { BrowserReloadReceipt } from "@priemskiyyy/beacon-browser";

  declare const explain: (
    outcome: CommandOutcome<BrowserReloadReceipt>,
  ) => string;
</script>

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

    console.info(explain(outcome));
  };
</script>

{#if observation.current.status === "available"}
  <button onclick={update}>Update</button>
{/if}
```

- `useBeacon()` returns the provider's Beacon through `current`.
- `explain` is route-commands' exhaustive wording of every outcome, so no `failed` or `indeterminate` goes unreported.
- `useBeacon` and every utility that reads the provider's Beacon throw `BeaconError` with `INVALID_CONFIGURATION` without a provider. The message names the utility: `useRoute needs a BeaconProvider (from @priemskiyyy/beacon-svelte) above it.`
- `useObservable` needs no provider.

### Guard unsaved input with `useDisruption`

Use it while a component holds input that a reload would lose.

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

- It registers on mount and unregisters on destroy.
- Beacon reads the participant when it asks, so the closure sees the current `$state`.
- A reservation outlives the component until the command ends. Work that must survive the view belongs in a service participant.

### Render on the server

Use a Beacon per request, which in SvelteKit means creating it in the script of the root layout.

```svelte
<!-- src/routes/+layout.svelte -->
<script lang="ts">
  import { BeaconProvider } from "@priemskiyyy/beacon-svelte";
  import type { Snippet } from "svelte";
  import { createBeacon } from "src/beacon";

  type LayoutProps = { children: Snippet };

  const { children }: LayoutProps = $props();

  const beacon = createBeacon();
</script>

<BeaconProvider {beacon}>
  {@render children()}
</BeaconProvider>
```

- The layout script runs for each request on the server and once in the browser. Outside SvelteKit, pass a new Beacon to the root as a prop for each request.
- Effects never run on the server, so a server render starts nothing and registers no participant. Never start the Beacon on the server.
- `render` from `svelte/server` is lazy. Read `body` before you assert what the render did.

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

Correct:

```svelte
<!-- src/Banner.svelte -->
<script lang="ts">
  import { useRoute } from "@priemskiyyy/beacon-svelte";

  const observation = useRoute("web", (snapshot) => snapshot.observation);
</script>

{#if observation.current.status === "available"}
  <button>Update</button>
{/if}
```

Destructuring reads `current` once at initialization, before mount, when it is still the snapshot from before any session. Keep the object and read `observation.current.status` in markup, `$derived` or `$effect`. Source: docs/svelte.md#what-is-read-once.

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

Utilities that read the provider use Svelte's `getContext`, which works only while a component initializes, so a call from a handler or an effect throws. Call them at the top of the component script, here with `const update = useUpdate()`, and use `beacon.current` in handlers. Source: docs/svelte.md#the-utilities.

### HIGH: A changing route name

`RouteStatus` reads its route name once, on purpose, so it reads the prop untracked:

```svelte
<!-- src/RouteStatus.svelte -->
<script lang="ts">
  import { useRoute } from "@priemskiyyy/beacon-svelte";
  import type { RegisteredRouteName } from "@priemskiyyy/beacon-svelte";
  import { untrack } from "svelte";

  type RouteStatusProps = { name: RegisteredRouteName };

  const { name }: RouteStatusProps = $props();

  const status = useRoute(
    untrack(() => name),
    ({ observation }) => observation.status,
  );
</script>

<span>{status.current}</span>
```

Wrong:

```svelte
<!-- src/Routes.svelte -->
<script lang="ts">
  import type { RegisteredRouteName } from "@priemskiyyy/beacon-svelte";
  import RouteStatus from "src/RouteStatus.svelte";

  type RoutesProps = { name: RegisteredRouteName };

  const { name }: RoutesProps = $props();
</script>

<RouteStatus {name} />
```

Correct:

```svelte
<!-- src/Routes.svelte -->
<script lang="ts">
  import type { RegisteredRouteName } from "@priemskiyyy/beacon-svelte";
  import RouteStatus from "src/RouteStatus.svelte";

  type RoutesProps = { name: RegisteredRouteName };

  const { name }: RoutesProps = $props();
</script>

{#key name}
  <RouteStatus {name} />
{/key}
```

The name is read once, so `useRoute(props.name)` keeps the first route. `{#key name}` creates the component again when the name changes. Source: docs/svelte.md#what-is-read-once.

### MEDIUM: `$state` inside a selector

The selector is untracked, so it never runs again when that state changes. Select from Beacon's value only and combine in `$derived`. Source: docs/svelte.md#what-is-read-once.

### MEDIUM: Store syntax

The utilities return objects with a `current` getter, not Svelte stores, so `$observation` is a type error. Read `.current`. Source: docs/svelte.md#the-utilities.

### MEDIUM: An effect written before the utility

When the provider's Beacon changes, an `$effect` written before the utility runs once with the new Beacon and the old value. Call utilities first, and write effects after them. To act on a change, subscribe to the route's state (beacon-runtime) instead of reading `current` in an `$effect`. Source: docs/svelte.md#when-the-provider-s-beacon-changes.

## Completion

- `svelte-check` passes and `useRoute("` autocompletes the route names. If it does not, add `interface Register` inside `declare module "@priemskiyyy/beacon-svelte"`.
- One `BeaconProvider` wraps the app at the root. On a server, a search for `createBeacon(` finds a call per request, never a shared module Beacon.
- No script destructures `current` or uses `$observation` store syntax. Replace either with a `.current` read in markup or `$derived`.
- A search for `useBeacon(` and `useRoute(` finds calls only at the top of a component script or of a `use` function called there. Move a call out of a handler or `$effect`, and key a changing route name with `{#key}`.
- No `$effect` reads `current` to act on it. Replace it with a subscription to the route's state.
- Clicking the update button runs the command through `beacon.current` in its handler. If it throws `INVALID_CONFIGURATION`, mount the component under `BeaconProvider`.
