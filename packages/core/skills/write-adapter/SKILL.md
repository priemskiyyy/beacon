---
name: write-adapter
description: 'Use when connecting a provider Beacon (@priemskiyyy/beacon) has no package for: a release source over your own API with createReleaseSource, an update mechanism with createUpdateMechanism for a feed route, a release driver with createReleaseDriver for a provider that checks, prepares and acts itself (open, check, reconcile, emit, exclusive, prepares), a running reader, ProviderResult receipts, imports from @priemskiyyy/beacon/adapter, and the conformance suites testReleaseSource, testUpdateMechanism, testReleaseDriver, testRunningReader, testJournalStorage and testVersionStrategy from @priemskiyyy/beacon/testing. Covers configuring the SDK in the factory, unannotated run results, emitting ready on a returned command and known identities of "undefined".'
metadata:
  purpose: "Teach the three adapter shapes and the rules that keep them honest: cold factories over a borrowed SDK, receipts that claim no more than the provider gave, unknown for missing data, and conformance suites that prove the contract."
  type: core
  library: "@priemskiyyy/beacon"
  library_version: "0.1.0"
sources:
  - src/adapter.ts
  - src/testing.ts
  - priemskiyyy/beacon:docs/custom-adapters.md
  - priemskiyyy/beacon:CONTRIBUTING.md
requires:
  - declare-beacon
---

# Write an adapter

This skill builds on declare-beacon. An adapter maps one provider onto observations, prepared targets and command results, and nothing more. The shape follows who owns the question:

| You have                                             | Factory                 | Gives                                      |
| ---------------------------------------------------- | ----------------------- | ------------------------------------------ |
| an authority you read, such as your own release API  | `createReleaseSource`   | a source for `targetRoute` or `newerRoute` |
| a platform action for offers another source produces | `createUpdateMechanism` | the commands of a feed route               |
| a provider that checks, prepares and acts on its own | `createReleaseDriver`   | a whole route                              |

Authors import the factories, `ProviderResult`, `CommandMap`, `SourceRead`, `parseUtcTimestamp` and the domain constants from `@priemskiyyy/beacon/adapter`; shared types (`BeaconError`, `Release`, `ReleaseIdentity`, `RouteBody`, ...) stay in `@priemskiyyy/beacon`. Shipped code never imports `/mock` or `/testing`.

## Setup

A mechanism names the running subject its commands replace (`web`, `native`, `bundle`) and looks its host up lazily in `open`:

```ts
// src/relaunch.ts
import { createUpdateMechanism } from "@priemskiyyy/beacon/adapter";
import type { ProviderResult } from "@priemskiyyy/beacon/adapter";

export type Launcher = { relaunch(): void };

export type RelaunchReceipt = { kind: "relaunch-requested" };

export const relaunch = (getLauncher: () => Launcher | null) =>
  createUpdateMechanism({
    name: "relaunch",
    subject: "bundle",
    open: () => ({ native: { launcher: getLauncher() } }),
    commands: {
      relaunch: {
        reference: "offer",
        impacts: ["javascript-restart"],
        binding: "provider-current",
        run: async ({
          native,
          signal,
        }): Promise<ProviderResult<RelaunchReceipt>> => {
          if (native.launcher === null) {
            return { status: "unsupported", reason: "no-launcher" };
          }

          if (signal.aborted) {
            return { status: "cancelled", stage: "session-ended" };
          }

          native.launcher.relaunch();

          return {
            status: "accepted",
            receipt: { kind: "relaunch-requested" },
          };
        },
      },
    },
  });
```

A route built with it gets `route.relaunch({ offer })` and receipts typed `RelaunchReceipt`. Each command declares `reference` (`offer`, `prepared`, `optional-offer`, `none`), `impacts`, `binding` and `run`. `run` answers a `ProviderResult`: `accepted` with a receipt, `stale`, `unsupported`, `cancelled`, `failed` or `indeterminate`; a `run` that throws becomes `failed` with `COMMAND_FAILED`.

## Core Patterns

### Follow the rules that are easiest to break

