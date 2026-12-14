---
name: beacon-devtools
description: "Use when inspecting a Beacon while developing a web app with @priemskiyyy/beacon-devtools: seeing its routes, checks, running build, support and events in a panel, rendering that panel in React, mounting it without a framework, or adding it to TanStack Devtools. Not for React Native, which logs diagnostic events instead (beacon-runtime)."
metadata:
  purpose: "Teach the Beacon inspector as a development-only, web-only view of one Beacon that reads snapshots and diagnostics, so applications mount it next to the provider or in TanStack Devtools instead of logging state by hand."
  type: core
  library: "@priemskiyyy/beacon-devtools"
  library_version: "0.1.0"
sources:
  - src/index.ts
  - src/react.ts
  - priemskiyyy/beacon:docs/devtools.md
requires:
  - "@priemskiyyy/beacon#beacon-runtime"
---

# Inspect a Beacon in development

Read beacon-runtime first. `@priemskiyyy/beacon-devtools` is an inspector for one Beacon. It runs in a browser only, because it needs a DOM. Install it as a dev dependency.

## Rules

- Render or mount the inspector only in development builds (Setup).
- In React, render `<BeaconDevtools />` inside `BeaconProvider` and give it no `beacon` prop (Setup).
- Without React, create one `BeaconDevtools` instance and mount it once (Mount the inspector without React).
- When the devtools shell renders outside the provider, hand the Beacon to `beaconDevtoolsPlugin` (Add the inspector to TanStack Devtools).
- Start the session through the provider or `beacon.start()`: the inspector never starts one (Setup).
- In React Native, log diagnostic events instead of mounting it (Common Mistakes).

## Setup

```tsx
/// <reference types="vite/client" />
import { BeaconDevtools } from "@priemskiyyy/beacon-devtools/react";
import { BeaconProvider } from "@priemskiyyy/beacon-react";
import type { PropsWithChildren } from "react";
import { beacon } from "src/beacon";

type RootProps = PropsWithChildren;

export const Root = ({ children }: RootProps) => (
  <BeaconProvider beacon={beacon}>
    {children}
    {import.meta.env.DEV ? <BeaconDevtools initialIsOpen /> : null}
  </BeaconProvider>
);
```

The React wrapper needs React 19.2 or later.

- It takes no `beacon` prop. It reads the registered Beacon from the nearest `BeaconProvider` and follows a new one.
- It renders an empty host element on the server.
- It removes the inspector when it unmounts.

| Option          | Default | What it does                                                             |
| --------------- | ------- | ------------------------------------------------------------------------ |
| `initialIsOpen` | `false` | Opens the panel on the first visit. Later visits restore the last state. |
| `maxEvents`     | `200`   | The number of events kept in memory, clamped to between 1 and 1000.      |

### What the inspector shows and does

It shows one Beacon:

- the session;
- each route: its observation, evidence, offer, prepared target, operation and commands;
- the running facts;
- support;
- the journal;
- a timeline of diagnostic events.

How it behaves:

- It renders in a shadow root with its own Solid runtime, about 19 KB gzipped.
- It keeps its open state, dock and size in `localStorage` where storage allows.
- Its only action is Check now in the header, which calls `beacon.check({ reason: "manual" })` while a session runs.
- It never starts a session and never calls a command. Its Beacon type has no commands and no lifecycle methods such as `start`, `stop` or `dispose`. It has no `replaceScope` either.
- Raw running values and `native` handles stay hidden until "Show raw values" is ticked.
- Property names that look secret are replaced at any depth: token, authorization, password, secret, cookie and jwt.
- While the panel is closed, the launcher turns red on failure events, such as `route-failed`, `read-failed` and `listener-error`.

## Core Patterns

### Mount the inspector without React

Use the class in a Vue, Solid or Svelte app, or in an app with no framework.

```ts
/// <reference types="vite/client" />
import { BeaconDevtools } from "@priemskiyyy/beacon-devtools";
import { beacon } from "src/beacon";

if (import.meta.env.DEV) {
  const devtools = new BeaconDevtools({ beacon });

  devtools.mount(document.body.appendChild(document.createElement("div")));
}
```

- The instance mounts with `mount(element)` and removes itself with `unmount()`.
- `setBeacon(beacon)` follows a new Beacon, and `setMaxEvents(count)` changes how many events it keeps.
- Mounting a mounted inspector again throws a `BeaconError`. Unmounting twice does nothing.
- Recorded events survive an unmount.

