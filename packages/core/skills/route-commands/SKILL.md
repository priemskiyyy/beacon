---
name: route-commands
description: "Use when acting on a Beacon (@priemskiyyy/beacon) offer: calling a route's typed command methods (reload, download, activate, update, restart, openStore) with { offer } or { prepared }, handling all seven CommandOutcome statuses (accepted, blocked, stale, unsupported, cancelled, failed, indeterminate), reading capabilities (impacts, binding), registering disruption participants that guard unsaved work with beacon.disruptions.register, aborting with a signal, and route.acknowledge() after a reload that left the operation indeterminate. Covers retry loops, queuing blocked commands, copied references and treating accepted as installed."
metadata:
  purpose: "Teach the command contract of a Beacon route: typed references, closed outcomes, one operation per route, participants that reserve before a disruptive command, and acknowledging what a realm-replacing command left unresolved."
  type: core
  library: "@priemskiyyy/beacon"
  library_version: "0.1.0"
sources:
  - src/types/CommandOutcome.ts
  - src/types/DisruptionParticipant.ts
  - src/types/RouteHandle.ts
  - priemskiyyy/beacon:docs/commands.md
  - priemskiyyy/beacon:docs/disruptions.md
requires:
  - beacon-runtime
---

# Run route commands

This skill builds on beacon-runtime. A route has one method per command its mechanism or driver declares; there is no universal `install` or `apply`. A command never rejects, never queues, and promises no more than its receipt.

## Setup

```ts
import { beacon } from "src/beacon";

export const reloadIntoUpdate = async () => {
  const web = beacon.route("web");
  const { observation } = web.state.get();

  if (observation.status !== "available") {
    return null;
  }

  return web.reload({ offer: observation.offer });
};
```

The argument comes from the reference the command declares:

| Reference        | Call takes                                       |
| ---------------- | ------------------------------------------------ |
| `offer`          | `{ offer }`: this route's current offer          |
| `prepared`       | `{ prepared }`: what the provider reported ready |
| `optional-offer` | an optional `{ offer }`                          |
| `none`           | an optional input                                |

Every call may add the command's own parameters and a `signal`. Pass the offer or prepared value as the state gave it (`{ offer: observation.offer }` or its `.ref`). Beacon believes only references it minted: a copy, a forged one, one of another route or one a newer check replaced with another release settles as `stale` before anything is reserved, and the types already refuse another route's offer or a prepared target where an offer is asked.

## Core Patterns

### Handle every outcome exhaustively

```ts
import type { CommandOutcome } from "@priemskiyyy/beacon";
import type { BrowserReloadReceipt } from "@priemskiyyy/beacon-browser";

const assertNever = (outcome: { status: never }): never => {
  throw new Error(`Unhandled outcome: ${JSON.stringify(outcome)}`);
};

export const explain = (outcome: CommandOutcome<BrowserReloadReceipt>) => {
  if (outcome.status === "accepted") {
    return "Reloading.";
  }

  if (outcome.status === "blocked") {
    return `Not now: ${outcome.reasons.map(({ code }) => code).join(", ")}.`;
  }

  if (outcome.status === "stale") {
    return `That update changed (${outcome.reason}). Check again.`;
  }

  if (outcome.status === "unsupported") {
    return `This device cannot do that (${outcome.reason}).`;
  }

  if (outcome.status === "cancelled") {
    return `Stopped at ${outcome.stage}.`;
  }

  if (outcome.status === "failed") {
    return `It failed (${outcome.error.code}).`;
  }

  if (outcome.status === "indeterminate") {
    return `It may have started (${outcome.reason}).`;
  }

  return assertNever(outcome);
};
```

