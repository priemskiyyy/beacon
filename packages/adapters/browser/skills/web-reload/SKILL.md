---
name: web-reload
description: "Use when a web app should offer a newly deployed build and reload into it with @priemskiyyy/beacon-browser: naming the running build from the id the bundler injects, reloading without losing unsaved work, recovering a reload the user cancelled or a page restored from the back-forward cache, and keeping the update record across the reload. Not for an app whose service worker precaches the shell (service-worker-updates)."
metadata:
  purpose: "Teach the browser adapter: the running build comes from the id the bundler wrote into the code, the reload is an unpinned request that leaves the route unresolved, and the page decides when to continue in the old document."
  type: core
  library: "@priemskiyyy/beacon-browser"
  library_version: "0.1.1"
sources:
  - src/browserReload.ts
  - src/webBuild.ts
  - src/webRelease.ts
  - src/browserStorage.ts
  - priemskiyyy/beacon:docs/browser.md
  - priemskiyyy/beacon:docs/getting-started.md
requires:
  - "@priemskiyyy/beacon#declare-beacon"
  - "@priemskiyyy/beacon#route-commands"
---

# Reload a web app into a new deployment

Read declare-beacon and route-commands first. This package gives a web app three pieces:

- `browserReload()`, the mechanism of a feed route on the `web` subject;
- `webBuild`, the reader of the `web` running fact;
- `browserStorage`, which keeps the journal across the reload.

## Rules

- Name the running build with `webBuild({ id })`, from the id the bundler injects, and write the same id into `releases.json` (Setup).
- Reload only through `route.reload({ offer })` with the offer the user saw, never `location.reload()` (Reload into the offer the user saw).
- Treat an accepted reload as a request: the route stays unresolved until the new document runs or the page acknowledges it (Reload into the offer the user saw).
- Acknowledge a reload that a "Stay" answer cancelled, and a page restored from the back-forward cache (Acknowledge a reload the page cancelled, Recover a page restored from the back-forward cache).
- An app whose service worker precaches the shell uses the service-worker route instead (Common Mistakes).

## Setup

```ts
/// <reference types="vite/client" />
import { Beacon, targetRoute } from "@priemskiyyy/beacon";
import {
  browserReload,
  browserStorage,
  webBuild,
} from "@priemskiyyy/beacon-browser";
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
  journal: { storage: browserStorage() },
});
```

- The build injects its id and writes the same id into `releases.json`. With Vite, use `define` or a `VITE_BUILD_ID` env var. With Next.js, use `NEXT_PUBLIC_BUILD_ID`.
- `webBuild({ id, authority?, label?, domain? })` names the build under `scope.application` and the domain `web-artifact`. The manifest's text identity means the same two words, so the two compare.
- `browserStorage({ area?, target?, verify? })` touches storage only when it is called. A server render or a frame without storage fails the journal, not the import (transition-journal).

| `area`               | Where the journal lives                   |
| -------------------- | ----------------------------------------- |
| `"session"`, default | This tab. It survives the reload.         |
| `"local"`            | Every tab shares it. The last write wins. |

| Command  | Needs    | Impact                 | Binding               | Receipt            |
| -------- | -------- | ---------------------- | --------------------- | ------------------ |
| `reload` | an offer | `document-replacement` | `unpinned-navigation` | `reload-requested` |

## Core Patterns

### Reload into the offer the user saw

Use this from an Update button.

```ts
import { beacon } from "src/beacon";

export const reloadNow = async () => {
  const web = beacon.route("web");
  const { observation } = web.state.get();

  if (observation.status !== "available") {
    return null;
  }

  return web.reload({ offer: observation.offer });
};
```

- Participants are asked before the navigation (route-commands).
- The reload is bound to no build: the next document runs whatever is deployed then.
- An accepted reload leaves the route `indeterminate` with reason `dispatch-unconfirmed`, and the participants stay reserved, because the old document may survive.
- Without a window, as in a server render, `reload` is `unsupported` with `no-document`.

### Acknowledge a reload the page cancelled

Use this when the app shows a `beforeunload` prompt. A user who answers "Stay" keeps the old document, and the browser fires no event for it.

```ts
import { beacon } from "src/beacon";

addEventListener("beforeunload", (event) => {
  if (!event.defaultPrevented && event.returnValue === "") {
    return;
  }

  setTimeout(() => beacon.route("web").acknowledge(), 0);
});
```

- Timers pause while the prompt is open, so the timer armed here runs after the answer.
- Register this listener after the application's own guard.
- The early return keeps a page that asked for no prompt closed until the new document replaces it.
- A "Stay on this page" button that calls `acknowledge()` works where you would rather not rely on timers.

### Recover a page restored from the back-forward cache

Use this in every web app: a restored page is the same boot.

```ts
import { beacon } from "src/beacon";

addEventListener("pageshow", (event) => {
  if (!event.persisted) {
    return;
  }

  beacon.route("web").acknowledge();
  beacon.stop();
  beacon.start();
});
```

- `acknowledge()` releases the reload the page requested before it was frozen.
- The new session reads what runs once more.

### Name the build in a source of your own

Use this when the app serves a version file instead of the standard manifest.

```ts
import { targetRoute } from "@priemskiyyy/beacon";
import { browserReload, webRelease } from "@priemskiyyy/beacon-browser";
import { http } from "@priemskiyyy/beacon-http";

declare const parseVersionFile: (input: unknown) => { build: string };

const versionFile = http({
  fetch: async ({ signal }) => {
    const response = await fetch("/version.json", { signal });

    if (!response.ok) {
      throw new Error(`version.json answered ${response.status}`);
    }

    return { document: parseVersionFile(await response.json()) };
  },
});

export const web = targetRoute({
  source: versionFile.select((file) => ({
    kind: "target",
    release: webRelease({ authority: "com.example.notes", id: file.build }),
  })),
  mechanism: browserReload(),
});
```

