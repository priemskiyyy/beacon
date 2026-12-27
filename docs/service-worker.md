---
description: "Treat a waiting service worker as an update that is ready, ask it to activate, and reload once it controls the page, without claiming which build it is."
---

# Service worker

`@priemskiyyy/beacon-service-worker` makes a service worker registration a route. A waiting worker next to one that is already active is an update that is ready. Asking it to activate is a request that proves nothing. Only a reload runs the new document. The adapter never registers, unregisters or replaces a worker.

```sh
pnpm add @priemskiyyy/beacon @priemskiyyy/beacon-service-worker
```

## Create a route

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

The route is a driver route: the browser owns both the question and the answer, so it needs no source. It reads `navigator.serviceWorker` only when a session starts, so creating it in a server render is safe, and a page without service workers is an environment that cannot check.

| Option         | Default                          | Meaning                                                    |
| -------------- | -------------------------------- | ---------------------------------------------------------- |
| `registration` | the container's own registration | a registration you hold, or a function that finds it later |
| `container`    | `navigator.serviceWorker`        | the object that announces controller changes               |
| `target`       | the global `window`              | the window a reload replaces                               |
| `message`      | `{ type: "SKIP_WAITING" }`       | what the waiting worker is sent to activate                |

The registration is yours. The route finds a registration you make after the session started, because it asks again on every check.

## What a check reports

A check asks the browser to fetch the worker script again, then reads the workers.

| What the page has                                                            | Route observation                                            |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------ |
| a container with no registration                                             | `none`, detail `no-registration`                             |
| first worker installing or waiting                                           | `none`, detail `installing` or `first-install`               |
| a waiting worker next to an active one                                       | `available`: an update is ready, with the release unknown    |
| a newer worker installing                                                    | `none`, detail `installing`                                  |
| the worker that was active has been replaced                                 | `prepared` is ready: a new worker is active, the page is old |
| no service workers on the page, as in a server render or an insecure context | `unknown`, an environment that cannot check, never `none`    |

The first installation of a page is not an update. The route treats the first worker it sees active as the baseline, and `prepared` becomes ready only when that worker has been replaced, because a skip-waiting request alone proves no activation. The baseline is the page's and not the session's: a page that signs in, or stops and starts its session, after a new worker took over still runs the old document, and still has the reload to offer.

The release is unknown because the bytes behind a script URL can change. Without an identity handshake the interface can say that an update is ready and nothing more. The offer carries `worker: { id }`, a number that names one observed worker instance. A newer worker that replaces it is another offer with a reference of its own, so a reference to the replaced one is refused.

## Commands

| Command    | Needs      | Impact                 | Binding            | Receipt                |
| ---------- | ---------- | ---------------------- | ------------------ | ---------------------- |
| `activate` | an offer   | `worker-takeover`      | `exact-instance`   | `activation-requested` |
| `reload`   | a prepared | `document-replacement` | `provider-current` | `reload-requested`     |

```ts
import { beacon } from "src/beacon";

const route = beacon.route("worker");
const { observation } = route.state.get();

if (observation.status === "available") {
  const outcome = await route.activate({ offer: observation.offer });

  console.info(outcome.status);
}
```

`activate` posts the message to the worker the offer is about. Another worker is another offer, so if that worker is no longer the waiting one, the command settles as `stale`. If no worker is registered, it settles as `unsupported` with `no-registration`. If the caller aborts or the session ends while the registration is being found, nothing is posted: the caller's wait ends as `indeterminate` with the reason `aborted-after-dispatch`, and the route is released, since nothing was sent.

An accepted `activate` says the worker was asked to skip waiting, and nothing else. Wait for the route to say the takeover happened, and then reload:

```ts
import { beacon } from "src/beacon";

const stop = beacon.route("worker").state.subscribe(async () => {
  const route = beacon.route("worker");
  const { prepared } = route.state.get();

  if (prepared.status !== "ready") {
    return;
  }

  stop();
  await route.reload({ prepared: prepared.value });
});
```

### In React: two buttons

The two steps are two buttons, one for each thing the route knows. `activate` asks the waiting worker to take over, and only when the route says that the takeover happened is there something to restart into:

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

An app whose worker precaches the shell needs this route and no manifest route: a reload loads the build the worker stored, so a manifest would offer a build the page cannot reach ([browser](browser.md#create-a-route)). The release of a waiting worker is unknown, so say that an update is ready and nothing more.

## What the worker must do

The worker must implement the protocol. Without a handler nothing happens, and nothing is reported as activated.

```js
// sw.js
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    event.waitUntil(self.skipWaiting());
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});
```

## Every tab

Activation is a takeover of every tab of the scope. One tab's guard cannot certify the others, and this release coordinates no other tab. A participant in this tab can block the takeover from this tab only. See [disruptions](disruptions.md) and [limits](limits.md).

## A page restored from the back-forward cache

While a page is frozen, the browser can change the workers without telling it. When the page is shown again, start the session again. The route reads the registration once more, so the controller and the document are reconciled independently, and an offer from before the freeze is refused as stale instead of being replayed against a worker that is no longer waiting.

```ts
import { beacon } from "src/beacon";

addEventListener("pageshow", (event) => {
  if (!event.persisted) {
    return;
  }

  beacon.stop();
  beacon.start();
});
```

## What it does not do

It names no build. Without an identity handshake the release of an update stays unknown, and the interface can say that an update is ready and nothing more. It registers, unregisters and replaces no worker, and it coordinates no other tab. See [decisions](decisions.md).

It is tested against fakes of the registration, the container and the workers. Chromium has run one story with a real worker: a second version waits, is offered, takes over when it is asked, and the reload brings the page under it. No real browser has restored a page from the back-forward cache for it or opened a second tab, and neither Safari nor Firefox has run it. See [verification](verification.md).
