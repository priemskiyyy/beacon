---
description: "Construct, start, stop and dispose a Beacon, what a session owns, what each status does to checks and commands, and how to read diagnostics."
---

# Sessions

A Beacon has a lifetime with four statuses. Almost everything it does happens inside a session, and nothing starts until you open one.

```text
idle --start()--> running --stop()--> stopped --start()--> running ...
                     |                   |
                     +---- dispose() ----+----> disposed (for good)
```

`beacon.status.get()` says which: `{ state: "idle" }`, `{ state: "running", session }` with the session number, `{ state: "stopped" }` or `{ state: "disposed" }`. It says nothing about any release.

## Inert until started

Constructing, reading and subscribing start nothing. No timer is armed, no clock is read, no reader is called and no platform is touched.

| You do                                | What happens                                                                         |
| ------------------------------------- | ------------------------------------------------------------------------------------ |
| `new Beacon(options)`                 | options are read once; nothing else                                                  |
| `beacon.route("web")`                 | the stable handle; passive                                                           |
| `state.get()`, `state.subscribe(...)` | reads the snapshot; a subscription never calls back at once and never starts a check |
| `state.getInitial()`                  | the snapshot before anything happened, which is what a server renders                |
| `beacon.check()` before `start()`     | settles as `failed` with `NOT_STARTED`; nothing is asked                             |

Every observable has `get`, `getInitial` and `subscribe`. `get` keeps its identity until something meaningful changes, and a listener is told after every store of the change is installed. A listener that throws is reported to the host's error handling, outside the current delivery, and the others still run.

## Start

```ts
const stop = beacon.start();
```

`start()` opens the observation session. It answers a stop function. Starting again while a session is open answers the same stop and opens nothing more. The stop ends the session `replaceScope()` restarted for its start, and never one that a separate, later `start()` opened.

What a new session does:

1. Publishes `running` with the session number.
2. Reads every configured running fact, once.
3. Opens each route: a mechanism's `open()`, or a driver's `open()` followed by its `reconcile`, which reads the provider's current local state again.
4. Arms the expiry of a document held from before, or expires it if its time passed.
5. If the journal is on, reads its record and reconciles it with what runs. See [journal](journal.md).

It fetches nothing. Checks are yours to make. A route whose mechanism or driver fails to open reports `route-failed` in the diagnostics, with what it threw as the event's `cause`, and leaves the other routes usable. A driver that names an `exclusive` native manager fails to open when another session holds it: the `route-failed` event says so at `start()`, and the route's first check says `DRIVER_FAILED` with the same message.

## Stop

```ts
beacon.stop();
```

Callbacks fall silent and owned timers stop. Every `route.native` becomes `null`. It does not undo native side effects: a download that was started keeps going. The observations, the evidence and the last snapshots stay readable, and evidence does not expire while no session runs. When a session opens again, whatever passed expires at once.

An answer that arrives after `stop()`, or a journal storage answer that arrives after its deadline, changes nothing and is counted as a late callback. A check that was under way settles as `superseded`. The one timer `stop()` leaves is the deadline of a journal storage call that has not answered, which ends at its deadline or at `dispose()`.

While stopped, a command settles as `failed` with `NOT_STARTED`, and it asks no provider. A stopped Beacon can start again. Every start is a new session with a new number, and it reads the running facts again.

## Dispose

```ts
beacon.dispose();
```

Ends the Beacon for good. The session stops, reservations are released, and the last snapshots stay readable and stable. It is idempotent. Afterwards:

| Call                         | Result                                 |
| ---------------------------- | -------------------------------------- |
| `start()`, `replaceScope()`  | throw a `BeaconError` with `DISPOSED`  |
| `check()`, a command         | settle as `failed` with `DISPOSED`     |
| `reportReady()`              | throws a `BeaconError` with `DISPOSED` |
| `clearJournal()`             | still erases the stored record         |
| `route(name)`, `state.get()` | work, and read the final snapshot      |

Dispose only when the application ends. A provider operation that continues after disposal leaves its outcome unknown, never cancelled.

