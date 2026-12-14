---
name: route-commands
description: "Use when installing or applying an update from a route (reload, download, activate, update, restart, open the store), telling the user what a command did, protecting unsaved work from a reload, or recovering when a reload may not have happened, with @priemskiyyy/beacon. Not for running checks or reading route state (beacon-runtime), or declaring routes (declare-beacon)."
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

# Act on a route

This skill builds on beacon-runtime. A route has one method per command its mechanism or driver declares; there is no universal `install` or `apply`. A command never rejects, never queues, and promises no more than its receipt.

## Rules

- Pass the offer or prepared target exactly as the route state gives it, read at the moment of the call ("Call a command with the reference from state").
- Handle all seven outcomes with early returns that end in `assertNever` ("Handle every outcome exhaustively").
- Say only what the receipt says: `accepted` is never "installed" ("Handle every outcome exhaustively").
- Never retry or queue a blocked or indeterminate command ("Explain why a command is blocked").
- Register a participant for work a reload must not lose ("Guard unsaved work with a participant").
- Call `route.acknowledge()` when the application keeps running after a reload ("Acknowledge what a reload left unresolved").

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

## Core Patterns

### Call a command with the reference from state

Use this for every command call: the argument comes from the reference the command declares.

| Reference        | Call takes                                              |
| ---------------- | ------------------------------------------------------- |
| `offer`          | `{ offer }`: this route's current offer                 |
| `prepared`       | `{ prepared }`: what the update provider reported ready |
| `optional-offer` | an optional `{ offer }`                                 |
| `none`           | an optional input                                       |

- Every call may add the command's own parameters and a `signal`.
- Pass the offer or prepared value as the state gave it, such as `{ offer: observation.offer }` or its `.ref`.
- Beacon believes only references it minted. A copy, a forged one, another route's, or one a newer check replaced with another release settles as `stale` before anything is reserved.
- The types already refuse another route's offer, and a prepared target where an offer is asked.

### Handle every outcome exhaustively

Use this wherever a command's outcome reaches the user.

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

| Status          | Carries                                                                     | Do                                                                                                                             |
| --------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `accepted`      | a receipt                                                                   | Say what the receipt's `kind` says, no more. Read the state again for what was prepared.                                       |
| `blocked`       | reasons, each with a code                                                   | Show the codes. Keep the offer and call again when the block clears. Never loop.                                               |
| `stale`         | a reason: foreign, replaced, expired or provider-changed                    | Check again and use the new offer.                                                                                             |
| `unsupported`   | a reason, such as no-document or updates-disabled                           | Hide the action.                                                                                                               |
| `cancelled`     | the stage it stopped at                                                     | This call never reached the update provider. At the joined stage you only stopped waiting for a shared command, which goes on. |
| `failed`        | an error with a code, such as COMMAND_FAILED, JOURNAL_FAILED or NOT_STARTED | Nothing took effect. Branch on `error.code`.                                                                                   |
| `indeterminate` | a reason                                                                    | It may have taken effect. Read the route state, then acknowledge. Never retry blindly.                                         |

### Chain an offer into a prepared target

Use this for update providers that download or activate before they apply: they take the offer first and the prepared target second.

```ts
import type { Beacon } from "@priemskiyyy/beacon";
import type { serviceWorker } from "@priemskiyyy/beacon-service-worker";

declare const beacon: Beacon<{ worker: ReturnType<typeof serviceWorker> }>;

export const activateUpdate = () => {
  const worker = beacon.route("worker");
  const { observation } = worker.state.get();

  if (observation.status !== "available") {
    return null;
  }

  return worker.activate({ offer: observation.offer });
};

export const reloadIntoUpdate = () => {
  const worker = beacon.route("worker");
  const { prepared } = worker.state.get();

  if (prepared.status !== "ready") {
    return null;
  }

  return worker.reload({ prepared: prepared.value });
};
```

| Adapter                | First call            | Then                                                  |
| ---------------------- | --------------------- | ----------------------------------------------------- |
| Expo, CodePush         | `download({ offer })` | `reload({ prepared })`                                |
| Google Play            | `download({ offer })` | `restart({ prepared })`, or `update({ offer })` alone |
| Service worker         | `activate({ offer })` | `reload({ prepared })`                                |
| Browser                | `reload({ offer })`   | nothing                                               |
| App Store, `playStore` | `openStore()`         | nothing; it takes an offer or none                    |

- The prepared target only exists once the update provider reports it.
- An accepted `download` is not an install: wait for `state.prepared.status === "ready"` and pass `prepared.value`.
- The Expo adapter wraps the pair as `applyUpdate(route)` (expo-updates skill).

Read [capabilities](references/capabilities.md) when you warn the user before a command, or choose a command by its impacts or binding.

### Guard unsaved work with a participant

