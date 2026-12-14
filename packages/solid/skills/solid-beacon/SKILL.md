---
name: solid-beacon
description: "Use when reading a Beacon in Solid 1.9+ with @priemskiyyy/beacon-solid: BeaconProvider (start prop, start={false}), the Register augmentation, primitives useRoute, useRunning, useSupport, useTransitions, useBeaconStatus, useObservable returning accessors with untracked selectors and { isEqual }, useBeacon() accessor for commands, Show with an offer, useDisruption, effect ordering when the provider's Beacon changes, and server rendering. Covers destructuring accessors, signals as route names or inside selectors, primitives called in handlers, and acting from an effect created before the primitive."
metadata:
  purpose: "Teach the Solid binding over one Beacon: the provider owns the session, primitives return accessors fed by untracked selectors, and commands run from handlers with the Beacon accessor taken while the component runs."
  type: framework
  library: "@priemskiyyy/beacon-solid"
  library_version: "0.1.0"
  framework: solid
sources:
  - src/index.ts
  - priemskiyyy/beacon:docs/solid.md
requires:
  - "@priemskiyyy/beacon#declare-beacon"
  - "@priemskiyyy/beacon#beacon-runtime"
  - "@priemskiyyy/beacon#route-commands"
---

# Beacon in Solid

Read declare-beacon, beacon-runtime and route-commands first. The Beacon is created once at module scope; `BeaconProvider` holds its session while mounted and the primitives subscribe to it. Requires `solid-js` 1.9 or later. Every reading primitive returns an accessor (`useDisruption` returns nothing): call it to read, and Solid tracks the read.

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

declare module "@priemskiyyy/beacon-solid" {
  interface Register {
    beacon: ReturnType<typeof createBeacon>;
  }
}
```

```tsx
/** @jsxImportSource solid-js */
// src/main.tsx
import { BeaconProvider } from "@priemskiyyy/beacon-solid";
import { render } from "solid-js/web";
import { beacon } from "src/beacon";

const container = document.getElementById("root");

if (container !== null) {
  render(
    () => (
      <BeaconProvider beacon={beacon}>
        <main />
      </BeaconProvider>
    ),
    container,
  );
}
```

The examples carry `/** @jsxImportSource solid-js */` so they type-check outside a Solid project; a Solid project sets `"jsxImportSource": "solid-js"` in its tsconfig and needs no pragma. The provider's effect calls `beacon.start()` (untracked) and returns its stop as cleanup; it runs before any child's `onMount`, so a check there finds the session running. It never disposes and never checks. `start={false}` leaves the session to you. Without `Register`, route-name primitives fail to compile; `Register` must be an `interface`.

## Core Patterns

### Read through primitives

```tsx
/** @jsxImportSource solid-js */
import {
  useBeaconStatus,
  useRoute,
  useRunning,
  useSupport,
} from "@priemskiyyy/beacon-solid";

export const Status = () => {
  const checking = useRoute("web", ({ check }) => check.state === "checking");
  const running = useRunning(({ web }) => web.state);
  const session = useBeaconStatus(({ state }) => state);
  const unsupported = useSupport(({ status }) => status === "unsupported");
  const summary = useRoute(
    "web",
    ({ observation }) => ({ status: observation.status }),
    { isEqual: (previous, next) => previous.status === next.status },
  );

  return (
    <p>
      {session()} {running()} {summary().status}
      {checking() ? " checking" : ""} {unsupported() ? " unsupported" : ""}
    </p>
  );
};
```

`isEqual` (default `Object.is`) is the `equals` of the signal behind the accessor, so a selector that builds an object needs one. `useObservable(observable, selector?, options?)` reads any other observable, such as `beacon().route("web").native`. Call primitives while a component runs, never in an event handler.

### Know what is read once and what is untracked

The route name and observable are fixed when the primitive is called; pass a plain string, not a signal. The selector runs untracked: a signal it reads neither re-runs it nor becomes a dependency. Combine your own signals in a memo:

```tsx
/** @jsxImportSource solid-js */
import { useRoute } from "@priemskiyyy/beacon-solid";
import { createMemo } from "solid-js";

type LabelProps = { prefix: string };

export const Label = (props: LabelProps) => {
  const status = useRoute("web", ({ observation }) => observation.status);
  const label = createMemo(() => `${props.prefix}: ${status()}`);

  return <span>{label()}</span>;
};
```

While the component body runs, an accessor holds the value from before any session; it reads the live value on mount. The provider's Beacon is followed: `useBeacon()` returns a new one at once, and each primitive's value follows in an effect created when the primitive was called. Create your own effects after calling the primitives, so they see the new Beacon and its selection together.

### Run commands from handlers

```tsx
/** @jsxImportSource solid-js */
import { useBeacon, useRoute } from "@priemskiyyy/beacon-solid";
import { Show } from "solid-js";