## What throws

Beacon never throws into the host from a callback. Only misconfiguration and use after disposal throw, and always a `BeaconError` with a code to branch on.

| Code                    | When                                                                                                    |
| ----------------------- | ------------------------------------------------------------------------------------------------------- |
| `INVALID_CONFIGURATION` | a route name that was never defined, an unusable timeout or journal option, a hook outside its provider |
| `DISPOSED`              | `start()`, `replaceScope()` or `reportReady()` after `dispose()`                                        |

Everything else is a status: an outcome, a check that `failed`, an error in state.

## The framework providers

`<BeaconProvider beacon={beacon}>` calls `beacon.start()` when it mounts, before a child's mount effect runs (in React, before a child's `useEffect`, not its `useLayoutEffect`), and returns the stop as the cleanup, so it holds the session while mounted and a check in a child's mount effect finds it running. It never disposes the Beacon and checks nothing, and `start={false}` leaves the session to you. Under React's Strict Mode the effect runs, cleans up and runs again, which leaves one session open and no check or command made. The Vue, Solid and Svelte providers do the same in their own lifecycle. See [React](react.md), [Vue](vue.md), [Solid](solid.md) and [Svelte](svelte.md).

## Timeouts

`timeouts` bounds four things, each 10,000 milliseconds by default.

| Option       | Bounds                                                                               |
| ------------ | ------------------------------------------------------------------------------------ |
| `running`    | how long a running reader may take before its fact is `failed`                       |
| `check`      | how long a source or a provider may take before the read fails with `SOURCE_TIMEOUT` |
| `settlement` | how long a participant may take to settle before a command                           |
| `journal`    | how long one call to the journal's storage may take before it counts as failed       |

A value that is not a positive whole number of milliseconds throws `INVALID_CONFIGURATION` when the Beacon is made.

## Diagnostics

`beacon.diagnostics` is a passive view for logs and devtools. Observing it starts nothing.

```ts
const { status, session, counters } = beacon.diagnostics.get();

console.info(status, session, counters.lateCallbacks);

const stop = beacon.diagnostics.events.subscribe((event) => {
  if (event.type === "late-callback") {
    console.debug(event.route, event.reason);
  }
});

stop();
```

The snapshot has the status, the number of the open session or `null`, and three counters kept whether or not anyone listens: `lateCallbacks`, `listenerErrors` and `cleanupErrors`.

Events never replay, and one is built only while someone listens. An event has a `type`, a `timestamp` on the Beacon clock, and the `session`, `route`, `command`, `attempt`, `operation`, `reason` and `cause` that apply, each `null` otherwise. It names things by number and name and a short reason code, never a URL, a manifest, a release note, a credential or a provider payload. The one exception is `cause`, on the events that report a failure: the raw value that was thrown, in the event alone and never in a snapshot or an outcome. A listener that forwards events to telemetry must drop it.

### Advanced: the event types

A listener hears `session-stopped` after the session's own cleanups ran: a provider's handle is released and its native claim is let go. A listener that restarts the session or disposes the Beacon on that event finds nothing of the old session held.

It hears of `route-failed`, `policy-failed` and a journal write that failed once the whole change is made: every route has the answer that one of them could not read. A listener that replaces the scope on such an event leaves nothing of the last scope in the next one.

Twenty-two types name what Beacon did, in seven groups.

| Group     | Types                                                                                             |
| --------- | ------------------------------------------------------------------------------------------------- |
| session   | `session-started`, `session-stopped`, `disposed`                                                  |
| running   | `running-read`, `running-failed`                                                                  |
| checks    | `check-started`, `read-started`, `read-accepted`, `read-renewed`, `read-failed`, `read-abandoned` |
| failures  | `route-failed`, `policy-failed`, `journal-failed`, `journal-ignored`                              |
| journal   | `journal-read`, `ready-reported`                                                                  |
| commands  | `command-admitted`, `command-settled`                                                             |
| contained | `late-callback`, `listener-error`, `cleanup-error`                                                |

Event names describe observed facts. An accepted store handoff is never called an installation.