- The factory is cold: nothing is read, subscribed or registered until a session opens, and a host without the provider is inert, not an error.
- Take the SDK the application configured, typed structurally; the package imports no SDK, no `react-native`, no test runner.
- Remove only the listeners you added.
- Never claim more than the provider gave: a receipt names what was accepted, never a bare "updated".
- A native handle is an object; `null` means "not open".
- Never throw into the host from a callback.
- Check `signal.aborted` after the last `await`, right before an irreversible dispatch, and answer `cancelled` with stage `session-ended`.
- Missing provider data (`null`, `undefined`, `""`, `"unknown"`) becomes an unknown identity with a reason, or an `unknown` observation.
- Command names `state`, `native`, `capabilities`, `check`, `acknowledge` and parameter names `offer`, `prepared`, `signal` are refused by the types.

### Write a driver for a provider that owns the check

```ts
// src/otaDriver.ts
import type { RouteBody } from "@priemskiyyy/beacon";
import { createReleaseDriver } from "@priemskiyyy/beacon/adapter";
import type { CommandMap, ProviderResult } from "@priemskiyyy/beacon/adapter";

type OtaSdk = {
  latest(): Promise<{ id: string } | null>;
  download(id: string): Promise<void>;
  onDownloaded(listener: (id: string) => void): () => void;
  restart(): Promise<void>;
};

type OtaNative = { sdk: OtaSdk };

const commands = {
  download: {
    reference: "offer",
    impacts: ["may-activate-on-next-start"],
    binding: "provider-current",
    run: async ({
      native,
      offer,
    }): Promise<ProviderResult<{ kind: "download-finished" }>> => {
      const { identity } = offer.release;

      if (identity.status !== "known") {
        return { status: "stale" };
      }

      await native.sdk.download(identity.value);

      return { status: "accepted", receipt: { kind: "download-finished" } };
    },
  },
  restart: {
    reference: "prepared",
    impacts: ["javascript-restart"],
    binding: "provider-current",
    run: async ({
      native,
    }): Promise<ProviderResult<{ kind: "restart-requested" }>> => {
      await native.sdk.restart();

      return { status: "accepted", receipt: { kind: "restart-requested" } };
    },
  },
} satisfies CommandMap<OtaNative, RouteBody, RouteBody>;

const release = (id: string): RouteBody["release"] => ({
  identity: {
    status: "known",
    authority: "ota-sdk",
    domain: "bundle",
    value: id,
  },
});

export const otaDriver = (sdk: OtaSdk) =>
  createReleaseDriver<OtaNative, RouteBody, RouteBody, typeof commands>({
    name: "ota-sdk",
    subject: "bundle",
    prepares: true,
    exclusive: sdk,
    open: ({ emit }) => {
      const stop = sdk.onDownloaded((id) => {
        emit.prepared({ status: "ready", value: { release: release(id) } });
      });

      return {
        native: { sdk },
        check: async () => {
          const latest = await sdk.latest();

          return latest === null
            ? { status: "none", reason: "no-decision", detail: "up-to-date" }
            : { status: "available", offer: { release: release(latest.id) } };
        },
        dispose: stop,
      };
    },
    commands,
  });
```

- `prepares` says whether the provider can report a prepared target; one that can starts at `unknown`, one that cannot is `not-applicable`.
- `exclusive` names the native manager one session must own; a second session's route says `DRIVER_FAILED` instead of racing.
- `open({ scope, running, emit })` returns `native`, `check`, optional `reconcile` (reads local state once as a session opens) and optional `dispose`.
- `check({ signal })` answers `unknown`, `none` or `available`; Beacon attaches evidence and mints references, and a driver never reports `inconclusive`.
- `emit.observation(draft)`, `emit.prepared({ status: "ready", value } | { status: "none" })` and `emit.progress(fraction | null)` report between checks; calls after the session ended are counted and dropped.
- `running` optionally supplies the reader for the driver's subject; the application's own reader always wins.

### Write a source and a reader

A source is `createReleaseSource({ name, read })` (declare-beacon); `read({ scope, signal, attempt, clock })` validates and answers `{ document, expiresAt?, revision?, digest?, issuer? }` or rejects. Date answers with `clock.now()`, never the host clock. A running reader is a function of `{ scope }` answering `{ identity, label, raw }`.