export const UpdateBanner = () => {
  const beacon = useBeacon();
  const offer = useRoute("web", ({ observation }) =>
    observation.status === "available" ? observation.offer : undefined,
  );

  return (
    <Show when={offer()}>
      {(current) => (
        <button
          onClick={async () => {
            const outcome = await beacon()
              .route("web")
              .reload({ offer: current() });

            if (outcome.status === "blocked") {
              console.info(outcome.reasons.map(({ code }) => code));
            }
          }}
        >
          Update
        </button>
      )}
    </Show>
  );
};
```

`useBeacon()` is an accessor: call `beacon()`. It and every primitive that reads the provider's Beacon throw `BeaconError` with `INVALID_CONFIGURATION` without a provider, naming the primitive: `useRoute needs a BeaconProvider (from @priemskiyyy/beacon-solid) above it.` `useObservable` needs no provider.

### Guard unsaved input with `useDisruption`

```tsx
/** @jsxImportSource solid-js */
import { useDisruption } from "@priemskiyyy/beacon-solid";
import { createSignal } from "solid-js";

export const Draft = () => {
  const [draft, setDraft] = createSignal("");
  const [saved, setSaved] = createSignal("");

  useDisruption({
    name: "draft",
    reserve: () =>
      draft() === saved()
        ? { status: "reserved" }
        : { status: "blocked", code: "unsaved-draft" },
  });

  return (
    <>
      <textarea
        value={draft()}
        onInput={(event) => setDraft(event.currentTarget.value)}
      />
      <button onClick={() => setSaved(draft())}>Save</button>
    </>
  );
};
```

It registers once when the component mounts and unregisters when the owner is disposed; Beacon calls its closures, which read the signals at that moment. A reservation outlives the owner until the command ends, so work that must survive the view belongs in a service participant.

### Render on the server

Server and hydrating renders read `getInitial()` (`unknown`, `pending`); render nothing until `available`. Create a Beacon per request for `renderToString` and never start it there; hydrate with the module Beacon and let the provider start it.

## Common Mistakes

### HIGH: Destructuring or reading an accessor once

Wrong:

```tsx
/** @jsxImportSource solid-js */
import { useRoute } from "@priemskiyyy/beacon-solid";

export const Banner = () => {
  const { observation } = useRoute("web")();

  return observation.status === "available" ? <button>Update</button> : null;
};
```

Correct:

```tsx
/** @jsxImportSource solid-js */
import { useRoute } from "@priemskiyyy/beacon-solid";
import { Show } from "solid-js";

export const Banner = () => {
  const available = useRoute(
    "web",
    ({ observation }) => observation.status === "available",
  );

  return (
    <Show when={available()}>
      <button>Update</button>
    </Show>
  );
};
```

A component body runs once and, before mount, sees the snapshot from before any session; reading the accessor there freezes it. Read accessors inside JSX, `Show`, memos or effects. Source: docs/solid.md#what-is-read-once.

### HIGH: A signal as the route name or inside the selector

Both are read once or untracked, so the primitive never follows the signal. Pass a literal name and combine signals in `createMemo`. Source: docs/solid.md#what-is-read-once.

### HIGH: Calling a primitive in an event handler

Outside a running component there is no owner or provider context, so it throws `INVALID_CONFIGURATION`. Take `const beacon = useBeacon()` in the component body and call `beacon()` in the handler. Source: docs/solid.md#the-primitives.

### MEDIUM: An effect created before the primitive

When the provider's Beacon changes, an effect created before the primitive runs once with the new Beacon and the old selection. Call primitives first and create effects after them, or read only one of the two. To act on a change, subscribe to the route's state (beacon-runtime) instead of reading an accessor in an effect. Source: docs/solid.md#when-the-provider-s-beacon-changes.

### MEDIUM: An object selector without `isEqual`

Everything reading it re-runs on every snapshot change. Select primitives or pass `{ isEqual }`. Source: docs/solid.md#selectors.

## Completion

- One `BeaconProvider` per Beacon at the root; the Beacon at module scope, registered with `interface Register`.
- Accessors are called inside JSX, `Show`, memos or effects, never destructured in the body.
- Commands run in handlers through the `useBeacon()` accessor taken in the component body.