| Status          | Do                                                                                                           |
| --------------- | ------------------------------------------------------------------------------------------------------------ |
| `accepted`      | say what the receipt's `kind` says, no more; read state again for what was prepared                          |
| `blocked`       | show the reasons' codes; keep the offer and call again when it clears; never loop                            |
| `stale`         | `foreign`, `replaced`, `expired` or `provider-changed`: check again and use the new offer                    |
| `unsupported`   | hide the action (`no-document`, `updates-disabled`, ...)                                                     |
| `cancelled`     | this call never reached the provider; at `joined` you only stopped waiting for a shared command that goes on |
| `failed`        | nothing took effect; branch on `error.code` (`COMMAND_FAILED`, `JOURNAL_FAILED`, `NOT_STARTED`, ...)         |
| `indeterminate` | it may have taken effect: read the route state, then acknowledge; never retry blindly                        |

### Chain an offer into a prepared target

Providers that download before they apply take the offer first and the prepared target second, and the prepared target only exists once the provider reports it:

| Adapter                | Sequence                                                                   |
| ---------------------- | -------------------------------------------------------------------------- |
| Expo, CodePush         | `download({ offer })`, then `reload({ prepared })`                         |
| Google Play            | `download({ offer })` then `restart({ prepared })`, or `update({ offer })` |
| Service worker         | `activate({ offer })`, then `reload({ prepared })`                         |
| Browser                | `reload({ offer })`                                                        |
| App Store, `playStore` | `openStore()` with or without an offer                                     |

An accepted `download` is not an install: wait for `state.prepared.status === "ready"` and pass `prepared.value`. The Expo adapter wraps the pair as `applyUpdate(route)` (expo-updates skill).

### Read what a command declares before offering it

```ts
import { beacon } from "src/beacon";

const { impacts, binding, reference } = beacon.route("web").capabilities.reload;

export const warnsAboutReload =
  impacts.includes("document-replacement") && reference === "offer";

console.info(binding);
```

Impacts are `document-replacement`, `javascript-restart`, `native-update-flow`, `worker-takeover`, `external-handoff` and `may-activate-on-next-start`. Bindings say how tightly the command follows what the user saw: `unpinned-navigation` (the browser loads whatever is deployed), `provider-current`, `exact-instance`, `store-destination`.

### Guard unsaved work with a participant

```ts
import type { DisruptionParticipant } from "@priemskiyyy/beacon";
import { beacon } from "src/beacon";

type Drafts = {
  hasUnsavedEdits(): boolean;
  closeAdmission(): () => void;
  save(signal: AbortSignal): Promise<boolean>;
};

const draftParticipant = (drafts: Drafts): DisruptionParticipant => ({
  name: "drafts",
  reserve: () => {
    const reopen = drafts.closeAdmission();

    return {
      status: "reserved",
      settle: async ({ signal }) =>
        !drafts.hasUnsavedEdits() || (await drafts.save(signal))
          ? { status: "ready" }
          : { status: "blocked", code: "draft-not-saved" },
      resume: reopen,
    };
  },
});

export const guardDrafts = (drafts: Drafts) =>
  beacon.disruptions.register(draftParticipant(drafts));
```

`register` answers an unregister function. Before a disruptive command Beacon runs, in order: admit (stale references refused, slots taken), reserve (every participant that cares, synchronously, in registration order), settle (all at once, each within `timeouts.settlement`, 10,000 ms by default; silence is never consent), journal, revalidate, dispatch, release.

- `impacts` is optional. Left out, the participant is asked before every impact that loses in-memory state, which excludes `may-activate-on-next-start`. An empty array throws `INVALID_CONFIGURATION`.
- `reserve` answers `{ status: "blocked", code }` to refuse, or `{ status: "reserved", settle?, resume? }`. A participant that throws or answers neither is `reservation-failed`.
- A participant that only answers "is there unsaved work?" is advisory; one that closes admission in `reserve` guarantees nothing new starts before dispatch.

Beacon's own block codes are `operation-in-progress`, `operation-indeterminate`, `safety-changed` (a participant registered or left while settling), `reservation-failed`, `settlement-timeout` and `settlement-failed`; every other code is a participant's, with `participant: { name }`.

### Share a route: one operation, one disruptive slot

One operation runs per route and one disruptive operation across all routes. An identical call joins the running one and settles with its outcome; a different call is `blocked` with `operation-in-progress`. Nothing is queued.

### Acknowledge what a reload left unresolved