### Prove it with the conformance suites

Call the suites at the top level of `src/conformance.test.ts`; they need `vitest`.

```ts
import { createReleaseSource } from "@priemskiyyy/beacon/adapter";
import {
  testReleaseSource,
  testRunningReader,
  testUpdateMechanism,
} from "@priemskiyyy/beacon/testing";
import { relaunch } from "src/relaunch";

testUpdateMechanism({
  name: "relaunch",
  create: () => ({ mechanism: relaunch(() => ({ relaunch: () => {} })) }),
});

testReleaseSource({
  name: "release-api",
  create: () => {
    let reads = 0;

    return {
      source: createReleaseSource({
        name: "release-api",
        read: async ({ clock }) => {
          reads += 1;

          return {
            document: { kind: "none" as const, reason: "up-to-date" },
            expiresAt: clock.now() + 60_000,
          };
        },
      }),
      reads: () => reads,
    };
  },
});

testRunningReader({
  name: "build constant",
  create: () => ({
    reader: ({ scope }) => ({
      identity: {
        status: "known",
        authority: scope.application,
        domain: "web-artifact",
        value: "build-a",
      },
      label: null,
      raw: {},
    }),
  }),
});
```

| Suite                 | Holds you to                                                                                                     |
| --------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `testReleaseSource`   | a name, no request until read, real times, non-empty ids, projections of it                                      |
| `testUpdateMechanism` | a subject, nothing held before open, reopenable, release on end (`held`)                                         |
| `testReleaseDriver`   | valid commands, native and check on open, prepares only if declared, no listener after dispose                   |
| `testRunningReader`   | no host call until read, stable answer, unknown or rejection where it cannot name the build                      |
| `testJournalStorage`  | `null` for missing keys, read-back writes, removes that delete (a missing key does not throw), reopen keeps data |
| `testVersionStrategy` | reflexive equality, mirrored order, grammar errors throw                                                         |

The suites cannot prove the fake matches the real SDK. Add a `*.contracts.ts` file that assigns the real SDK to your structural type and is type-checked, never run.

## Common Mistakes

### HIGH: Configuring or importing the SDK in the factory

Wrong:

```ts no-check
import { OtaClient } from "ota-sdk";

const client = new OtaClient({ deploymentKey: "production" });

export const otaDriver = () => createReleaseDriver({/* uses client */});
```

Correct: take the client the application made as a parameter typed structurally (`otaDriver(sdk)` above), touch it first in `open`, and leave configuration to the application. A factory that reads or configures at import breaks server renders, tests and hosts without the module. Source: docs/custom-adapters.md#rules.

### HIGH: Leaving `run`'s return type to inference

Without `Promise<ProviderResult<RelaunchReceipt>>`, TypeScript widens `kind` to `string` and callers can no longer tell receipts apart. Annotate every `run`. Source: docs/custom-adapters.md#a-mechanism.

### HIGH: Emitting `ready` because a command returned

A download that resolved is not a prepared bundle. Emit `prepared: ready` only from the provider's own confirmation (an event, or `reconcile` reading local state). Source: docs/custom-adapters.md#a-driver.

### HIGH: A known identity built from missing data

`{ status: "known", value: String(sdk.updateId) }` becomes `"undefined"` and compares as a real release. Return `{ status: "unknown", reason: "update-id-missing" }` instead. Source: docs/custom-adapters.md#rules.

### MEDIUM: Dispatching after the session ended

A `run` that awaits something and then calls the provider can start a restart for a wait nobody has anymore. Check `signal.aborted` immediately before the irreversible call. Source: docs/custom-adapters.md#rules.

### MEDIUM: Removing every listener on dispose

The SDK is borrowed; `removeAllListeners()` breaks the application's own subscriptions. Keep and call the unsubscribe of what you added. Source: docs/custom-adapters.md#rules.

## Completion

- The factory touches nothing until `open`, and the package's dependencies list no SDK.
- Every `run` is annotated with `Promise<ProviderResult<Receipt>>` and checks `signal.aborted` before dispatching.
- `src/conformance.test.ts` runs the suite for each shape you wrote, and a `*.contracts.ts` file type-checks the real SDK against the structural type.
