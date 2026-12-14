---
name: service-worker-updates
description: "Use when a PWA or a web app with a service worker, such as one built with Workbox or vite-plugin-pwa, should offer its waiting worker as an update with @priemskiyyy/beacon-service-worker: showing that an update is ready, activating the new worker, reloading once it has taken over, writing the worker's skip-waiting handler, and recovering a page restored from the back-forward cache. Pick this over web-reload whenever the worker precaches the app shell. Not for an app without a service worker (web-reload)."
metadata:
  purpose: "Teach the service-worker route: a waiting worker is an update that is ready but unnamed, activation is a request proved only by the takeover, and the reload comes after the route reports the new worker active."
  type: core
  library: "@priemskiyyy/beacon-service-worker"
  library_version: "0.1.1"
sources:
  - src/serviceWorker.ts
  - priemskiyyy/beacon:docs/service-worker.md
requires:
  - "@priemskiyyy/beacon#declare-beacon"
  - "@priemskiyyy/beacon#route-commands"
---

# Update through a service worker

Read declare-beacon and route-commands first. `serviceWorker()` is a driver route: the browser owns both the question and the answer, so the route needs no source and no running reader. It never registers, unregisters or replaces a worker.

## Rules

- When the worker precaches the app shell, use this route, never a manifest route with `browserReload` (Setup).
- Make the worker skip waiting on the `SKIP_WAITING` message and claim clients when it activates (Setup).
- Offer `activate` for an `available` observation. Offer `reload` only once `prepared` is `ready` (Activate the waiting worker, then reload).
- Never reload right after an accepted `activate`: wait for the takeover (Reload automatically after the takeover).
- Say "An update is ready", never a version, because the waiting worker has no release identity (Activate the waiting worker, then reload).
- Start a new session when the page comes back from the back-forward cache (Restart the session after a back-forward cache restore).

## Setup

```ts
// src/beacon.ts
import { Beacon } from "@priemskiyyy/beacon";
import { serviceWorker } from "@priemskiyyy/beacon-service-worker";

export const beacon = new Beacon({
  scope: {
    application: "com.example.notes",
    environment: "production",
    platform: "web",
    distribution: "public-web",
  },
  routes: {
    worker: serviceWorker({
      registration: () => navigator.serviceWorker.getRegistration(),
    }),
  },
});

declare module "@priemskiyyy/beacon-react" {
  interface Register {
    beacon: typeof beacon;
  }
}
```

The worker must implement the protocol, or nothing activates:

```ts
// src/sw.ts
/// <reference lib="webworker" />
declare const self: ServiceWorkerGlobalScope;

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") {
    event.waitUntil(self.skipWaiting());
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});
```

| Option         | Default                          | What it is                                         |
| -------------- | -------------------------------- | -------------------------------------------------- |
| `registration` | the container's own registration | A registration, or a function that finds it later. |
| `container`    | `navigator.serviceWorker`        | What announces controller changes.                 |
| `target`       | the global `window`              | The window a reload replaces.                      |
| `message`      | `{ type: "SKIP_WAITING" }`       | What the waiting worker is sent.                   |

| Command    | Needs             | Impact                 | Binding            | Receipt                |
| ---------- | ----------------- | ---------------------- | ------------------ | ---------------------- |
| `activate` | an offer          | `worker-takeover`      | `exact-instance`   | `activation-requested` |
| `reload`   | a prepared target | `document-replacement` | `provider-current` | `reload-requested`     |

### What a check reports

A check asks the browser to fetch the worker script again, with `registration.update()`, then reads the workers.

| The page has                                                     | The route says                                                                  |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| no registration                                                  | `none`, with detail `no-registration`                                           |
| its first worker installing or waiting                           | `none`, with detail `installing` or `first-install`                             |
| a waiting worker next to an active one                           | `available`, with an unknown release and an offer that carries `worker: { id }` |
| the active worker replaced                                       | `prepared` is `ready`: a new worker is active, and the page is old              |
| no service workers, as in a server render or an insecure context | `unknown`, with `unsupported-environment`                                       |

The release is unknown because the bytes behind a script URL can change.

## Core Patterns

### Activate the waiting worker, then reload

Use two buttons: one asks the waiting worker to take over, the other reloads into it.

```tsx
// src/WorkerUpdate.tsx
import { useBeacon, useRoute } from "@priemskiyyy/beacon-react";

export const WorkerUpdate = () => {
  const beacon = useBeacon();
  const { observation, prepared } = useRoute("worker");
  const worker = beacon.route("worker");

  if (prepared.status === "ready") {
    return (
      <button onClick={() => worker.reload({ prepared: prepared.value })}>
        Restart to update
      </button>
    );
  }

  if (observation.status === "available") {
    return (
      <button onClick={() => worker.activate({ offer: observation.offer })}>
        Update
      </button>
    );
  }

  return null;
};
```