A command whose impacts include `document-replacement` or `javascript-restart` leaves its route `indeterminate` with reason `dispatch-unconfirmed` after it is accepted, because the old realm may survive (a cancelled navigation, a reload that did not happen). Its reservations stay held and the next command is `blocked` with `operation-indeterminate`. When the application decides to keep running in this realm, call `route.acknowledge()`:

```ts
import { beacon } from "src/beacon";

export const continueHere = () => {
  const web = beacon.route("web");

  if (web.state.get().operation.state === "indeterminate") {
    web.acknowledge();
  }
};
```

`acknowledge()` releases the reservations and reopens the route; it claims nothing about what the provider did, and does nothing on a route with nothing unresolved.

### Abort a wait

`signal` before dispatch settles as `cancelled` (`before-dispatch`, `settling`, `journaling`): the provider is never asked, and a reservation already taken is released. After dispatch an abort settles as `indeterminate` with `aborted-after-dispatch`: an abort ends a wait and never proves the provider stopped.

## Common Mistakes

### CRITICAL: Treating `accepted` as installed

Wrong: `if (outcome.status === "accepted") showToast("Updated!")`. An accepted `reload` is `reload-requested`, an accepted Play `download` is `update-downloaded`, an accepted `openStore` is a handoff. Say what the receipt says; "updated" belongs to the journal's next-boot outcome (transition-journal). Source: docs/commands.md.

### HIGH: Retrying or queueing a blocked command

Wrong:

```ts
import { beacon } from "src/beacon";

const { observation } = beacon.route("web").state.get();

if (observation.status === "available") {
  let outcome = await beacon.route("web").reload({ offer: observation.offer });

  while (outcome.status === "blocked") {
    outcome = await beacon.route("web").reload({ offer: observation.offer });
  }
}
```

Correct: keep the offer, show the participant's code, and call again when the user saves (a participant's state change is your trigger). A blocked command is refused, never remembered or retried by Beacon, and the loop spins while the draft stays unsaved. If the offer expired meanwhile the call settles as `stale` with `expired`: check again. Source: docs/disruptions.md#blocked-and-deferred.

### HIGH: Retrying an `indeterminate` command

`indeterminate` means it may have taken effect. Calling again is `blocked` with `operation-indeterminate` anyway. Read the state and call `route.acknowledge()` once you decide to continue here. Source: docs/commands.md#sharing-a-route.

### HIGH: Storing an offer and acting on it later

An offer a later check replaced with another release settles as `stale` with `replaced` (the same release keeps its reference), and one whose evidence lapsed with `expired`. Read the observation from `state.get()` at the moment of the call. Source: docs/troubleshooting.md#a-command-settles-as-stale.

### HIGH: Passing the offer where `prepared` is asked

`reload({ offer })` on an Expo or service-worker route does not compile, and building a prepared value by hand is refused as stale. Wait for `state.prepared.status === "ready"` and pass `{ prepared: prepared.value }`. Source: docs/commands.md#offers-and-prepared-references.

### MEDIUM: Unregistering the participant when the view unmounts mid-command

The reservation is released when the command ends, not when a component does. A participant that unregisters during settlement changes the safety context and blocks the command with `safety-changed`. Source: docs/disruptions.md#register-a-participant.

### MEDIUM: `impacts: []` to mean "ask me about everything"

An empty list throws `INVALID_CONFIGURATION` at registration. Omit `impacts` for the default set. Source: docs/disruptions.md#register-a-participant.

### MEDIUM: Calling the provider SDK directly

`route.native.get()` or the SDK itself skips admission, participants and the journal, so nothing guards unsaved work and the journal never learns about the reload. Use the route's command. Source: src/types/RouteHandle.ts.

## Completion

- Every command result goes through early returns that end in `assertNever`.
- No loop retries `blocked` or `indeterminate`; the UI keeps the offer and explains the code.
- Forms, uploads and editors that must not be lost register a participant, ideally one that closes admission.
- Every path that keeps running after an accepted realm-replacing command calls `route.acknowledge()`.