Use this for forms, uploads and editors whose work a reload must not lose.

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

`register` answers an unregister function. Before a disruptive command, Beacon runs these steps in order:

1. Admit: stale references are refused and slots are taken.
2. Reserve: every participant that cares, synchronously, in registration order.
3. Settle: all at once, each within `timeouts.settlement` (10,000 ms by default). Silence is never consent.
4. Journal.
5. Revalidate.
6. Dispatch.
7. Release.

- `impacts` is optional. Left out, the participant is asked before every impact that loses in-memory state, which excludes `may-activate-on-next-start`. An empty array throws `INVALID_CONFIGURATION`.
- `reserve` answers `{ status: "blocked", code }` to refuse, or `{ status: "reserved", settle?, resume? }`.
- A participant that throws, or answers neither, is `reservation-failed`.
- A participant that only answers "is there unsaved work?" is advisory. One that closes admission in `reserve` guarantees nothing new starts before dispatch.

### Explain why a command is blocked

Use this to show a blocked outcome to the user and decide when to call again.

```ts
import type { BlockReason } from "@priemskiyyy/beacon";

export const describeBlock = (reasons: BlockReason[]) =>
  reasons.map(({ code, participant }) =>
    participant === null ? `Beacon: ${code}` : `${participant.name}: ${code}`,
  );
```

| Beacon's own code         | Cause                                                                            |
| ------------------------- | -------------------------------------------------------------------------------- |
| `operation-in-progress`   | another command holds this route, or another route holds the one disruptive slot |
| `operation-indeterminate` | the last command may have taken effect and was not confirmed                     |
| `safety-changed`          | a participant registered or left while settling                                  |
| `reservation-failed`      | a participant threw, or answered neither, when asked to reserve                  |
| `settlement-timeout`      | a participant did not settle within `timeouts.settlement`                        |
| `settlement-failed`       | a participant failed while settling                                              |

- Every other code is a participant's, with `participant: { name }`.
- One operation runs per route, and one disruptive operation across all routes.
- An identical call joins the running one and settles with its outcome. A different call is `blocked` with `operation-in-progress`.
- Nothing is queued.

### Acknowledge what a reload left unresolved

Use this when the application decides to keep running in this realm after a command that should have replaced it.

```ts
import { beacon } from "src/beacon";

export const continueHere = () => {
  const web = beacon.route("web");

  if (web.state.get().operation.state === "indeterminate") {
    web.acknowledge();
  }
};
```

- After it is accepted, a command whose impacts include `document-replacement` or `javascript-restart` leaves its route indeterminate. The reason is `dispatch-unconfirmed`. The old realm may survive: a cancelled navigation, or a reload that did not happen.
- Its reservations stay held, and the next command is `blocked` with `operation-indeterminate`.
- `acknowledge()` releases the reservations and reopens the route. It claims nothing about what the update provider did.
- On a route with nothing unresolved, `acknowledge()` does nothing.

Read [aborting](references/aborting.md) when you pass a `signal` to a command, for example to stop waiting after a timeout.

## Common Mistakes

### CRITICAL: Treating `accepted` as installed

Wrong:

```ts
import type { CommandOutcome } from "@priemskiyyy/beacon";
import type { BrowserReloadReceipt } from "@priemskiyyy/beacon-browser";

declare const showToast: (text: string) => void;

export const announce = (outcome: CommandOutcome<BrowserReloadReceipt>) => {
  if (outcome.status === "accepted") {
    showToast("Updated!");
  }
};
```

Correct:

```ts
import type { CommandOutcome } from "@priemskiyyy/beacon";
import type { BrowserReloadReceipt } from "@priemskiyyy/beacon-browser";

declare const showToast: (text: string) => void;

export const announce = (outcome: CommandOutcome<BrowserReloadReceipt>) => {
  if (outcome.status === "accepted") {
    showToast(`Reload requested (${outcome.receipt.kind}).`);
  }
};
```

An accepted `reload` is `reload-requested`. An accepted Play `download` is `update-downloaded`, and an accepted `openStore` is a handoff. Say what the receipt says; "updated" belongs to the journal's next-boot outcome (transition-journal). Source: docs/commands.md.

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

Correct:

```ts
import { beacon } from "src/beacon";

declare const showBlocked: (codes: string[]) => void;

export const reloadIntoUpdate = async () => {
  const { observation } = beacon.route("web").state.get();

  if (observation.status !== "available") {
    return null;
  }

  const outcome = await beacon
    .route("web")
    .reload({ offer: observation.offer });

  if (outcome.status === "blocked") {
    showBlocked(outcome.reasons.map(({ code }) => code));
  }

  return outcome;
};
```

Beacon refuses a blocked command and never remembers or retries it, so the loop spins while the draft stays unsaved. Keep the offer, show the participant's code, and call again when the user saves, because that state change is your trigger; an offer that expired meanwhile settles as `stale` with `expired`, so check again. Source: docs/disruptions.md#blocked-and-deferred.

