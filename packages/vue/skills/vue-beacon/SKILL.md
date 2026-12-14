---
name: vue-beacon
description: 'Use when reading a Beacon in Vue 3.5+ with @priemskiyyy/beacon-vue: BeaconProvider (start prop, :start="false", withDefaults for a forwarded start, shallowRef for a swapped Beacon), the Register augmentation, composables useRoute, useRunning, useSupport, useTransitions, useBeaconStatus, useObservable returning read-only ComputedRef with selectors and { isEqual }, useBeacon().value for commands, useDisruption, what is read once (route name, selector), testing with nextTick and server rendering. Covers refs as route names, reading .value once in setup, composables called in handlers, and deep refs around the Beacon.'
metadata:
  purpose: "Teach the Vue binding over one Beacon: the provider owns the session, composables return read-only computed refs that follow Beacon through untracked selectors, and commands run from handlers with the Beacon taken in setup."
  type: framework
  library: "@priemskiyyy/beacon-vue"
  library_version: "0.1.0"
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

Read declare-beacon, beacon-runtime and route-commands first. The Beacon is created once at module scope; `BeaconProvider` holds its session while mounted and the composables subscribe to it. Requires Vue 3.5 or later; examples use `<script setup lang="ts">`.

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

Mount it with `createApp(Root, { beacon }).mount("#app")`; taking the Beacon as a prop lets a server render pass a fresh one. The provider calls `beacon.start()` just before it mounts, so a child's `onMounted` check finds the session running; it ends that session on unmount, never disposes and never checks. `:start="false"` leaves the session to you. A new `beacon` or `start` prop ends the old session. Without `Register`, composables that take a route name fail to compile; `Register` must be an `interface`.

## Core Patterns

### Read through composables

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

Every reading composable returns a read-only `ComputedRef` (`useDisruption` returns nothing): read `.value` in script, the template unwraps it. Writing `.value` warns and changes nothing. A selection changes only when it differs by `isEqual` (`Object.is` by default), so a selector that builds an object needs an `isEqual`. `useObservable(observable, selector?, options?)` reads any other observable, such as `beacon.value.route("web").native`. Call composables in `setup`.

### Know what is read once

The route name, observable, selector and options are read once, when the composable is called; pass a plain string, not a ref. The selector is not tracked, so a ref it reads never re-runs it: select from Beacon's value only, and combine with your state in a `computed`.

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

The provider's Beacon is the one thing followed: a new `beacon` prop moves every composable below it. In `setup`, a ref still holds the value from before any session and switches to the live value when the component mounts, so derive in a `computed` or the template. To act on a change, subscribe to the route's state (beacon-runtime) instead of watching a composable's ref.

### Run commands from handlers

```vue
<!-- src/UpdateBanner.vue -->
<script setup lang="ts">
import { useBeacon, useRoute } from "@priemskiyyy/beacon-vue";

const beacon = useBeacon();
const observation = useRoute("web", (snapshot) => snapshot.observation);

const update = async () => {
  if (observation.value.status !== "available") {
    return;
  }

  const outcome = await beacon.value
    .route("web")
    .reload({ offer: observation.value.offer });

  if (outcome.status === "blocked") {
    console.info(outcome.reasons.map((reason) => reason.code));
  }
};
</script>

<template>
  <button v-if="observation.status === 'available'" @click="update">
    Update
  </button>
</template>
```

`useBeacon()` is a `ComputedRef` of the provider's Beacon: use `beacon.value`. It and every composable that reads the provider's Beacon throw `BeaconError` with `INVALID_CONFIGURATION` without a provider, naming the composable: `useRoute needs a BeaconProvider (from @priemskiyyy/beacon-vue) above it.` `useObservable` needs no provider.

### Guard unsaved input with `useDisruption`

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

It registers once on mount and unregisters on unmount; Beacon calls its closures, which read the refs at that moment. A reservation outlives an unmount until the command ends, so work that must survive the view belongs in a service participant.

### Test and render on the server

Mount under `BeaconProvider` with a Beacon over the mock source (test-beacon), `await nextTick()` after a change, unmount the app at the end, and keep one copy of `vue` (`resolve.dedupe`). Server and hydrating renders read `getInitial()` (`unknown`, `pending`); create a Beacon per request with `createSSRApp(Root, { beacon: createBeacon() })` and never start it on the server.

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

Correct: `const isAvailable = useRoute("web", ({ observation }) => observation.status === "available")` and use it in the template. In `setup` the ref still holds the snapshot from before any session, so the copy is `false` forever. Source: docs/vue.md#what-is-read-once.

### HIGH: A ref as the route name or inside the selector

`useRoute(routeName)` with a `Ref<string>`, or a selector that reads a ref, is read once and never follows the ref. Pass a literal name and combine your refs in a `computed`. Source: docs/vue.md#what-is-read-once.

### HIGH: Calling `useBeacon` in a handler or timer

Outside `setup` Vue has no component, so it finds no provider and throws `INVALID_CONFIGURATION`. Take `const beacon = useBeacon()` in `setup` and use `beacon.value` in the handler. Source: docs/vue.md#commands-and-checks.

### MEDIUM: A deep `ref` around the Beacon

`ref(beacon)` wraps it in a reactive proxy. Keep a Beacon you swap in a `shallowRef`. Source: docs/vue.md#beaconprovider.

### MEDIUM: Forwarding `start` without a default

Vue reads an absent boolean prop as `false`, so a wrapper with `defineProps<{ start?: boolean }>()` turns the session off. Use `withDefaults(defineProps<{ start?: boolean }>(), { start: true })`. Source: docs/vue.md#beaconprovider.

### MEDIUM: An object selector without `isEqual`

It changes the ref on every snapshot change and re-runs every watcher. Select primitives or pass `{ isEqual }`. Source: docs/vue.md#selectors.

## Completion

- One `BeaconProvider` per Beacon at the root, the Beacon at module scope and registered with `interface Register`.
- Composables are called in `setup` with literal route names; derived values live in templates or `computed`, and no `watch` acts on a composable's ref.
- Commands run in handlers through the `useBeacon()` ref taken in `setup`.
