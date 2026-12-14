---
name: beacon-runtime
description: "Use when starting, stopping or disposing a Beacon, reading update state as it changes, running a check and telling the user what it found, switching the account a Beacon reads for, or sending Beacon diagnostics to telemetry, with @priemskiyyy/beacon. Not for declaring routes and sources (declare-beacon), acting on an offer (route-commands) or scheduling checks (check-triggers)."
metadata:
  purpose: "Teach the session lifecycle and the observable state of a Beacon, so applications subscribe to snapshots instead of copying them, own start and stop in one place, and read a route's observation instead of guessing from a check."
  type: core
  library: "@priemskiyyy/beacon"
  library_version: "0.1.1"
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

This skill builds on declare-beacon. A Beacon does nothing until a session is open, has no scheduler of its own, and publishes everything it knows as observables. Framework apps let their binding's `BeaconProvider` own the session (react-beacon, vue-beacon, solid-beacon, svelte-beacon). This skill is the model under them.

## Rules

- Start the session in one place and dispose only when the application ends ("Own the lifecycle in one place").
- Subscribe to an observable and read `get()` once right after subscribing; never poll ("Subscribe, then read `get()`").
- After a check, read the route's observation: a succeeded check does not mean "up to date" ("Check, then read the observation").
- Expect a status, not a throw: checks and commands never reject ("Contain failures with diagnostics").
- Switch accounts with `replaceScope`, after `clearJournal()` on sign-out ("Replace the scope when the account changes").
- Drop `cause` before sending a diagnostic event to telemetry ("Contain failures with diagnostics").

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

- `start()` is synchronous and answers a stop function. Calling it while a session is open answers the same stop and opens nothing.
- A session reads every running fact once, opens each route's mechanism or driver, and reads the journal.
- A session fetches nothing. Checks are yours, and check-triggers schedules them.

## Core Patterns

### Own the lifecycle in one place

Use this to decide which code starts, stops and disposes the Beacon.

```ts
import { beacon } from "src/beacon";

export const stopSession = beacon.start();

export const closeApplication = () => {
  stopSession();
  beacon.dispose();
};
```

| Call                  | What happens                                                                                           |
| --------------------- | ------------------------------------------------------------------------------------------------------ |
| `new Beacon(options)` | Reads the options. No timer starts, no clock is read and no reader is called.                          |
| `start()`             | Opens a session and answers its stop. While a session is open it answers the same stop.                |
| `stop()`              | Callbacks fall silent and `route.native` becomes `null`. Snapshots stay readable; you can start again. |
| `dispose()`           | Ends the Beacon for good. A second call does nothing.                                                  |

| After `dispose()`                            | Result                                  |
| -------------------------------------------- | --------------------------------------- |
| `start()`, `replaceScope()`, `reportReady()` | Throws `BeaconError` with code DISPOSED |
| `check()` and every command                  | Settles as failed with code DISPOSED    |
| `clearJournal()`                             | Still works                             |

- Before the first `start()`, and after `stop()`, a check settles as failed with `NOT_STARTED`. A command does the same.
- Dispose only when the application ends, never when a component unmounts.

### Subscribe, then read `get()`

Use this whenever code outside a framework binding needs Beacon state as it changes.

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

Every state is an `ObservableValue`. Each one has `get`, `getInitial` and `subscribe`.

| Observable           | Holds                                                         |
| -------------------- | ------------------------------------------------------------- |
| `beacon.status`      | where the session stands                                      |
| `beacon.running`     | the running facts, per subject                                |
| `beacon.support`     | the support state (support-policy)                            |
| `beacon.transitions` | what the journal knows (transition-journal)                   |
| `beacon.diagnostics` | the diagnostic snapshot and its events                        |
| `route.state`        | one route's check, observation, prepared target and operation |
| `route.native`       | the update provider's handle while a session is open          |

- `get()` returns the same object until something meaningful changes, so it is safe as an external-store snapshot.
- `subscribe(listener)` never calls back at once and never starts a check. It answers an unsubscribe.
- Read `get()` once yourself after subscribing, as `render()` does above.
- `getInitial()` is the snapshot before any session: what a server renders and what a hydrating render reads.

### Check, then read the observation

Use this after a check you start yourself, to tell the user what it found.

```ts
import type { Observation, RouteBody } from "@priemskiyyy/beacon";
import { beacon } from "src/beacon";

const messages = {
  available: "An update is ready.",
  none: "No update is offered.",
  inconclusive: "Cannot tell whether an update is offered.",
  unknown: "No answer yet.",
} satisfies Record<Observation<string, RouteBody>["status"], string>;

export const checkNow = async (signal: AbortSignal) => {
  const report = await beacon.check({ reason: "manual", signal });
  const outcome = report.routes.web;

  if (outcome.status === "failed") {
    return `Could not reach the release server (${outcome.error.code}).`;
  }

  return messages[beacon.route("web").state.get().observation.status];
};
```

