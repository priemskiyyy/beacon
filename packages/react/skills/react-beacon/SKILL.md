---
name: react-beacon
description: "Use when showing update state from a Beacon in a React or React Native app with @priemskiyyy/beacon-react: putting the Beacon into the component tree, rendering a banner or status from a route, running an update or a check from a button, keeping unsaved input from being lost to a reload, and rendering on the server. Not for scheduling checks (check-triggers), explaining command outcomes (route-commands) or declaring the Beacon (declare-beacon)."
metadata:
  purpose: "Teach the React binding as a thin layer over one Beacon: the provider owns the session, hooks subscribe through selectors, commands run from handlers, and participants register while a view holds unsaved input."
  type: framework
  library: "@priemskiyyy/beacon-react"
  library_version: "0.1.2"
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

Read declare-beacon, beacon-runtime and route-commands first. This binding works with React 18.3 to 19, on the web and in React Native.

## Rules

- Create the Beacon once at module scope and mount one `BeaconProvider` for it near the root (Setup).
- Schedule checks with one `checkOn` call in the entry module, outside React (Setup).
- Render state through a hook whose selector returns a primitive, or pass `isEqual` (Read state through hooks with selectors).
- Run commands and checks from event handlers, never during render (Run commands from handlers).
- Act on a change by subscribing, never with an effect that watches a selected value (Common Mistakes: Acting on a selected value in an effect).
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

declare module "@priemskiyyy/beacon-react" {
  interface Register {
    beacon: typeof beacon;
  }
}
```

```ts
// src/pulse.ts
import { Pulse } from "@priemskiyyy/pulse";
import { browser } from "@priemskiyyy/pulse/browser";

export const pulse = new Pulse({ adapter: browser() });
```

```tsx
// src/main.tsx
import { checkOn, foreground } from "@priemskiyyy/beacon/triggers";
import { BeaconProvider } from "@priemskiyyy/beacon-react";
import { createRoot } from "react-dom/client";
import { beacon } from "src/beacon";
import { pulse } from "src/pulse";

pulse.start();
checkOn(beacon, { triggers: [foreground({ source: pulse })] });

const container = document.getElementById("root");

if (container !== null) {
  createRoot(container).render(
    <BeaconProvider beacon={beacon}>
      <main />
    </BeaconProvider>,
  );
}
```

The `Register` block types every route name and offer the hooks read.

- `Register` must be an `interface`, so it merges into the package's own.
- Without it, the provider and the hooks that take no route name still work.
- Without it, a hook that takes a route name fails to compile, and its expected type names the fix.

`BeaconProvider` owns the session:

- It calls `beacon.start()` in a layout effect and returns the stop as its cleanup.
- A child's `useEffect` therefore finds the session running. A child's `useLayoutEffect` does not.
- It never disposes the Beacon and never checks.
- `start={false}` publishes the Beacon and leaves the session to you.
- Mount one provider per Beacon.

Reading through the hooks never starts a session, checks or runs a command. Checks belong to the whole app, so `checkOn` (check-triggers) runs once in the entry module, outside React. It installs its triggers whenever a session opens, so it works before or after the provider mounts.

## Core Patterns

### Read state through hooks with selectors

Use a reading hook whenever a component renders something from the Beacon.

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

| Hook                         | Reads                                                                |
| ---------------------------- | -------------------------------------------------------------------- |
| `useRoute(name)`             | a route's state, typed by its offer and its prepared target          |
| `useRunning`                 | the running facts, one per subject                                   |
| `useSupport`                 | the support state                                                    |
| `useTransitions`             | the journal: its latest intent, what was dropped and the checkpoints |
| `useBeaconStatus`            | the session status: idle, running, stopped or disposed               |
| `useObservable(observable)`  | any other observable, such as `route.native`                         |
| `useBeacon()`                | the provider's Beacon, for commands and checks                       |
| `useDisruption(participant)` | nothing: it registers a participant while the component is mounted   |

- Every reading hook takes a selector and options, `(selector, { isEqual })`, and `useRoute` takes the route name first.
- A component renders again only when its selection changes by `isEqual`, which is `Object.is` by default.
- A selector that builds an object needs an `isEqual`.

### Run commands from handlers

Use `useBeacon()` when a button runs a command or a check.

```tsx
import type { CommandOutcome } from "@priemskiyyy/beacon";
import type { BrowserReloadReceipt } from "@priemskiyyy/beacon-browser";
import { useBeacon, useRoute } from "@priemskiyyy/beacon-react";