### HIGH: Retrying an `indeterminate` command

Wrong:

```ts
import type { CommandOutcome } from "@priemskiyyy/beacon";
import type { BrowserReloadReceipt } from "@priemskiyyy/beacon-browser";
import { beacon } from "src/beacon";

export const afterReload = (outcome: CommandOutcome<BrowserReloadReceipt>) => {
  const { observation } = beacon.route("web").state.get();

  if (
    outcome.status === "indeterminate" &&
    observation.status === "available"
  ) {
    return beacon.route("web").reload({ offer: observation.offer });
  }

  return null;
};
```

Correct:

```ts
import { beacon } from "src/beacon";

export const continueHere = () => {
  const web = beacon.route("web");

  if (web.state.get().operation.state === "indeterminate") {
    web.acknowledge();
  }
};
```

`indeterminate` means the command may have taken effect, and calling again is `blocked` with `operation-indeterminate` anyway. Read the state, and call `route.acknowledge()` once you decide to continue here. Source: docs/commands.md#sharing-a-route.

### HIGH: Storing an offer and acting on it later

Wrong:

```ts
import { beacon } from "src/beacon";

const { observation } = beacon.route("web").state.get();
const savedOffer =
  observation.status === "available" ? observation.offer : null;

export const reloadLater = () =>
  savedOffer === null
    ? null
    : beacon.route("web").reload({ offer: savedOffer });
```

Correct:

```ts
import { beacon } from "src/beacon";

export const reloadLater = () => {
  const { observation } = beacon.route("web").state.get();

  if (observation.status !== "available") {
    return null;
  }

  return beacon.route("web").reload({ offer: observation.offer });
};
```

An offer that a later check replaced with another release settles as `stale` with `replaced` (the same release keeps its reference), and one whose evidence lapsed settles with `expired`. Read the observation from `state.get()` at the moment of the call. Source: docs/troubleshooting.md#a-command-settles-as-stale.

### HIGH: Passing the offer where `prepared` is asked

Wrong:

```ts
import type { Beacon } from "@priemskiyyy/beacon";
import type { serviceWorker } from "@priemskiyyy/beacon-service-worker";

declare const beacon: Beacon<{ worker: ReturnType<typeof serviceWorker> }>;

export const reloadIntoUpdate = () => {
  const worker = beacon.route("worker");
  const { observation } = worker.state.get();

  if (observation.status !== "available") {
    return null;
  }

  return worker.reload({
    prepared: {
      kind: "prepared",
      route: "worker",
      id: observation.offer.ref.id,
    },
  });
};
```

Correct:

```ts
import type { Beacon } from "@priemskiyyy/beacon";
import type { serviceWorker } from "@priemskiyyy/beacon-service-worker";

declare const beacon: Beacon<{ worker: ReturnType<typeof serviceWorker> }>;

export const reloadIntoUpdate = () => {
  const worker = beacon.route("worker");
  const { prepared } = worker.state.get();

  if (prepared.status !== "ready") {
    return null;
  }

  return worker.reload({ prepared: prepared.value });
};
```

`reload({ offer })` on an Expo or service-worker route does not compile, and building a prepared value by hand, as above, is refused as stale. Wait for `state.prepared.status === "ready"` and pass `{ prepared: prepared.value }`. Source: docs/commands.md#offers-and-prepared-references.

### MEDIUM: Unregistering the participant when the view unmounts mid-command

The reservation is released when the command ends, not when a component does. A participant that unregisters during settlement changes the safety context and blocks the command with `safety-changed`. Source: docs/disruptions.md#register-a-participant.

### MEDIUM: `impacts: []` to mean "ask me about everything"

An empty list throws `INVALID_CONFIGURATION` at registration. Omit `impacts` for the default set. Source: docs/disruptions.md#register-a-participant.

### MEDIUM: Calling the update provider's SDK directly

`route.native.get()` or the SDK itself skips admission, participants and the journal, so nothing guards unsaved work and the journal never learns about the reload. Use the route's command. Source: src/types/RouteHandle.ts.

## Completion

- Remove one branch from a command's outcome handling and run `tsc`. Expect an error at `assertNever`; if none appears, rewrite the handling as early returns that end in `assertNever(outcome)`.
- Search for `while` and for retry helpers around command calls. Expect none for `blocked` or `indeterminate`; if you find one, keep the offer, explain the code, and call again on the user's next action.
- List the forms, uploads and editors that must not be lost. Each one must register a participant, ideally one that closes admission; add one where it is missing.
- Find every path that keeps running after an accepted command that replaces the page or restarts JavaScript. Each must call `route.acknowledge()`; if one does not, the next command stays blocked with `operation-indeterminate`.