- Commands never reject, because a failure is their outcome, so the handlers call them as they are.
- An accepted `activate` says the worker was asked to skip waiting. `prepared` becomes `ready` only when the route sees the old active worker replaced.
- `activate` with an offer for a worker that is no longer the waiting one is `stale`.
- With no registration, `activate` is `unsupported` with `no-registration`.

### Reload automatically after the takeover

Use this instead of the second button, to reload as soon as the new worker is active.

```ts
import { beacon } from "src/beacon";

export const reloadAfterTakeover = () => {
  const stop = beacon.route("worker").state.subscribe(() => {
    const route = beacon.route("worker");
    const { prepared } = route.state.get();

    if (prepared.status !== "ready") {
      return;
    }

    stop();
    route.reload({ prepared: prepared.value });
  });

  return stop;
};
```

- The listener stops itself before the reload, so it reloads once.

### Restart the session after a back-forward cache restore

Use this in every app with this route.

```ts
import { beacon } from "src/beacon";

window.addEventListener("pageshow", (event) => {
  if (!event.persisted) {
    return;
  }

  beacon.stop();
  beacon.start();
});
```

- The browser can change workers while the page is frozen. A new session reads the registration again.
- An offer for a worker that is no longer waiting is refused as stale.

## Common Mistakes

### CRITICAL: `browserReload` under a precaching worker

Wrong:

```ts
import { targetRoute } from "@priemskiyyy/beacon";
import { browserReload } from "@priemskiyyy/beacon-browser";
import { standardManifestSource } from "@priemskiyyy/beacon-http";

const releases = standardManifestSource({
  url: "/releases.json",
  routes: { web: { kind: "target" } },
});

// The app's worker precaches the shell.
export const web = targetRoute({
  source: releases.select((manifest) => manifest.routes.web),
  mechanism: browserReload(),
});
```

Correct:

```ts
import { serviceWorker } from "@priemskiyyy/beacon-service-worker";

export const worker = serviceWorker({
  registration: () => navigator.serviceWorker.getRegistration(),
});
```

A reload is answered from the worker's cache, so the page comes back on the old build, the banner returns and the journal says `target-not-running`. An app whose worker precaches the shell uses this route. Source: docs/browser.md#create-a-route.

### HIGH: Reloading right after `activate`

Wrong:

```ts
import { beacon } from "src/beacon";

export const update = async () => {
  const route = beacon.route("worker");
  const { observation } = route.state.get();

  if (observation.status === "available") {
    await route.activate({ offer: observation.offer });
    location.reload();
  }
};
```

Correct:

```ts
import { beacon } from "src/beacon";

export const update = async () => {
  const route = beacon.route("worker");
  const { observation } = route.state.get();

  if (observation.status !== "available") {
    return null;
  }

  return route.activate({ offer: observation.offer });
};

export const restart = async () => {
  const route = beacon.route("worker");
  const { prepared } = route.state.get();

  if (prepared.status !== "ready") {
    return null;
  }

  return route.reload({ prepared: prepared.value });
};
```

An accepted activation proves nothing, and reloading before the takeover loads the old worker's document. `location.reload()` also skips participants and the journal. Wait for `prepared` to be `ready`, then call `route.reload`. Source: docs/service-worker.md#commands.

### HIGH: A worker without the `SKIP_WAITING` handler

Wrong:

```ts
/// <reference lib="webworker" />
declare const self: ServiceWorkerGlobalScope;

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});
```

Correct:

```ts
/// <reference lib="webworker" />
declare const self: ServiceWorkerGlobalScope;

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") {
    event.waitUntil(self.skipWaiting());
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});
```

Without `self.skipWaiting()` on the message, the waiting worker never activates and `prepared` never becomes ready. `clients.claim()` on activate lets the new worker control the open pages. Pass `message` to `serviceWorker` if your worker expects another payload. Source: docs/service-worker.md#what-the-worker-must-do.

### MEDIUM: Showing a version number for the waiting worker

The adapter has no identity for it, so any number shown is a guess. Say "An update is ready". Source: docs/service-worker.md#what-a-check-reports.

### MEDIUM: Assuming a participant guards every tab

Activation takes over every tab of the scope, and a participant in this tab blocks only this tab's command. Source: docs/service-worker.md#every-tab.

## Completion

- The worker script has a `message` listener that calls `self.skipWaiting()` for `SKIP_WAITING`. It also has an `activate` listener that calls `self.clients.claim()`. If either is missing, add it as in Setup.
- Deploy a new worker and open the app: Update appears, and after you press it, Restart to update appears. If Restart never appears, the worker is not skipping waiting.
- Search the code for `location.reload` and `messageSkipWaiting`, and for `postMessage` to the waiting worker. Every hit is a bug: use `activate` and `reload` through the route.
- Search for `browserReload`. If the app has a precaching worker, remove that route and keep the service-worker route.