### Add the inspector to TanStack Devtools

Use the plugin when the app already shows TanStack Devtools.

```tsx
import { beaconDevtoolsPlugin } from "@priemskiyyy/beacon-devtools/react";
import { TanStackDevtools } from "@tanstack/react-devtools";
import { beacon } from "src/beacon";

const plugins = [{ ...beaconDevtoolsPlugin({ beacon }), defaultOpen: true }];

export const Devtools = () => <TanStackDevtools plugins={plugins} />;
```

- The plugin takes the Beacon itself, because the devtools shell often renders outside the provider. Its id is `beacon`.
- Without React, pass `beaconDevtoolsPlugin` from the package root to `TanStackDevtoolsCore`.
- A plugin created again for the same Beacon keeps its inspector and events.
- `BeaconDevtoolsPanel` fills an element of your own page. It takes an optional `theme` of `light` or `dark`. It is a class at the package root and a component in `/react`.

## Common Mistakes

### HIGH: Shipping it to production

Wrong:

```tsx
import { BeaconDevtools } from "@priemskiyyy/beacon-devtools/react";
import { BeaconProvider } from "@priemskiyyy/beacon-react";
import { beacon } from "src/beacon";

export const Root = () => (
  <BeaconProvider beacon={beacon}>
    <BeaconDevtools />
  </BeaconProvider>
);
```

Correct:

```tsx
/// <reference types="vite/client" />
import { BeaconDevtools } from "@priemskiyyy/beacon-devtools/react";
import { BeaconProvider } from "@priemskiyyy/beacon-react";
import { beacon } from "src/beacon";

export const Root = () => (
  <BeaconProvider beacon={beacon}>
    {import.meta.env.DEV ? <BeaconDevtools /> : null}
  </BeaconProvider>
);
```

The inspector is about 19 KB gzipped and is not part of what users rely on. Gate it with `import.meta.env.DEV` or `process.env.NODE_ENV !== "production"`, and keep the package in `devDependencies`. Source: docs/devtools.md#with-react.

### HIGH: Mounting it in React Native

Wrong:

```tsx
import { BeaconDevtools } from "@priemskiyyy/beacon-devtools/react";
import { BeaconProvider } from "@priemskiyyy/beacon-react";
import { View } from "react-native";
import { beacon } from "src/beacon";

export const Root = () => (
  <BeaconProvider beacon={beacon}>
    <View />
    <BeaconDevtools />
  </BeaconProvider>
);
```

Correct:

```ts
import { beacon } from "src/beacon";

declare const __DEV__: boolean;

if (__DEV__) {
  beacon.diagnostics.events.subscribe(({ type, route, reason }) => {
    console.debug(`beacon.${type}`, route, reason);
  });
}
```

React Native has no DOM to mount into. Log `beacon.diagnostics.events` in development instead (beacon-runtime). Source: docs/devtools.md.

### MEDIUM: Rendering the React wrapper outside `BeaconProvider`

`<BeaconDevtools />` reads the Beacon from the provider and has no `beacon` prop. Render it inside the provider. When the devtools shell lives outside it, use `beaconDevtoolsPlugin({ beacon })`. Source: docs/devtools.md#with-react.

### MEDIUM: Calling `mount` again on a mounted inspector

`BeaconDevtools.mount` throws a `BeaconError` the second time. Keep one instance and call `unmount()` before mounting it elsewhere. When the Beacon is replaced, call `setBeacon`. Source: docs/devtools.md#without-a-framework.

### MEDIUM: Expecting it to start the session

Mounting it changes nothing about the Beacon. A Beacon that nobody started stays idle, and Check now is unavailable. Start it through the binding's provider or `beacon.start()`. Source: docs/devtools.md#what-it-never-does.

## Completion

- Open a production build: no inspector launcher appears. If it does, gate the render or mount with `import.meta.env.DEV`.
- `package.json` lists `@priemskiyyy/beacon-devtools` under `devDependencies`. If it is under `dependencies`, move it.
- In development, the panel shows a running session and Check now is available. If the session is idle, start it through the provider or `beacon.start()`.
- In React, `<BeaconDevtools />` sits inside `BeaconProvider`. If the devtools shell is outside the provider, use `beaconDevtoolsPlugin({ beacon })` in TanStack Devtools instead.
- A React Native app imports nothing from `@priemskiyyy/beacon-devtools`. If it does, remove it and log diagnostic events in development instead.