Only `failed` needs words of its own. After any other check outcome, the observation is the answer.

| Check outcome | Means                                                                    |
| ------------- | ------------------------------------------------------------------------ |
| `succeeded`   | An authority answered and Beacon accepted it, not that an update exists. |
| `failed`      | The read failed (see `error.code`). The last observation stays.          |
| `cancelled`   | Your own `signal` ended your wait. A read others wait for goes on.       |
| `superseded`  | The session or the scope changed under the read.                         |

- `beacon.check(options)` asks every route and the support policy, with one read per source. `beacon.route("web").check(options)` asks one route. Neither rejects.
- `mode: "join"` is the default and shares a read already under way. `mode: "after-current"` asks for at most one trailing read, for a check that must see something newer than the read in flight.
- `reason` only labels diagnostics.
- A source slower than `timeouts.check` fails with `SOURCE_TIMEOUT`.

### Read a route's observation, prepared target and operation separately

Use this when one screen needs to know what is offered, what is ready and whether a command is under way.

```ts
import { beacon } from "src/beacon";

export const readWeb = () => {
  const { check, observation, operation } = beacon.route("web").state.get();

  return {
    lastCheck: check.state,
    offer: observation.status === "available" ? observation.offer : null,
    isBusy: operation.state !== "idle",
  };
};
```

`route.state.get()` is `{ revision, check, observation, prepared, operation }`. None of these rewrites another: a failed check keeps the last observation, and a download keeps the old prepared target.

| Observation    | Carries                                            | Means                                                                                        |
| -------------- | -------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `unknown`      | a `reason`: not-checked or unsupported-environment | Nothing was accepted this session, or the update provider cannot run here.                   |
| `none`         | evidence, a reason, a detail and a candidate       | Nothing is on offer, with a reason such as no-decision, same-identity or older-than-current. |
| `available`    | `evidence`, `offer`                                | The only status with an offer to act on.                                                     |
| `inconclusive` | evidence, a reason, a detail and a candidate       | The evidence cannot say. Never read it as "up to date".                                      |

- `evidence.freshness` reads fresh until `expiresAt`, and expired after. A failed check never changes it, and it does not age while stopped.
- `prepared` is what the update provider made ready. Its status is not-applicable, unknown, none or ready.
- `operation` is idle, running or indeterminate (route-commands).

### Replace the scope when the account changes

Use this when the signed-in account changes and the authority answers differently per account.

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

| Status      | What happened                                                                                                                                                                                                                             |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `replaced`  | Beacon forgot every accepted document, observation, offer, prepared target, support evaluation and in-memory journal intent of the old scope. An open session restarts under the same stop. Routes, subscriptions and running facts stay. |
| `unchanged` | Nothing was touched.                                                                                                                                                                                                                      |
| `blocked`   | `route` names a route with an operation running or unresolved. The old scope stays in force.                                                                                                                                              |

- On sign-out, call `beacon.clearJournal()` before `replaceScope` (transition-journal).

### Contain failures with diagnostics

Use this to tell a configuration bug from a runtime failure, and to send what Beacon does to telemetry.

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

Only two kinds of failure throw, always as a `BeaconError` with a `code`:

- Misconfiguration, `INVALID_CONFIGURATION`: an unknown route name, a bad timeout, or a hook outside its `BeaconProvider`.
- Use after dispose, `DISPOSED`.

Everything else is a status: a check outcome, a command outcome, or `error: { code, message }` in state.

The events include these, and others:

- `check-started`
- `read-failed`
- `route-failed`
- `command-settled`
- `late-callback`

Rules for diagnostics:

- `beacon.diagnostics.get()` is `{ status, session, counters }`. The counters are `lateCallbacks`, `listenerErrors` and `cleanupErrors`.
- Events carry no URL or payload. The one exception is `cause`, the raw thrown value, which can hold a URL or an update provider's payload: drop it before telemetry.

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

Wrong:

```ts
import { beacon } from "src/beacon";

declare const showStatus: (status: string) => void;

export const stop = beacon.route("web").state.subscribe(() => {
  showStatus(beacon.route("web").state.get().observation.status);
});
```

Correct:

```ts
import { beacon } from "src/beacon";

declare const showStatus: (status: string) => void;

const show = () => {
  showStatus(beacon.route("web").state.get().observation.status);
};

show();

export const stop = beacon.route("web").state.subscribe(show);
```

