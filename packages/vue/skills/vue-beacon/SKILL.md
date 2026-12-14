---
name: vue-beacon
description: "Use when showing update state from a Beacon in a Vue 3.5 or later app with @priemskiyyy/beacon-vue: putting the Beacon into the app, rendering a banner or status from a route, running an update from a button, keeping unsaved input from being lost to a reload, testing components and rendering on the server. Not for scheduling checks (check-triggers), explaining command outcomes (route-commands) or declaring the Beacon (declare-beacon)."
metadata:
  purpose: "Teach the Vue binding over one Beacon: the provider owns the session, composables return read-only computed refs that follow Beacon through untracked selectors, and commands run from handlers with the Beacon taken in setup."
  type: framework
  library: "@priemskiyyy/beacon-vue"
  library_version: "0.1.1"
  framework: vue
sources:
  - src/index.ts
  - priemskiyyy/beacon:docs/vue.md
requires:
  - "@priemskiyyy/beacon#declare-beacon"
  - "@priemskiyyy/beacon#beacon-runtime"
  - "@priemskiyyy/beacon#route-commands"
---

# Beacon in Vue

Read declare-beacon, beacon-runtime and route-commands first. This binding requires Vue 3.5 or later, and the examples use `<script setup lang="ts">`.

## Rules

- Create the Beacon once at module scope, register it, and pass it to one `BeaconProvider` at the root (Setup).
- Call composables in `setup` with a literal route name (Read state through composables).
- Render a selection in the template, and combine it with your own refs in a `computed` (Combine a selection with your own refs).
- Run commands from handlers through the `useBeacon()` ref you took in `setup` (Run commands from handlers).
- Act on a change by subscribing to the route's state, never with a `watch` on a composable's ref (Combine a selection with your own refs).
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

declare module "@priemskiyyy/beacon-vue" {
  interface Register {
    beacon: ReturnType<typeof createBeacon>;
  }
}
```

```vue
<!-- src/Root.vue -->
<script setup lang="ts">
import { BeaconProvider } from "@priemskiyyy/beacon-vue";
import type { RegisteredBeacon } from "@priemskiyyy/beacon-vue";

type RootProps = { beacon: RegisteredBeacon };

defineProps<RootProps>();
</script>

<template>
  <BeaconProvider :beacon="beacon">
    <slot />
  </BeaconProvider>
</template>
```

Mount it with `createApp(Root, { beacon }).mount("#app")`. Taking the Beacon as a prop lets a server render pass a fresh one.

- The provider calls `beacon.start()` just before it mounts, so a check in a child's `onMounted` finds the session running.
- It ends that session on unmount. It never disposes the Beacon and never checks.
- `:start="false"` leaves the session to you.
- A new `beacon` or `start` prop ends the old session.
- Without `Register`, composables that take a route name fail to compile. `Register` must be an `interface`.

## Core Patterns

### Read state through composables

Use a reading composable whenever a component renders something from the Beacon.

```vue
<!-- src/Status.vue -->
<script setup lang="ts">
import {
  useBeaconStatus,
  useRoute,
  useRunning,
  useSupport,
} from "@priemskiyyy/beacon-vue";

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

<template>
  <p>
    {{ session }} {{ running }} {{ summary.status }}
    <span v-if="checking">checking</span>
    <span v-if="unsupported">unsupported</span>
  </p>
</template>
```

- Every reading composable returns a read-only `ComputedRef`. Read `.value` in script, and let the template unwrap it. Writing `.value` warns and changes nothing.
- A selection changes only when it differs by `isEqual`, which is `Object.is` by default, so a selector that builds an object needs one.
- `useObservable(observable, selector?, options?)` reads any other observable, such as `beacon.value.route("web").native`.
- Call composables in `setup`. `useDisruption` returns nothing.

### Combine a selection with your own refs

Use a `computed` when a value depends on Beacon and on your own state.

```ts
// src/useLabel.ts
import { useRoute } from "@priemskiyyy/beacon-vue";
import { computed } from "vue";
import type { Ref } from "vue";

