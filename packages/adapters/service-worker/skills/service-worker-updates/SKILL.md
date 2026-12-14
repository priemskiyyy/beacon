---
name: service-worker-updates
description: "Use when a PWA or a web app with a service worker (Workbox, vite-plugin-pwa) updates through Beacon with @priemskiyyy/beacon-service-worker: serviceWorker({ registration, container, target, message }) as a driver route, a waiting worker as an available offer with an unknown release, activate({ offer }) then reload({ prepared }) once the new worker is active, the SKIP_WAITING message handler and clients.claim in the worker, every tab being taken over, and the back-forward cache. Covers reloading right after activate, browserReload under a precaching worker, wb.messageSkipWaiting called directly and claiming which version the worker is."
metadata:
  purpose: "Teach the service-worker route: a waiting worker is an update that is ready but unnamed, activation is a request proved only by the takeover, and the reload comes after the route reports the new worker active."
  type: core
  library: "@priemskiyyy/beacon-service-worker"
  library_version: "0.1.0"
sources:
  - src/serviceWorker.ts
  - priemskiyyy/beacon:docs/service-worker.md
requires:
  - "@priemskiyyy/beacon#declare-beacon"
  - "@priemskiyyy/beacon#route-commands"
---

# Update through a service worker

Read declare-beacon and route-commands first. `serviceWorker()` is a driver route: the browser owns both the question and the answer, so it needs no source and no running reader. It never registers, unregisters or replaces a worker.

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

| Option         | Default                          | Meaning                                           |
| -------------- | -------------------------------- | ------------------------------------------------- |
| `registration` | the container's own registration | a registration, or a function that finds it later |
| `container`    | `navigator.serviceWorker`        | announces controller changes                      |
| `target`       | the global `window`              | the window a reload replaces                      |
| `message`      | `{ type: "SKIP_WAITING" }`       | what the waiting worker is sent                   |

| Command    | Needs      | Impact                 | Binding            | Receipt                |
| ---------- | ---------- | ---------------------- | ------------------ | ---------------------- |
| `activate` | an offer   | `worker-takeover`      | `exact-instance`   | `activation-requested` |
| `reload`   | a prepared | `document-replacement` | `provider-current` | `reload-requested`     |

## Core Patterns

### Read what a check reports

A check asks the browser to fetch the worker script again (`registration.update()`), then reads the workers.

| The page has                                         | Route says                                                     |
| ---------------------------------------------------- | -------------------------------------------------------------- |
| no registration                                      | `none`, detail `no-registration`                               |
| its first worker installing or waiting               | `none`, detail `installing` or `first-install`                 |
| a waiting worker next to an active one               | `available`, release unknown, offer has `worker: { id }`       |
| the active worker replaced                           | `prepared` is `ready`: a new worker is active, the page is old |
| no service workers (server render, insecure context) | `unknown`, `unsupported-environment`                           |

The release is unknown because the bytes behind a script URL can change: say "an update is ready", never a version.

### Two buttons: activate, then reload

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

Commands never reject (a failure is their outcome), so the handlers call them as they are. An accepted `activate` says the worker was asked to skip waiting. `prepared` becomes `ready` only when the route sees the old active worker replaced. To reload automatically once that happens, subscribe:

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

`activate` with an offer for a worker that is no longer the waiting one is `stale`; with no registration it is `unsupported` with `no-registration`.

### Restart the session after a back-forward cache restore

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

The browser can change workers while the page is frozen; a new session reads the registration again, and an offer for a worker that is no longer waiting is refused as stale.

## Common Mistakes

### CRITICAL: `browserReload` under a precaching worker

A reload is answered from the worker's cache, so the page comes back on the old build, the banner returns and the journal says `target-not-running`. An app whose worker precaches the shell uses this route, not a manifest route with `browserReload`. Source: docs/browser.md#create-a-route.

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

Correct: wait for `state.prepared.status === "ready"` and call `route.reload({ prepared })`. An accepted activation proves nothing; reloading before the takeover loads the old worker's document, and `location.reload()` skips participants and the journal. Source: docs/service-worker.md#commands.

### HIGH: A worker without the `SKIP_WAITING` handler

Without `self.skipWaiting()` on the message, the waiting worker never activates and `prepared` never becomes ready; `clients.claim()` on activate lets the new worker control the open pages. Pass `message` if your worker expects another payload. Source: docs/service-worker.md#what-the-worker-must-do.

### MEDIUM: Showing a version number for the waiting worker

The adapter has no identity for it, so any number shown is a guess. Say "An update is ready". Source: docs/service-worker.md#what-a-check-reports.

### MEDIUM: Assuming a participant guards every tab

Activation takes over every tab of the scope; a participant in this tab blocks only this tab's command. Source: docs/service-worker.md#every-tab.

## Completion

- The worker handles `SKIP_WAITING` and claims clients on activate.
- The UI offers `activate` for `available` and `reload` only once `prepared` is `ready`.
- No code calls `location.reload()` or posts to the waiting worker directly.
- No manifest route with `browserReload` exists beside a precaching worker.