A listener that only runs on change misses the state that existed when it subscribed. Read `get()` once after `subscribe`. Source: src/types/ObservableValue.ts.

### HIGH: Copying a snapshot into module state

Wrong:

```ts
import { beacon } from "src/beacon";

const { observation } = beacon.route("web").state.get();

export const hasUpdate = () => observation.status === "available";
```

Correct:

```ts
import { beacon } from "src/beacon";

export const hasUpdate = () =>
  beacon.route("web").state.get().observation.status === "available";
```

The module-level copy is frozen at the moment it ran, and it is `unknown` before the first check. Read `get()` where you need it, or subscribe. Source: src/types/ObservableValue.ts.

### HIGH: Treating a succeeded check as "up to date"

Wrong:

```ts
import { beacon } from "src/beacon";

export const checkNow = async () => {
  const report = await beacon.check({ reason: "manual" });

  return report.routes.web.status === "succeeded"
    ? "You are on the latest version."
    : "Could not check.";
};
```

Correct:

```ts
import type { Observation, RouteBody } from "@priemskiyyy/beacon";
import { beacon } from "src/beacon";

const messages = {
  none: "You are on the latest version.",
  available: "An update is ready.",
  inconclusive: "Cannot tell right now.",
  unknown: "Cannot tell right now.",
} satisfies Record<Observation<string, RouteBody>["status"], string>;

export const checkNow = async () => {
  await beacon.check({ reason: "manual" });

  return messages[beacon.route("web").state.get().observation.status];
};
```

`succeeded` only means the authority answered. Only `none` says nothing is on offer, and `inconclusive` must never show "You are on the latest version". Source: docs/routes.md#checking.

### HIGH: Wrapping `check()` in a try block for failures

Wrong:

```ts
import { beacon } from "src/beacon";

export const checkNow = async () => {
  try {
    await beacon.check({ reason: "manual" });

    return "Checked.";
  } catch {
    return "Could not reach the release server.";
  }
};
```

Correct:

```ts
import type { CheckOutcome } from "@priemskiyyy/beacon";
import { beacon } from "src/beacon";

const messages = {
  succeeded: "Checked.",
  failed: "Could not reach the release server.",
  cancelled: "Stopped waiting for the check.",
  superseded: "The check was interrupted.",
} satisfies Record<CheckOutcome["status"], string>;

export const checkNow = async () => {
  const report = await beacon.check({ reason: "manual" });

  return messages[report.routes.web.status];
};
```

`check()` and every command resolve: a network failure is `{ status: "failed", error }` in the report, so the `catch` never runs for a failed read. Source: docs/sessions.md#what-throws.

### HIGH: Disposing on unmount or after one use

Wrong:

```ts
import { beacon } from "src/beacon";

export const leaveUpdatesScreen = () => {
  beacon.dispose();
};
```

Correct:

```ts
import { beacon } from "src/beacon";

const stop = beacon.start();

export const leaveUpdatesScreen = () => {
  stop();
};
```

`dispose()` is final: a later `start()` throws `DISPOSED`, so Strict Mode remounts and route changes break the Beacon. Stop the session instead (`BeaconProvider` does), and dispose only when the application ends. Source: docs/sessions.md#dispose.

### MEDIUM: Calling `route.native` methods directly

`route.native.get()` is the update provider's handle of the open session, or `null` while none is open. Calling it bypasses admission, participants and the journal. Use the route's commands instead (route-commands). Source: src/types/RouteHandle.ts.

### MEDIUM: Forwarding `event.cause` to telemetry

The `cause` of these events is the raw thrown value and can contain a URL or an update provider's payload:

- `read-failed`
- `route-failed`
- `running-failed`
- `policy-failed`
- `journal-failed`
- `command-settled` for a command that failed

Forward `type`, `route`, `reason` and the counters only. Source: docs/troubleshooting.md#diagnostics.

## Completion

- Search the app for `.start()` and `.dispose()` on the Beacon. Expect one `start()` (or none when `BeaconProvider` owns the session) and `dispose()` only in application shutdown. If there are more, keep one owner and replace the others with the session's stop.
- Search for `setInterval` near `get()`. Expect none. If a timer reads state, subscribe instead and schedule checks with `checkOn` (check-triggers).
- Open every `subscribe` call. Each listener also runs once right after subscribing; if one does not, call it once yourself.
- Make the source fail (for example, block the manifest URL) and run a check. The UI must not say "up to date"; if it does, derive the text from the observation's status and reason, not from the check outcome.
- Sign out, or switch accounts, with the journal on. Expect `clearJournal()` before `replaceScope`. The replacement must answer `replaced`. If it answers `blocked`, finish or acknowledge the operation on the route it names first.
