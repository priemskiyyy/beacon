---
name: react-beacon
description: "Use when reading a Beacon in React or React Native with @priemskiyyy/beacon-react: BeaconProvider (start in a layout effect, start={false}, never disposes), the Register augmentation, useRoute, useRunning, useSupport, useTransitions, useBeaconStatus, useObservable with selectors and { isEqual }, useBeacon for commands and checks in event handlers, useDisruption to guard unsaved input, Strict Mode, server rendering and hydration through getInitial. Covers useState copies of route state, useEffect subscriptions, object selectors without isEqual, commands in render, and a Beacon created per component or per request on the client."
metadata:
  purpose: "Teach the React binding as a thin layer over one Beacon: the provider owns the session, hooks subscribe through selectors, commands run from handlers, and participants register while a view holds unsaved input."
  type: framework
  library: "@priemskiyyy/beacon-react"
  library_version: "0.1.0"
  framework: react
sources:
  - src/index.ts
  - src/context/BeaconProvider.tsx
  - src/hooks/useRoute.ts
  - priemskiyyy/beacon:docs/react.md
requires:
  - "@priemskiyyy/beacon#declare-beacon"
  - "@priemskiyyy/beacon#beacon-runtime"
  - "@priemskiyyy/beacon#route-commands"
---

# Beacon in React

Read declare-beacon, beacon-runtime and route-commands first. The Beacon is created once at module scope; `BeaconProvider` holds its session while mounted and the hooks subscribe to it. Reading never starts a session, checks or runs a command. Works with React 18.3 to 19, on the web and in React Native.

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

```tsx
// src/main.tsx
import { checkOn } from "@priemskiyyy/beacon/triggers";
import { foreground } from "@priemskiyyy/beacon/triggers/browser";
import { BeaconProvider } from "@priemskiyyy/beacon-react";
import { createRoot } from "react-dom/client";
import { beacon } from "src/beacon";

checkOn(beacon, { triggers: [foreground()] });

const container = document.getElementById("root");

if (container !== null) {
  createRoot(container).render(
    <BeaconProvider beacon={beacon}>
      <main />
    </BeaconProvider>,
  );
}
```

The `Register` block types every route name and offer the hooks read. Without it the provider and the hooks that take no route name still work, and a route-name hook fails to compile with the fix as its expected type. `Register` must be an `interface`.

`BeaconProvider` calls `beacon.start()` in a layout effect and returns its stop as cleanup, so a child's `useEffect` finds the session running (a child's `useLayoutEffect` does not). It never disposes and never checks. `start={false}` publishes the Beacon and leaves the session to you. Mount one provider per Beacon. Checks belong to the whole app, so `checkOn` (check-triggers) runs once at the entry, outside React: it installs its triggers whenever a session opens, before or after the provider mounts.

## Core Patterns

### Read through hooks with selectors

```tsx
import {
  useBeaconStatus,
  useRoute,
  useRunning,
  useSupport,
  useTransitions,
} from "@priemskiyyy/beacon-react";

export const Status = () => {
  const checking = useRoute("web", ({ check }) => check.state === "checking");
  const running = useRunning(({ web }) => web.state);
  const unsupported = useSupport(({ status }) => status === "unsupported");
  const updated = useTransitions(
    ({ latest }) =>
      latest?.judgedHere === true && latest.outcome === "target-running",
  );
  const session = useBeaconStatus(({ state }) => state);
  const summary = useRoute(
    "web",
    ({ observation }) => ({ status: observation.status }),
    { isEqual: (previous, next) => previous.status === next.status },
  );

  return (
    <p>
      {session} {running} {summary.status} {checking ? "checking" : ""}
      {unsupported ? " unsupported" : ""} {updated ? " updated" : ""}
    </p>
  );
};
```

| Hook                         | Reads                                                      |
| ---------------------------- | ---------------------------------------------------------- |
| `useRoute(name)`             | a route's snapshot, typed by its offer and prepared target |
| `useRunning`                 | running facts per subject                                  |
| `useSupport`                 | the support state                                          |
| `useTransitions`             | the journal's `latest`, `dropped`, `checkpoints`           |
| `useBeaconStatus`            | `idle`, `running`, `stopped`, `disposed`                   |
| `useObservable(observable)`  | any other observable, such as `route.native`               |
| `useBeacon()`                | the provider's Beacon, for commands and `check`            |
| `useDisruption(participant)` | registers a participant while mounted                      |

Every reading hook takes `(selector, { isEqual })` (or `(name, selector, options)`). A component re-renders only when the selection changes by `isEqual` (`Object.is` by default), so a selector that builds an object needs an `isEqual`.

### Run commands from handlers

```tsx
import { useBeacon, useRoute } from "@priemskiyyy/beacon-react";

export const UpdateBanner = () => {
  const beacon = useBeacon();
  const observation = useRoute("web", (snapshot) => snapshot.observation);

  if (observation.status !== "available") {
    return null;
  }

  const update = async () => {
    const outcome = await beacon
      .route("web")
      .reload({ offer: observation.offer });

    if (outcome.status === "blocked") {
      console.info(outcome.reasons.map(({ code }) => code));
    }
  };

  return <button onClick={update}>Update</button>;
};
```

Commands never reject (a failure is their outcome), so the handler needs no `catch`. Every hook that reads the provider's Beacon throws `BeaconError` with `INVALID_CONFIGURATION` outside a provider, naming the hook (`useObservable` needs no provider): `useRoute needs a BeaconProvider (from @priemskiyyy/beacon-react) above it.`

### Guard unsaved input with `useDisruption`

