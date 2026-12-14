---
name: beacon-runtime
description: "Use when starting, stopping or disposing a Beacon (@priemskiyyy/beacon), reading route state, running facts or support through observables (get, getInitial, subscribe), checking with beacon.check or route.check and reading the CheckReport, interpreting observation statuses and reasons (unknown, none, available, inconclusive), evidence freshness, replaceScope on an account switch, route.native, beacon.diagnostics and BeaconError codes. Covers polling instead of subscribing, expecting subscribe to replay, treating a succeeded check as up to date and disposing in a component."
metadata:
  purpose: "Teach the session lifecycle and the observable state of a Beacon, so applications subscribe to snapshots instead of copying them, own start and stop in one place, and read a route's observation instead of guessing from a check."
  type: core
  library: "@priemskiyyy/beacon"
  library_version: "0.1.0"
sources:
  - src/utils/Beacon.ts
  - src/types/ObservableValue.ts
  - priemskiyyy/beacon:docs/sessions.md
  - priemskiyyy/beacon:docs/routes.md
  - priemskiyyy/beacon:docs/scopes.md
  - priemskiyyy/beacon:docs/troubleshooting.md
requires:
  - declare-beacon
---

# Run and observe a Beacon

This skill builds on declare-beacon. A Beacon does nothing until a session is open, has no scheduler of its own, and publishes everything it knows as observables. Framework apps let their binding's provider own the session (react-beacon, vue-beacon, solid-beacon, svelte-beacon); this skill is the model under them.

## Setup

```ts
import { beacon } from "src/beacon";

const stop = beacon.start();

const stopListening = beacon.route("web").state.subscribe(() => {
  const { observation } = beacon.route("web").state.get();

  if (observation.status === "available") {
    console.info(`Version ${observation.offer.release.label ?? "new"} is out.`);
  }
});

await beacon.check({ reason: "startup" });

export const teardown = () => {
  stopListening();
  stop();
};
```

`start()` is synchronous and answers a stop function. Calling it while a session is open answers the same stop and opens nothing. A session reads every running fact once, opens each route's mechanism or driver and reads the journal, and fetches nothing: checks are yours (check-triggers schedules them).

## Core Patterns

### Own the lifecycle in one place

| Call                  | Effect                                                                                         |
| --------------------- | ---------------------------------------------------------------------------------------------- |
| `new Beacon(options)` | reads options; no timer, no clock read, no reader called                                       |
| `start()`             | opens a session, answers `stop`; idempotent while open                                         |
| `stop()`              | callbacks fall silent, `route.native` becomes `null`; snapshots stay readable; can start again |
| `dispose()`           | ends the Beacon for good; idempotent                                                           |

After `dispose()`, `start()`, `replaceScope()` and `reportReady()` throw `BeaconError` with `DISPOSED`; `check()` and commands settle as `failed` with `DISPOSED`; `clearJournal()` still works. Before `start()` or after `stop()`, `check()` and commands settle as `failed` with `NOT_STARTED`. Dispose only when the application ends, never on a component unmount.

### Subscribe, then read `get()`

Every state is an `ObservableValue` with `get`, `getInitial` and `subscribe`: `beacon.status`, `beacon.running`, `beacon.support`, `beacon.transitions`, `beacon.diagnostics`, and per route `route.state` and `route.native`.

- `get()` returns the same object until something meaningful changes, so it is safe as an external-store snapshot.
- `subscribe(listener)` never calls back at once, never starts a check, and answers an unsubscribe. Read `get()` once yourself after subscribing.
- `getInitial()` is the snapshot before any session: what a server renders and what a hydrating render reads.

```ts
import { beacon } from "src/beacon";

const render = () => {
  const web = beacon.running.get().web;

  document.title =
    web.state === "known" ? `Notes ${web.release.label ?? ""}` : "Notes";
};

render();

export const stopTitle = beacon.running.subscribe(render);
```

### Check, then read the observation

`beacon.check(options)` asks every route and the policy, one read per source; `beacon.route("web").check(options)` asks one route. Neither rejects.

```ts
import { beacon } from "src/beacon";

export const checkNow = async (signal: AbortSignal) => {
  const report = await beacon.check({ reason: "manual", signal });
  const outcome = report.routes.web;

  if (outcome.status === "failed") {
    return `Could not reach the release server (${outcome.error.code}).`;
  }

  const { observation } = beacon.route("web").state.get();

  if (observation.status === "available") {
    return "An update is ready.";
  }

  if (observation.status === "none") {
    return "No update is offered.";
  }

  if (observation.status === "inconclusive") {
    return `Cannot tell: ${observation.reason}`;
  }

  return "Not checked yet.";
};
```

| Check outcome | Means                                                                   |
| ------------- | ----------------------------------------------------------------------- |
| `succeeded`   | an authority answered and Beacon accepted it, not that an update exists |
| `failed`      | the read failed (`error.code`); the last observation stays              |
| `cancelled`   | your own `signal` ended your wait; a read others wait for goes on       |
| `superseded`  | the session or scope changed under the read                             |

`mode: "join"` (default) shares a read already under way; `mode: "after-current"` asks for at most one trailing read after it, for a check that must see something newer than the read in flight. `reason` only labels diagnostics. A source slower than `timeouts.check` fails with `SOURCE_TIMEOUT`.

### Read the four dimensions of a route separately

`route.state.get()` is `{ revision, check, observation, prepared, operation }`, and none rewrites another: a failed check keeps the last observation, a download keeps the old prepared target.