export const useLabel = (prefix: Ref<string>) => {
  const status = useRoute("web", ({ observation }) => observation.status);

  return computed(() => `${prefix.value}: ${status.value}`);
};
```

- The route name, observable, selector and options are read once, when the composable is called. Pass a plain string, not a ref.
- The selector is not tracked, so a ref it reads never runs it again. Select from Beacon's value only.
- The provider's Beacon is the one thing followed: a new `beacon` prop moves every composable below it.
- In `setup`, a ref still holds the value from before any session and switches to the live value when the component mounts. Derive in a `computed` or the template. To act on a change, subscribe to the route's state (beacon-runtime) instead of watching a composable's ref.

### Run commands from handlers

Use the `useBeacon()` ref when a button runs a command or a check.

```vue
<!-- src/UpdateBanner.vue -->
<script setup lang="ts">
import type { CommandOutcome } from "@priemskiyyy/beacon";
import type { BrowserReloadReceipt } from "@priemskiyyy/beacon-browser";
import { useBeacon, useRoute } from "@priemskiyyy/beacon-vue";

declare const explain: (
  outcome: CommandOutcome<BrowserReloadReceipt>,
) => string;

const beacon = useBeacon();
const observation = useRoute("web", (snapshot) => snapshot.observation);

const update = async () => {
  if (observation.value.status !== "available") {
    return;
  }

  const outcome = await beacon.value
    .route("web")
    .reload({ offer: observation.value.offer });

  console.info(explain(outcome));
};
</script>

<template>
  <button v-if="observation.status === 'available'" @click="update">
    Update
  </button>
</template>
```

- `useBeacon()` is a `ComputedRef` of the provider's Beacon, so use `beacon.value`.
- `explain` is route-commands' exhaustive wording of every outcome, so no `failed` or `indeterminate` goes unreported.
- `useBeacon` and every composable that reads the provider's Beacon throw `BeaconError` with `INVALID_CONFIGURATION` without a provider. The message names the composable: `useRoute needs a BeaconProvider (from @priemskiyyy/beacon-vue) above it.`
- `useObservable` needs no provider.

### Guard unsaved input with `useDisruption`

Use it while a component holds input that a reload would lose.

```vue
<!-- src/Draft.vue -->
<script setup lang="ts">
import { useDisruption } from "@priemskiyyy/beacon-vue";
import { ref } from "vue";

const draft = ref("");
const saved = ref("");

useDisruption({
  name: "draft",
  reserve: () =>
    draft.value === saved.value
      ? { status: "reserved" }
      : { status: "blocked", code: "unsaved-draft" },
});
</script>

<template>
  <textarea v-model="draft" />
  <button @click="saved = draft">Save</button>
</template>
```

- It registers once on mount and unregisters on unmount.
- Beacon calls its closures, which read the refs at that moment.
- A reservation outlives an unmount until the command ends. Work that must survive the view belongs in a service participant.

### Test and render on the server

Use a Beacon per request on the server and the module Beacon in the browser: render with `createSSRApp(Root, { beacon: createBeacon() })`, and hydrate with `createSSRApp(Root, { beacon })`.

- Server and hydrating renders read `getInitial()`, where routes are `unknown` and running facts are `pending`. Render nothing until a route is `available`.
- Never start a Beacon on the server.
- In a test, mount under `BeaconProvider` with a Beacon over the mock source (test-beacon). Await `nextTick()` after a change, and unmount the app at the end.
- Keep one copy of `vue` in the test build with `resolve.dedupe`.

## Common Mistakes

### HIGH: Reading `.value` once in `setup`

Wrong:

```vue
<!-- src/Banner.vue -->
<script setup lang="ts">
import { useRoute } from "@priemskiyyy/beacon-vue";

const observation = useRoute("web", (snapshot) => snapshot.observation);
const isAvailable = observation.value.status === "available";
</script>

<template>
  <button v-if="isAvailable">Update</button>