- `parseVersionFile` stands for your schema. Beacon trusts the document's type, so parse the body before answering it.
- `webRelease({ authority, id, label? })` names a release in the same words as `webBuild`.
- An empty id, or the text `undefined`, throws `INVALID_CONFIGURATION`. The `select` turns that into a failed check.

## Common Mistakes

### CRITICAL: A manifest route under a precaching service worker

Wrong:

```ts
/// <reference types="vite/client" />
import { Beacon, targetRoute } from "@priemskiyyy/beacon";
import { browserReload, webBuild } from "@priemskiyyy/beacon-browser";
import { releases, scope } from "src/beacon";

// The app's Workbox worker precaches the shell.
export const beacon = new Beacon({
  scope,
  running: { web: webBuild({ id: import.meta.env.VITE_BUILD_ID }) },
  routes: {
    web: targetRoute({
      source: releases.select((manifest) => manifest.routes.web),
      mechanism: browserReload(),
    }),
  },
});
```

Correct:

```ts
import { Beacon } from "@priemskiyyy/beacon";
import { serviceWorker } from "@priemskiyyy/beacon-service-worker";
import { scope } from "src/beacon";

export const beacon = new Beacon({
  scope,
  routes: {
    worker: serviceWorker({
      registration: () => navigator.serviceWorker.getRegistration(),
    }),
  },
});
```

With Workbox or `vite-plugin-pwa` precaching the app shell, `reload` is accepted and the worker serves the old build again: the banner returns and the journal says `target-not-running`. Use the service-worker route (service-worker-updates skill), and keep the manifest out of the precache. Source: docs/browser.md#create-a-route.

### HIGH: Calling `location.reload()` yourself

Wrong:

```ts
export const reloadNow = () => {
  location.reload();
};
```

Correct:

```ts
import { beacon } from "src/beacon";

export const reloadNow = async () => {
  const web = beacon.route("web");
  const { observation } = web.state.get();

  if (observation.status !== "available") {
    return null;
  }

  return web.reload({ offer: observation.offer });
};
```

`location.reload()` skips participants, so unsaved drafts are lost. The journal never records the intent, so the next boot cannot say "Updated". Source: docs/browser.md#commands.

### HIGH: Reading the running build from the manifest

Wrong:

```ts
import type { RunningReaders } from "@priemskiyyy/beacon";

declare const fetchManifestBuildId: () => Promise<string>;

export const running = {
  web: async ({ scope }) => ({
    identity: {
      status: "known",
      authority: scope.application,
      domain: "web-artifact",
      value: await fetchManifestBuildId(),
    },
    label: null,
    raw: {},
  }),
} satisfies RunningReaders;
```

Correct:

```ts
/// <reference types="vite/client" />
import type { RunningReaders } from "@priemskiyyy/beacon";
import { webBuild } from "@priemskiyyy/beacon-browser";

export const running = {
  web: webBuild({ id: import.meta.env.VITE_BUILD_ID }),
} satisfies RunningReaders;
```

A reader that returns the manifest's id always matches it, so nothing is ever offered. `webBuild({ id })` must read the constant compiled into this bundle. Source: docs/browser.md#what-the-running-fact-must-say.

### HIGH: A build id that is never injected

Wrong:

```sh
vite build
```

Correct:

```sh
VITE_BUILD_ID=$(git rev-parse --short HEAD) vite build
```

An unset `import.meta.env.VITE_BUILD_ID` makes the identity unknown with reason `build-id-not-injected`. The route then says `inconclusive` with that `detail`. Define the id at build time, and declare it in `ImportMetaEnv` for types. Source: docs/browser.md#what-the-running-fact-must-say.

### HIGH: Showing the banner again after a reload that was cancelled

Wrong:

```ts
declare const hasUnsavedEdits: () => boolean;

addEventListener("beforeunload", (event) => {
  if (hasUnsavedEdits()) {
    event.preventDefault();
  }
});
```

Correct:

```ts
import { beacon } from "src/beacon";

declare const hasUnsavedEdits: () => boolean;

addEventListener("beforeunload", (event) => {
  if (hasUnsavedEdits()) {
    event.preventDefault();
  }
});

addEventListener("beforeunload", (event) => {
  if (!event.defaultPrevented && event.returnValue === "") {
    return;
  }

  setTimeout(() => beacon.route("web").acknowledge(), 0);
});
```

Without `acknowledge()` after a "Stay" answer, the route stays `indeterminate` and the participants stay reserved, which keeps drafts locked. The next `reload` is `blocked` with `operation-indeterminate`. Source: docs/browser.md#a-reload-the-page-cancels.

### MEDIUM: Telling the user they are updated after `accepted`

The receipt `reload-requested` says a navigation was asked for. The next boot's journal outcome `target-running` is the only evidence of the new build. Source: docs/browser.md#what-an-accepted-reload-means.

## Completion

- Deploy a new build and run a check: the route's observation is `available`. If it is `inconclusive` with `build-id-not-injected`, inject the id at build time. If nothing is ever offered, make sure the reader is `webBuild` and `releases.json` carries the id of the deployed build.
- Search the code for `location.reload`. Every hit is a bug: call `route.reload({ offer })` instead.
- Click Update, answer "Stay" on the prompt, and click Update again. If the second reload is `blocked` with `operation-indeterminate`, add the acknowledge listener.
- Leave the page and come back with the browser's back button. If an Update no longer works, add the `pageshow` listener.
- If the app has a precaching service worker, the Beacon has a service-worker route and no `browserReload` route.