| Observation    | Carries                                            | Means                                                                       |
| -------------- | -------------------------------------------------- | --------------------------------------------------------------------------- |
| `unknown`      | `reason`: `not-checked`, `unsupported-environment` | nothing accepted this session, or the provider cannot run here              |
| `none`         | `evidence`, `reason`, `detail`, `candidate`        | nothing on offer: `no-decision`, `same-identity`, `older-than-current`, ... |
| `available`    | `evidence`, `offer`                                | the only status with an offer to act on                                     |
| `inconclusive` | `evidence`, `reason`, `detail`, `candidate`        | the evidence cannot say; never "up to date"                                 |

`evidence.freshness` is `fresh` until `expiresAt` and `expired` after; a failed check never changes it, and it does not age while stopped. `prepared` is what a provider made ready (`not-applicable`, `unknown`, `none`, `ready`). `operation` is `idle`, `running` or `indeterminate` (route-commands).

### Replace the scope when the account changes

```ts
import { beacon, scope } from "src/beacon";

export const switchAccount = (accountId: string) => {
  const replacement = beacon.replaceScope({ ...scope, partition: accountId });

  if (replacement.status === "blocked") {
    console.warn(
      `Finish or acknowledge the operation on ${replacement.route}.`,
    );
  }

  return replacement.status;
};
```

`replaced` forgets every accepted document, observation, offer, prepared target, support evaluation and in-memory journal intent of the old scope, and restarts an open session under the same stop; routes, subscriptions and running facts stay. `unchanged` touched nothing. `blocked` names a route with an operation running or unresolved, and the old scope stays in force. On sign-out, call `beacon.clearJournal()` before `replaceScope` (transition-journal).

### Contain failures with diagnostics

Only misconfiguration (`INVALID_CONFIGURATION`: unknown route name, bad timeout, a hook outside its provider) and use after dispose (`DISPOSED`) throw, always as `BeaconError` with a `code`. Everything else is a status: a check outcome, a command outcome, or `error: { code, message }` in state.

```ts
import { BeaconError } from "@priemskiyyy/beacon";
import { beacon } from "src/beacon";

declare const telemetry: {
  track(name: string, fields: Record<string, unknown>): void;
};

export const stopDiagnostics = beacon.diagnostics.events.subscribe(
  ({ type, route, reason }) => {
    telemetry.track(`beacon.${type}`, { route, reason });
  },
);

export const restart = () => {
  try {
    return beacon.start();
  } catch (error) {
    if (error instanceof BeaconError && error.code === "DISPOSED") {
      return null;
    }

    throw error;
  }
};
```

`beacon.diagnostics.get()` is `{ status, session, counters: { lateCallbacks, listenerErrors, cleanupErrors } }`. Events (`check-started`, `read-failed`, `route-failed`, `command-settled`, `late-callback` and others) carry no URL or payload except `cause`, the raw thrown value, which can hold a URL or provider payload: drop it before telemetry.

## Common Mistakes

### HIGH: Polling `get()` instead of subscribing

Wrong:

```ts
import { beacon } from "src/beacon";

setInterval(() => {
  if (beacon.route("web").state.get().observation.status === "available") {
    console.info("Update available");
  }
}, 1_000);
```

Correct:

```ts
import { beacon } from "src/beacon";

export const stop = beacon.route("web").state.subscribe(() => {
  if (beacon.route("web").state.get().observation.status === "available") {
    console.info("Update available");
  }
});
```

Polling `get()` neither checks nor wakes anything; it only rereads the same object. Subscribe, and schedule checks with `checkOn`. Source: src/types/ObservableValue.ts.

### HIGH: Expecting `subscribe` to replay the current value

A listener that only runs on change misses the state that existed when it subscribed. Read `get()` once after `subscribe`, as `render()` does above. Source: src/types/ObservableValue.ts.

### HIGH: Copying a snapshot into module state

`const observation = beacon.route("web").state.get().observation` at module scope is frozen at the moment it ran and is `unknown` before the first check. Read `get()` where you need it, or subscribe. Source: src/types/ObservableValue.ts.

### HIGH: Treating a succeeded check as "up to date"

`succeeded` means the authority answered. Read the observation: only `none` says nothing is on offer, and `inconclusive` must never show "You are on the latest version". Source: docs/routes.md#checking.

### HIGH: Wrapping `check()` in try/catch for failures

`check()` and every command resolve; a network failure is `{ status: "failed", error }` in the report. A `catch` around them never runs for a failed read. Source: docs/sessions.md#what-throws.

### HIGH: Disposing on unmount or after one use

`dispose()` is final: a later `start()` throws `DISPOSED`, so Strict Mode remounts and route changes break the Beacon. Stop the session (the framework providers do) and dispose only when the application ends. Source: docs/sessions.md#dispose.

### MEDIUM: Calling `route.native` methods directly

`route.native.get()` is the provider handle of the open session, or `null` while none is open, and calling it bypasses admission, participants and the journal. Use the route's commands (route-commands). Source: src/types/RouteHandle.ts.

### MEDIUM: Forwarding `event.cause` to telemetry

The `cause` of `read-failed`, `route-failed`, `running-failed`, `policy-failed`, `journal-failed` and failed `command-settled` events is the raw thrown value and can contain a URL or provider payload. Forward `type`, `route`, `reason` and counters only. Source: docs/troubleshooting.md#diagnostics.

## Completion

- One place calls `start()` (or the binding's provider does), and only application shutdown calls `dispose()`.
- No `setInterval` reads `get()`; every listener reads `get()` once after subscribing.
- UI text derives from the observation status and reason, not from the check outcome alone.
- A signed-out or switched account goes through `clearJournal()` (if the journal is on) and `replaceScope`.
