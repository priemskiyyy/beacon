---
name: beacon-devtools
description: "Use when inspecting a Beacon during web development with @priemskiyyy/beacon-devtools: the BeaconDevtools React wrapper from @priemskiyyy/beacon-devtools/react under a BeaconProvider (React 19.2+), the framework-free BeaconDevtools class (mount, unmount, setBeacon, setMaxEvents), BeaconDevtoolsPanel for a page of your own, and beaconDevtoolsPlugin for TanStack Devtools (id beacon). Covers shipping it to production, mounting it in React Native, passing a beacon prop to the React wrapper, mounting twice, and expecting it to start sessions or run commands."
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

Read beacon-runtime first. `@priemskiyyy/beacon-devtools` shows one Beacon's session, routes (observation, evidence, offer, prepared target, operation, commands), running facts, support, journal and a timeline of diagnostic events. It renders in a shadow root with its own Solid runtime, about 19 KB gzipped. It runs in a browser only: it needs a DOM, and keeps its open state, dock and size in `localStorage` where storage allows. Install it as a dev dependency.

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

The React wrapper needs React 19.2 or later. It takes no `beacon` prop: it reads the registered Beacon from the nearest `BeaconProvider`, follows a new one, renders an empty host on the server and removes the inspector on unmount.

| Option          | Default | Meaning                                                       |
| --------------- | ------- | ------------------------------------------------------------- |
| `initialIsOpen` | `false` | opens on the first visit; later visits restore the last state |
| `maxEvents`     | `200`   | events kept in memory, clamped to 1 to 1000                   |

## Core Patterns

### Mount without React

```ts
/// <reference types="vite/client" />
import { BeaconDevtools } from "@priemskiyyy/beacon-devtools";
import { beacon } from "src/beacon";

if (import.meta.env.DEV) {
  const devtools = new BeaconDevtools({ beacon });

  devtools.mount(document.body.appendChild(document.createElement("div")));
}
```

The class works with Vue, Solid, Svelte or no framework. It has `mount(element)`, `unmount()`, `setBeacon(beacon)` and `setMaxEvents(count)`. Mounting twice throws a `BeaconError`; unmounting twice does nothing; recorded events survive an unmount.

### Add it to TanStack Devtools

```tsx
import { beaconDevtoolsPlugin } from "@priemskiyyy/beacon-devtools/react";
import { TanStackDevtools } from "@tanstack/react-devtools";
import { beacon } from "src/beacon";

const plugins = [{ ...beaconDevtoolsPlugin({ beacon }), defaultOpen: true }];

export const Devtools = () => <TanStackDevtools plugins={plugins} />;
```

The plugin takes the Beacon itself, since the shell often renders outside the provider, and its id is `beacon`. Without React, pass `beaconDevtoolsPlugin` from the package root to `TanStackDevtoolsCore`. A plugin created again for the same Beacon keeps its inspector and events. `BeaconDevtoolsPanel` (class at the root, component in `/react`) fills an element of your own page, with an optional `theme` of `light` or `dark`.

### Know what it does and never does

Its only action is the header's Check now, `beacon.check({ reason: "manual" })`, while a session runs. It never starts a session or calls a command, and its Beacon type exposes no `start`, `stop`, `dispose`, `replaceScope` or commands. Raw running values and `native` handles stay hidden until "Show raw values" is ticked, and property names such as `token`, `authorization`, `password`, `secret`, `cookie` or `jwt` are replaced at any depth. The launcher turns red on failure events (`route-failed`, `read-failed`, `listener-error`, ...) while the panel is closed.

## Common Mistakes

### HIGH: Shipping it to production

The inspector is about 19 KB gzipped and is not part of what users rely on. Render or mount it behind a development check (`import.meta.env.DEV`, `process.env.NODE_ENV !== "production"`) and keep the package in `devDependencies`. Source: docs/devtools.md#with-react.

### HIGH: Mounting it in React Native

There is no DOM to mount into. In React Native, log `beacon.diagnostics.events` in development instead (beacon-runtime). Source: docs/devtools.md.

### MEDIUM: Rendering the React wrapper outside `BeaconProvider`

`<BeaconDevtools />` reads the Beacon from the provider and has no `beacon` prop. Render it inside the provider, or use `beaconDevtoolsPlugin({ beacon })` when the devtools shell lives outside it. Source: docs/devtools.md#with-react.

### MEDIUM: Calling `mount` again on a mounted inspector

`BeaconDevtools.mount` throws a `BeaconError` the second time. Keep one instance, `unmount()` before mounting elsewhere, and use `setBeacon` when the Beacon is replaced. Source: docs/devtools.md#without-a-framework.

### MEDIUM: Expecting it to start the session

Mounting it changes nothing about the Beacon: a Beacon that nobody started stays idle and Check now is unavailable. Start it through the binding's provider or `beacon.start()`. Source: docs/devtools.md#what-it-never-does.

## Completion

- The inspector renders only in development builds of the web app, from `devDependencies`.
- React apps render `<BeaconDevtools />` inside `BeaconProvider`, or add `beaconDevtoolsPlugin({ beacon })` to TanStack Devtools.
- React Native apps log diagnostic events instead.