```tsx
import { useDisruption } from "@priemskiyyy/beacon-react";
import { useState } from "react";

export const Draft = () => {
  const [draft, setDraft] = useState("");
  const [saved, setSaved] = useState("");

  useDisruption({
    name: "draft",
    reserve: () =>
      draft === saved
        ? { status: "reserved" }
        : { status: "blocked", code: "unsaved-draft" },
  });

  return (
    <>
      <textarea
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
      />
      <button onClick={() => setSaved(draft)}>Save</button>
    </>
  );
};
```

Beacon always calls the latest participant passed, so the closure never goes stale and a render never registers again. The reservation outlives an unmount until the command ends, so work that must survive a view belongs in a service that registers with `beacon.disruptions.register`. Inside `<Activity mode="hidden">` the participant (and a provider without `start={false}`) is cleaned up while hidden.

### Render on the server and hydrate

Server and hydrating renders read `getInitial()`: routes `unknown` with `not-checked`, running facts `pending`. Design the first render for those, render nothing until `available`, create a Beacon per request on the server and never start it there; on the client, use the module Beacon and let the provider start it.

## Common Mistakes

### HIGH: Copying route state into `useState` with a `useEffect` subscription

Wrong:

```tsx
import { useBeacon } from "@priemskiyyy/beacon-react";
import { useEffect, useState } from "react";

export const Banner = () => {
  const beacon = useBeacon();
  const [available, setAvailable] = useState(false);

  useEffect(
    () =>
      beacon.route("web").state.subscribe(() => {
        setAvailable(
          beacon.route("web").state.get().observation.status === "available",
        );
      }),
    [beacon],
  );

  return available ? <button>Update</button> : null;
};
```

Correct:

```tsx
import { useRoute } from "@priemskiyyy/beacon-react";

export const Banner = () => {
  const available = useRoute(
    "web",
    ({ observation }) => observation.status === "available",
  );

  return available ? <button>Update</button> : null;
};
```

The copy misses an offer that was already there when the effect ran, because `subscribe` never replays, and renders once more for every change. The hooks subscribe through `useSyncExternalStore` and read `get()` themselves. Source: docs/react.md#selectors.

### HIGH: Acting on a selected value in an effect

Wrong:

```tsx
import { useBeacon, useRoute } from "@priemskiyyy/beacon-react";
import { useEffect } from "react";

export const RetryFailedCheck = () => {
  const beacon = useBeacon();
  const failed = useRoute("web", ({ check }) => check.state === "failed");

  useEffect(() => {
    if (failed) {
      beacon.check({ reason: "retry" });
    }
  }, [beacon, failed]);

  return null;
};
```

Correct:

```ts
import { checkOn } from "@priemskiyyy/beacon/triggers";
import { foreground } from "@priemskiyyy/beacon/triggers/browser";
import { beacon } from "src/beacon";

checkOn(beacon, {
  triggers: [foreground()],
  backoff: { first: 10_000, max: 15 * 60_000 },
});
```

The effect acts a render after the failure, retries at once and again after every failure (a server that is down gets a check as fast as it answers), retries once per mounted copy and never after the component unmounts. A reaction of the whole app subscribes once at its entry, outside React: here the entry's one `checkOn` call takes a `backoff`, which retries through the gate with a growing wait. A reaction of one component subscribes in one effect, `useEffect(() => beacon.route("web").state.subscribe(onChange), [beacon, onChange])`, and reads `get()` in the listener; on React 19.2, wrap `onChange` in `useEffectEvent` and leave it out of the dependencies. Reading a value to render it stays a hook. Source: docs/triggers.md#backoff.

### HIGH: An object selector without `isEqual`

`useRoute("web", ({ observation }) => ({ status: observation.status }))` builds a new object on every snapshot change and re-renders each time. Select a primitive, or pass `{ isEqual }`. Source: docs/react.md#selectors.

### HIGH: Creating or disposing the Beacon in a component

`useMemo(() => new Beacon(...))` makes a Beacon per mount, and `useEffect(() => () => beacon.dispose())` kills it on the first Strict Mode cleanup; a later `start()` throws `DISPOSED`. Create it at module scope and let the provider start and stop the session. Source: docs/react.md#beaconprovider.

### HIGH: Starting a check or command during render

Commands and checks are actions: call them from handlers, and leave scheduled checks to `checkOn`. A command in render dispatches on every render; a check in render runs before the provider's layout effect starts the session and fails with `NOT_STARTED`. Source: docs/react.md#commands-and-checks.

### MEDIUM: Calling `beacon.start()` beside the provider

The provider already starts it, and the first of two owners to stop ends the session for both. Use `start={false}` if something else owns the session. Source: docs/react.md#beaconprovider.

### MEDIUM: A `type` alias for `Register`

`type Register = { beacon: typeof beacon }` cannot merge into the package's interface (`Duplicate identifier 'Register'`), so the Beacon stays unregistered: `useRoute("web")` expects the type `"Register your Beacon: ..."` and `useBeacon().route` does not exist on `UnregisteredBeacon`. Use `interface Register` inside `declare module "@priemskiyyy/beacon-react"`. Source: docs/troubleshooting.md#types.

## Completion

- One `BeaconProvider` per Beacon near the root; the Beacon lives at module scope and is registered.
- Components read through hooks with primitive selectors or an `isEqual`; no `useState` mirrors Beacon state.
- Commands run from handlers and handle their outcomes (route-commands); unsaved input is guarded by `useDisruption` or a service participant.
- No effect watches a selected value to act on it; `checkOn` and other app-wide reactions run once at the entry, outside React.
