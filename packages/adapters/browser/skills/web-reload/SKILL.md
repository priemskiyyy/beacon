---
name: web-reload
description: "Use when a web app updates by reloading into a new deployment with @priemskiyyy/beacon-browser: browserReload({ target }) as the mechanism of a targetRoute, webBuild({ id }) reading the bundler-injected build id (VITE_BUILD_ID, NEXT_PUBLIC_BUILD_ID), webRelease for a version file, browserStorage for the journal, acknowledging a reload a beforeunload prompt cancelled, and a page restored from the back-forward cache. Covers location.reload() called directly, reading the running build from the manifest, an undefined build id, and reloading under a precaching service worker."
metadata:
  purpose: "Teach the browser adapter: the running build comes from the id the bundler wrote into the code, the reload is an unpinned request that leaves the route unresolved, and the page decides when to continue in the old document."
  type: core
  library: "@priemskiyyy/beacon-browser"
  library_version: "0.1.0"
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

Read declare-beacon and route-commands first. `browserReload()` is a mechanism for a feed route on the `web` subject; `webBuild` is the `web` reader; `browserStorage` keeps the journal across the reload.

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

The build injects its id (Vite: `define` or a `VITE_BUILD_ID` env var; Next.js: `NEXT_PUBLIC_BUILD_ID`) and writes the same id into `releases.json`. `webBuild({ id, authority?, label?, domain? })` names it under `scope.application` and `web-artifact`, which the manifest's text identity also means.

| Command  | Needs    | Impact                 | Binding               | Receipt            |
| -------- | -------- | ---------------------- | --------------------- | ------------------ |
| `reload` | an offer | `document-replacement` | `unpinned-navigation` | `reload-requested` |

## Core Patterns

### Reload with the offer the user saw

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

Participants are asked before the navigation (route-commands). The reload is bound to no build: the next document runs whatever is deployed then. An accepted reload leaves the route `indeterminate` (`dispatch-unconfirmed`) with participants still reserved, because the old document may survive. Without a window (server render), `reload` is `unsupported` with `no-document`.

### Acknowledge a reload the page cancelled

A `beforeunload` prompt the user answers with "Stay" keeps the old document, and the browser fires no event for it. Timers pause while the prompt is open, so a timer armed in the handler runs after the answer:

```ts
import { beacon } from "src/beacon";

addEventListener("beforeunload", (event) => {
  if (!event.defaultPrevented && event.returnValue === "") {
    return;
  }

  setTimeout(() => beacon.route("web").acknowledge(), 0);
});
```

Register it after the application's own guard. The early return keeps a page that asked for no prompt closed until the new document replaces it. A "Stay on this page" button that calls `acknowledge()` works where you would rather not rely on timers.

### Recover a page restored from the back-forward cache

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

A restored page is the same boot: release the requested reload and start a session again, which reads what runs once more.

### Name the build in a source of your own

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

`parseVersionFile` stands for your schema: Beacon trusts the document's type, so parse the body before answering it. `webRelease({ authority, id, label? })` names a release in the same words as `webBuild`. An empty id or the text `undefined` throws `INVALID_CONFIGURATION`, which the `select` turns into a failed check.

### Keep the journal in web storage

`browserStorage({ area?, target?, verify? })`: `area: "session"` (default) survives the reload in the same tab; `area: "local"` is shared by every tab, last write wins. It touches storage only when called, so a server render or a frame without storage fails the journal, not the import (transition-journal).

## Common Mistakes

### CRITICAL: A precaching service worker

With Workbox or `vite-plugin-pwa` precaching the app shell, `reload` is accepted and the worker serves the old build again: the banner returns and the journal says `target-not-running`. Use the service-worker route instead (service-worker-updates skill), and keep the manifest out of the precache. Source: docs/browser.md#create-a-route.

### HIGH: Calling `location.reload()` yourself

It skips participants, so unsaved drafts are lost, and the journal never records the intent, so the next boot cannot say "Updated". Call `route.reload({ offer })`. Source: docs/browser.md#commands.

### HIGH: Reading the running build from the manifest

A reader that returns the manifest's id always matches, so nothing is offered. `webBuild({ id })` must read the constant compiled into this bundle. Source: docs/browser.md#what-the-running-fact-must-say.

### HIGH: A build id that is never injected

An unset `import.meta.env.VITE_BUILD_ID` makes the identity unknown with `build-id-not-injected`, and the route says `inconclusive` with that `detail`. Define it at build time (and in `ImportMetaEnv` for types). Source: docs/browser.md#what-the-running-fact-must-say.

### HIGH: Showing the banner again after a reload that was cancelled

Without `acknowledge()` after a "Stay" answer, the route stays `indeterminate`, participants stay reserved (drafts locked) and the next `reload` is `blocked` with `operation-indeterminate`. Source: docs/browser.md#a-reload-the-page-cancels.

### MEDIUM: Telling the user they are updated after `accepted`

`reload-requested` says a navigation was asked for. The next boot's journal (`target-running`) is the only evidence of the new build. Source: docs/browser.md#what-an-accepted-reload-means.

## Completion

- The bundler injects a build id, `releases.json` carries the same id, and a fresh deploy makes the route `available`.
- Updates go through `route.reload({ offer })`, never `location.reload()`.
- The page acknowledges a cancelled reload and a back-forward cache restore.
- An app with a precaching service worker uses the service-worker route instead.