declare const explain: (
  outcome: CommandOutcome<BrowserReloadReceipt>,
) => string;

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

    console.info(explain(outcome));
  };

  return <button onClick={update}>Update</button>;
};
```

- Commands never reject: a failure is their outcome, so the handler needs no `catch`.
- `explain` is route-commands' exhaustive wording of every outcome, so no `failed` or `indeterminate` goes unreported.
- Every hook that reads the provider's Beacon throws `BeaconError` with `INVALID_CONFIGURATION` outside a provider, and the message names the hook: `useRoute needs a BeaconProvider (from @priemskiyyy/beacon-react) above it.`
- `useObservable` needs no provider.

### Guard unsaved input with `useDisruption`

Use it while a component holds input that a reload would lose.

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

- Beacon always calls the latest participant you passed, so its closure never goes stale and a render never registers it again.
- A reservation outlives an unmount until the command ends. Work that must survive the view belongs in a service that registers with `beacon.disruptions.register`.
- Inside `<Activity mode="hidden">` the participant is cleaned up while hidden, and so is a provider without `start={false}`.

### Render on the server and hydrate

Use a Beacon per request on the server and the module Beacon on the client.

```tsx
import { BeaconProvider } from "@priemskiyyy/beacon-react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { beacon, createBeacon } from "src/beacon";

export const renderOnTheServer = () =>
  renderToString(
    <BeaconProvider beacon={createBeacon()}>
      <main />
    </BeaconProvider>,
  );

export const hydrateOnTheClient = (container: HTMLElement) =>
  hydrateRoot(
    container,
    <BeaconProvider beacon={beacon}>
      <main />
    </BeaconProvider>,
  );
```

- Server and hydrating renders read `getInitial()`. There every route is `unknown` with the reason `not-checked`, and every running fact is `pending`.
- Design the first render for those values, and render nothing until a route is `available`.
- Never start a Beacon on the server. On the client, let the provider start the module Beacon.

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

`subscribe` never replays, so the copy misses an offer that was already there when the effect ran, and it renders once more for every change. The hooks subscribe through `useSyncExternalStore` and read `get()` themselves. Source: docs/react.md#selectors.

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
import { checkOn, foreground } from "@priemskiyyy/beacon/triggers";
import { beacon } from "src/beacon";
import { pulse } from "src/pulse";

checkOn(beacon, {
  triggers: [foreground({ source: pulse })],
  backoff: { first: 10_000, max: 15 * 60_000 },
});
```

The effect acts a render after the failure and retries at once after every failure, so a server that is down gets a check as fast as it answers. It retries once per mounted copy, and never after the component unmounts. Source: docs/triggers.md#backoff.

- A reaction of the whole app subscribes once at its entry, outside React. Here the entry's one `checkOn` call takes a `backoff`, which retries through the gate with a growing wait.
- A reaction of one component subscribes in one effect: `useEffect(() => beacon.route("web").state.subscribe(onChange), [beacon, onChange])`. The listener reads `get()` itself.
- On React 19.2, wrap `onChange` in `useEffectEvent` and leave it out of the dependencies.
- Reading a value to render it stays a hook.

### HIGH: An object selector without `isEqual`

Wrong:

```tsx
import { useRoute } from "@priemskiyyy/beacon-react";

export const RouteStatus = () => {
  const summary = useRoute("web", ({ observation }) => ({
    status: observation.status,
  }));

  return <p>{summary.status}</p>;
};
```

Correct:

```tsx
import { useRoute } from "@priemskiyyy/beacon-react";

export const RouteStatus = () => {
  const status = useRoute("web", ({ observation }) => observation.status);

  return <p>{status}</p>;
};
```

The selector builds a new object on every snapshot change, so the component renders again each time. Select a primitive, or pass `{ isEqual }`. Source: docs/react.md#selectors.

### HIGH: Creating or disposing the Beacon in a component

Wrong:

```tsx
import { BeaconProvider } from "@priemskiyyy/beacon-react";
import { useEffect, useMemo } from "react";
import type { PropsWithChildren } from "react";
import { createBeacon } from "src/beacon";

type RootProps = PropsWithChildren;

export const Root = ({ children }: RootProps) => {
  const beacon = useMemo(() => createBeacon(), []);

  useEffect(() => () => beacon.dispose(), [beacon]);

  return <BeaconProvider beacon={beacon}>{children}</BeaconProvider>;
};
```

Correct:

```tsx
import { BeaconProvider } from "@priemskiyyy/beacon-react";
import type { PropsWithChildren } from "react";
import { beacon } from "src/beacon";

type RootProps = PropsWithChildren;

export const Root = ({ children }: RootProps) => (
  <BeaconProvider beacon={beacon}>{children}</BeaconProvider>
);
```

`useMemo` makes a Beacon per mount, and the dispose cleanup kills it on the first Strict Mode cleanup, after which `start()` throws `DISPOSED`. Create it at module scope and let the provider start and stop the session. Source: docs/react.md#beaconprovider.

### HIGH: Starting a check or command during render

Wrong:

```tsx
import { useBeacon } from "@priemskiyyy/beacon-react";

export const CheckingNotice = () => {
  const beacon = useBeacon();

  beacon.check({ reason: "manual" });

  return <p>Checking for updates</p>;
};
```

Correct:

```tsx
import { useBeacon } from "@priemskiyyy/beacon-react";

export const CheckButton = () => {
  const beacon = useBeacon();

  return (
    <button onClick={() => beacon.check({ reason: "manual" })}>
      Check for updates
    </button>
  );
};
```

A command in render dispatches on every render. A check in render runs before the provider's layout effect starts the session, so it fails with `NOT_STARTED`; leave scheduled checks to `checkOn`. Source: docs/react.md#commands-and-checks.

### MEDIUM: Calling `beacon.start()` beside the provider

The provider already starts the session, and the first of two owners to stop it ends it for both. Pass `start={false}` when something else owns the session. Source: docs/react.md#beaconprovider.

### MEDIUM: A `type` alias for `Register`

`type Register = { beacon: typeof beacon }` cannot merge into the package's interface and fails with `Duplicate identifier 'Register'`. The Beacon then stays unregistered. `useRoute("web")` expects a type that starts with `Register your Beacon:`. `useBeacon().route` does not exist on `UnregisteredBeacon`. Write `interface Register` inside `declare module "@priemskiyyy/beacon-react"`. Source: docs/troubleshooting.md#types.

## Completion

- `tsc` passes and `useRoute("` autocompletes the route names. If a route-name hook expects a type that starts with `Register your Beacon:`, add the `interface Register` block.
- A search for `new Beacon(` finds one call, in `src/beacon.ts`, and a search for `<BeaconProvider` finds one per Beacon near the root. Move any Beacon a component creates to module scope.
- A search for `checkOn(` finds one call, in the entry module. Move a call inside a component to the entry.
- No `useState` holds Beacon state, and no `useEffect` acts on a selected value. Replace a copy with a hook selector, and a reaction with a subscription.
- Clicking the update button runs the command from its handler, and the handler handles every outcome (route-commands). If a reload can lose input, register it with `useDisruption` or a service participant.
