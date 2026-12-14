---
name: solid-beacon
description: "Use when showing update state from a Beacon in a Solid 1.9 or later app with @priemskiyyy/beacon-solid: putting the Beacon into the component tree, rendering a banner or status from a route, running an update from a button, keeping unsaved input from being lost to a reload, and rendering on the server. Not for scheduling checks (check-triggers), explaining command outcomes (route-commands) or declaring the Beacon (declare-beacon)."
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

Read declare-beacon, beacon-runtime and route-commands first. This binding requires `solid-js` 1.9 or later.

## Rules

- Create the Beacon once at module scope, register it, and mount one `BeaconProvider` for it at the root (Setup).
- Call primitives while the component body runs, with a literal route name (Read state through primitives).
- Read an accessor inside JSX, `Show`, a memo or an effect, never once in the body (Common Mistakes: Destructuring or reading an accessor once).
- Combine a selection with your own signals in `createMemo` (Combine a selection with your own signals).
- Run commands from handlers through the `useBeacon()` accessor you took in the body (Run commands from handlers).
- Act on a change by subscribing to the route's state, never by reading an accessor in an effect (Common Mistakes: An effect created before the primitive).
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

The examples carry `/** @jsxImportSource solid-js */` so they type-check outside a Solid project. A Solid project sets `"jsxImportSource": "solid-js"` in its tsconfig and needs no pragma.

- The provider's effect calls `beacon.start()` untracked and returns the stop as its cleanup.
- That effect runs before any child's `onMount`, so a check there finds the session running.
- The provider never disposes the Beacon and never checks.
- `start={false}` leaves the session to you.
- Without `Register`, primitives that take a route name fail to compile. `Register` must be an `interface`.

## Core Patterns

### Read state through primitives

Use a reading primitive whenever a component renders something from the Beacon.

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

- Every reading primitive returns an accessor. Call it to read, and Solid tracks the read. `useDisruption` returns nothing.
- `isEqual` is the `equals` of the signal behind the accessor, and it defaults to `Object.is`. A selector that builds an object needs one.
- `useObservable(observable, selector?, options?)` reads any other observable, such as `beacon().route("web").native`.
- Call primitives while a component runs, never in an event handler.

### Combine a selection with your own signals

Use `createMemo` when a value depends on Beacon and on your own state.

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

- The route name and the observable are fixed when the primitive is called. Pass a plain string, not a signal.
- The selector runs untracked, so a signal it reads neither runs it again nor becomes a dependency.
- While the component body runs, an accessor holds the value from before any session. It reads the live value on mount.
- The provider's Beacon is followed. `useBeacon()` returns a new one at once, and each primitive's value follows in an effect created when the primitive was called. Create your own effects after calling the primitives, so they see the new Beacon and its selection together.

### Run commands from handlers

Use the `useBeacon()` accessor when a button runs a command or a check.

```tsx
/** @jsxImportSource solid-js */
import type { CommandOutcome } from "@priemskiyyy/beacon";
import type { BrowserReloadReceipt } from "@priemskiyyy/beacon-browser";
import { useBeacon, useRoute } from "@priemskiyyy/beacon-solid";
import { Show } from "solid-js";

declare const explain: (
  outcome: CommandOutcome<BrowserReloadReceipt>,
) => string;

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

            console.info(explain(outcome));
          }}
        >
          Update
        </button>
      )}
    </Show>
  );
};
```

- `useBeacon()` is an accessor, so call `beacon()`.
- `explain` is route-commands' exhaustive wording of every outcome, so no `failed` or `indeterminate` goes unreported.
- `useBeacon` and every primitive that reads the provider's Beacon throw `BeaconError` with `INVALID_CONFIGURATION` without a provider. The message names the primitive: `useRoute needs a BeaconProvider (from @priemskiyyy/beacon-solid) above it.`
- `useObservable` needs no provider.

### Guard unsaved input with `useDisruption`

Use it while a component holds input that a reload would lose.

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

- It registers once when the component mounts and unregisters when the owner is disposed.
- Beacon calls its closures, which read the signals at that moment.
- A reservation outlives the owner until the command ends. Work that must survive the view belongs in a service participant.

### Render on the server and hydrate

Use a Beacon per request for `renderToString` and the module Beacon to hydrate.