</template>
```

Correct:

```vue
<!-- src/Banner.vue -->
<script setup lang="ts">
import { useRoute } from "@priemskiyyy/beacon-vue";

const isAvailable = useRoute(
  "web",
  ({ observation }) => observation.status === "available",
);
</script>

<template>
  <button v-if="isAvailable">Update</button>
</template>
```

In `setup` the ref still holds the snapshot from before any session, so the copy is `false` forever. Source: docs/vue.md#what-is-read-once.

### HIGH: A ref as the route name or inside the selector

Wrong:

```vue
<!-- src/RouteLabel.vue -->
<script setup lang="ts">
import { useRoute } from "@priemskiyyy/beacon-vue";
import { ref } from "vue";

const prefix = ref("Update");
const label = useRoute(
  "web",
  ({ observation }) => `${prefix.value}: ${observation.status}`,
);
</script>

<template>
  <span>{{ label }}</span>
</template>
```

Correct:

```vue
<!-- src/RouteLabel.vue -->
<script setup lang="ts">
import { useRoute } from "@priemskiyyy/beacon-vue";
import { computed, ref } from "vue";

const prefix = ref("Update");
const status = useRoute("web", ({ observation }) => observation.status);
const label = computed(() => `${prefix.value}: ${status.value}`);
</script>

<template>
  <span>{{ label }}</span>
</template>
```

The route name and the selector are read once, so a `Ref<string>` passed as the name, or a ref the selector reads, is never followed. Pass a literal name and combine your refs in a `computed`. Source: docs/vue.md#what-is-read-once.

### HIGH: Calling `useBeacon` in a handler or timer

Wrong:

```vue
<!-- src/CheckButton.vue -->
<script setup lang="ts">
import { useBeacon } from "@priemskiyyy/beacon-vue";

const check = () => useBeacon().value.check({ reason: "manual" });
</script>

<template>
  <button @click="check">Check for updates</button>
</template>
```

Correct:

```vue
<!-- src/CheckButton.vue -->
<script setup lang="ts">
import { useBeacon } from "@priemskiyyy/beacon-vue";

const beacon = useBeacon();

const check = () => beacon.value.check({ reason: "manual" });
</script>

<template>
  <button @click="check">Check for updates</button>
</template>
```

Outside `setup` Vue has no component, so `useBeacon` finds no provider and throws `INVALID_CONFIGURATION`. Take the ref in `setup` and use `beacon.value` in the handler. Source: docs/vue.md#commands-and-checks.

### MEDIUM: A deep `ref` around the Beacon

`ref(beacon)` wraps the Beacon in a reactive proxy. Keep a Beacon you swap in a `shallowRef`. Source: docs/vue.md#beaconprovider.

### MEDIUM: Forwarding `start` without a default

Vue reads an absent boolean prop as `false`, so a wrapper with `defineProps<{ start?: boolean }>()` turns the session off. Use `withDefaults(defineProps<{ start?: boolean }>(), { start: true })`. Source: docs/vue.md#beaconprovider.

### MEDIUM: An object selector without `isEqual`

It changes the ref on every snapshot change and runs every watcher again. Select a primitive, or pass `{ isEqual }`. Source: docs/vue.md#selectors.

## Completion

- `vue-tsc` passes and `useRoute("` autocompletes the route names. If it does not, add `interface Register` inside `declare module "@priemskiyyy/beacon-vue"`.
- A search for `new Beacon(` finds one call, in `src/beacon.ts`. One `BeaconProvider` wraps the app at the root. Move any other Beacon to module scope.
- A search for `useRoute(` and `useBeacon(` finds calls only at the top of `<script setup>` or of a composable, each with a literal route name. Move a call out of a handler or timer into `setup`.
- No `watch` acts on a composable's ref. Replace it with a subscription to the route's state.
- Clicking the update button runs the command through `beacon.value` in its handler. If it throws `INVALID_CONFIGURATION`, mount the component under `BeaconProvider`.