```tsx
/** @jsxImportSource solid-js */
import { BeaconProvider } from "@priemskiyyy/beacon-solid";
import { hydrate, renderToString } from "solid-js/web";
import { beacon, createBeacon } from "src/beacon";

export const renderOnTheServer = () =>
  renderToString(() => (
    <BeaconProvider beacon={createBeacon()}>
      <main />
    </BeaconProvider>
  ));

export const hydrateOnTheClient = (container: HTMLElement) =>
  hydrate(
    () => (
      <BeaconProvider beacon={beacon}>
        <main />
      </BeaconProvider>
    ),
    container,
  );
```

- Server and hydrating renders read `getInitial()`, where routes are `unknown` and running facts are `pending`. Render nothing until a route is `available`.
- Never start the Beacon on the server. In the browser, let the provider start the module Beacon.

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

A component body runs once, and before mount it sees the snapshot from before any session, so reading the accessor there freezes it. Read accessors inside JSX, `Show`, memos or effects. Source: docs/solid.md#what-is-read-once.

### HIGH: A signal as the route name or inside the selector

Wrong:

```tsx
/** @jsxImportSource solid-js */
import { useRoute } from "@priemskiyyy/beacon-solid";
import { createSignal } from "solid-js";

export const RouteLabel = () => {
  const [prefix] = createSignal("Update");
  const label = useRoute(
    "web",
    ({ observation }) => `${prefix()}: ${observation.status}`,
  );

  return <span>{label()}</span>;
};
```

Correct:

```tsx
/** @jsxImportSource solid-js */
import { useRoute } from "@priemskiyyy/beacon-solid";
import { createMemo, createSignal } from "solid-js";

export const RouteLabel = () => {
  const [prefix] = createSignal("Update");
  const status = useRoute("web", ({ observation }) => observation.status);
  const label = createMemo(() => `${prefix()}: ${status()}`);

  return <span>{label()}</span>;
};
```

The route name is read once and the selector runs untracked, so the primitive never follows the signal. Pass a literal name and combine signals in `createMemo`. Source: docs/solid.md#what-is-read-once.

### HIGH: Calling a primitive in an event handler

Wrong:

```tsx
/** @jsxImportSource solid-js */
import { useBeacon } from "@priemskiyyy/beacon-solid";

export const CheckButton = () => (
  <button onClick={() => useBeacon()().check({ reason: "manual" })}>
    Check for updates
  </button>
);
```

Correct:

```tsx
/** @jsxImportSource solid-js */
import { useBeacon } from "@priemskiyyy/beacon-solid";

export const CheckButton = () => {
  const beacon = useBeacon();

  return (
    <button onClick={() => beacon().check({ reason: "manual" })}>
      Check for updates
    </button>
  );
};
```

Outside a running component there is no owner and no provider context, so the primitive throws `INVALID_CONFIGURATION`. Take the accessor in the component body and call `beacon()` in the handler. Source: docs/solid.md#the-primitives.

### MEDIUM: An effect created before the primitive

When the provider's Beacon changes, an effect created before the primitive runs once with the new Beacon and the old selection. Call primitives first and create effects after them, or read only one of the two. To act on a change, subscribe to the route's state (beacon-runtime) instead of reading an accessor in an effect. Source: docs/solid.md#when-the-provider-s-beacon-changes.

### MEDIUM: An object selector without `isEqual`

Everything that reads it runs again on every snapshot change. Select a primitive, or pass `{ isEqual }`. Source: docs/solid.md#selectors.

## Completion

- `tsc` passes and `useRoute("` autocompletes the route names. If it does not, add `interface Register` inside `declare module "@priemskiyyy/beacon-solid"`.
- A search for `new Beacon(` finds one call, in `src/beacon.ts`. One `BeaconProvider` wraps the app at the root. Move any other Beacon to module scope.
- No component body destructures an accessor or reads it outside JSX, `Show`, a memo or an effect. Replace such a read with a selector read in JSX.
- A search for `useBeacon(` and `useRoute(` finds calls only in component bodies, each with a literal route name. Move a call out of a handler into the body.
- No `createEffect` reads an accessor to act on it. Replace it with a subscription to the route's state.
- Clicking the update button runs the command through `beacon()` in its handler. If it throws `INVALID_CONFIGURATION`, mount the component under `BeaconProvider`.
