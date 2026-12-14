---
name: write-adapter
description: "Use when connecting an update provider or release API that @priemskiyyy/beacon has no package for: reading your own release API as a source, wrapping a platform action that installs an update, writing a driver for an SDK that checks, downloads and restarts by itself, reading which build runs, and proving the adapter with the conformance suites. Not for declaring routes with the shipped adapters (declare-beacon)."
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

## Rules

- Pick the factory by who owns the question, from the table above.
- Keep the factory cold: nothing is read, subscribed or registered until a session opens (Write a driver for a provider that owns the check).
- Take the SDK the application configured, typed structurally (Write a driver for a provider that owns the check).
- Annotate every `run` with its `ProviderResult`, and check `signal.aborted` right before an irreversible dispatch (Setup).
- Claim no more than the provider gave, in receipts and in prepared targets (Write a driver for a provider that owns the check).
- Turn missing provider data into an unknown identity, never a known one (Write a source and a reader).
- Prove each shape with its conformance suite and a `*.contracts.ts` file (Prove it with the conformance suites).

## Setup

| Import                                                                                                          | From                                         |
| --------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| The three factories, `ProviderResult`, `CommandMap`, `SourceRead`, `parseUtcTimestamp` and the domain constants | `@priemskiyyy/beacon/adapter`                |
| Shared types, such as `BeaconError`, `Release`, `ReleaseIdentity`, `RouteBody`                                  | `@priemskiyyy/beacon`                        |
| `@priemskiyyy/beacon/mock` and `@priemskiyyy/beacon/testing`                                                    | Tests only. Shipped code never imports them. |

A mechanism names the running subject its commands replace: `web`, `native` or `bundle`. It looks its host up lazily in `open`:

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

A route built with it gets `route.relaunch({ offer })` and receipts typed `RelaunchReceipt`. Each command declares four fields:

| Field       | Holds                                                                                                                         |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `reference` | What the command takes: `offer`, `prepared`, `optional-offer` or `none`.                                                      |
| `impacts`   | What it does to the running app, here `javascript-restart`.                                                                   |
| `binding`   | How tightly the command is bound to what the user was shown. `provider-current` acts on the provider's own current selection. |
| `run`       | The work, which answers a `ProviderResult`.                                                                                   |

A `ProviderResult` has one of these statuses:

- `accepted`, with a receipt;
- `stale`;
- `unsupported`;
- `cancelled`;
- `failed`;
- `indeterminate`.

A `run` that throws becomes `failed` with `COMMAND_FAILED`.

Every adapter also keeps these rules:

- A host without the provider is inert, not an error.
- The package imports no SDK, no `react-native` and no test runner.
- A receipt names what was accepted, never a bare "updated".
- A native handle is an object, and `null` means "not open".
- Never throw into the host from a callback.
- After the last `await`, right before an irreversible dispatch, check `signal.aborted`. If it is aborted, answer `cancelled` with stage `session-ended`.

The types refuse these names:

| Kind of name    | Refused names                                             |
| --------------- | --------------------------------------------------------- |
| Command names   | `state`, `native`, `capabilities`, `check`, `acknowledge` |
| Parameter names | `offer`, `prepared`, `signal`                             |

## Core Patterns

### Write a driver for a provider that owns the check

Use this for an SDK that checks, downloads and restarts by itself, such as an over-the-air update service.

```ts
// src/otaDriver.ts
import type { RouteBody } from "@priemskiyyy/beacon";
import { createReleaseDriver } from "@priemskiyyy/beacon/adapter";
import type { CommandMap, ProviderResult } from "@priemskiyyy/beacon/adapter";

export type OtaSdk = {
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

| Field                            | Meaning                                                                                                                          |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `prepares`                       | Whether the provider can report a prepared target. One that can starts at `unknown`; one that cannot is `not-applicable`.        |
| `exclusive`                      | The native manager one session must own. A second session's route says `DRIVER_FAILED` instead of racing.                        |
| `open({ scope, running, emit })` | Returns `native` and `check`, an optional `reconcile` that reads local state once as a session opens, and an optional `dispose`. |
| `check({ signal })`              | Answers `unknown`, `none` or `available`. Beacon attaches evidence and mints references. A driver never reports `inconclusive`.  |
| `emit.observation(draft)`        | Reports an observation between checks.                                                                                           |
| `emit.prepared(draft)`           | Reports `{ status: "ready", value }` or `{ status: "none" }` between checks.                                                     |
| `emit.progress(fraction)`        | Reports a fraction, or `null`, between checks.                                                                                   |
| `running`                        | Optionally supplies the reader for the driver's subject. The application's own reader always wins.                               |

- Calls to `emit` after the session ended are counted and dropped.

### Write a source and a reader

Use this to read your own release API, and to say which build runs when no shipped reader knows.

```ts
import type {
  NoneDecision,
  ReleaseIdentity,
  RunningReader,
  TargetDecision,
} from "@priemskiyyy/beacon";
import { createReleaseSource } from "@priemskiyyy/beacon/adapter";

type Deployment = { web: TargetDecision | NoneDecision };

declare const fetchDeployment: (signal: AbortSignal) => Promise<unknown>;
declare const parseDeployment: (input: unknown) => Deployment;
declare const bundleInfo: { updateId: string | null };

export const releaseApi = createReleaseSource<Deployment>({
  name: "release-api",
  read: async ({ signal, clock }) => ({
    document: parseDeployment(await fetchDeployment(signal)),
    expiresAt: clock.now() + 60_000,
  }),
});

const readIdentity = (updateId: string | null): ReleaseIdentity => {
  if (updateId === null || updateId === "" || updateId === "unknown") {
    return { status: "unknown", reason: "update-id-missing" };
  }

  return {
    status: "known",
    authority: "ota-sdk",
    domain: "bundle",
    value: updateId,
  };
};

export const readBundle: RunningReader = () => ({
  identity: readIdentity(bundleInfo.updateId),
  label: null,
  raw: bundleInfo,
});
```

- A source is `createReleaseSource({ name, read })` (declare-beacon). `read({ scope, signal, attempt, clock })` validates the answer, or rejects.
- `read` answers `{ document, expiresAt?, revision?, digest?, issuer? }`. Date the answer with `clock.now()`, never the host clock.
- A running reader is a function of `{ scope }` that answers `{ identity, label, raw }`.
- Missing provider data includes `null` and `undefined`. An empty string and the string `"unknown"` count as missing too: each becomes an unknown identity with a reason, or an `unknown` observation.

### Prove it with the conformance suites

Use this for every shape you wrote. Call the suites at the top level of `src/conformance.test.ts`; they need `vitest`.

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

| Suite                 | Holds you to                                                                                                                                                    |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `testReleaseSource`   | The source has a name, sends no request until a read, answers real times and non-empty ids, and its projections keep the same rules.                            |
| `testUpdateMechanism` | The mechanism names a subject, holds nothing before `open`, opens again after a session ended, and releases what it held when one ends (`held`).                |
| `testReleaseDriver`   | Its commands are valid, `open` returns `native` and `check`, it reports prepared targets only if it declares `prepares`, and no listener stays after `dispose`. |
| `testRunningReader`   | The reader calls the host only when read, answers the same each time, and answers unknown or rejects where it cannot name the build.                            |
| `testJournalStorage`  | A missing key reads `null`, writes read back, removes delete (removing a missing key does not throw), and data survives a reopen.                               |
| `testVersionStrategy` | Equality is reflexive, order is mirrored, and grammar errors throw.                                                                                             |

- The suites cannot prove the fake matches the real SDK.
- Add a `*.contracts.ts` file that assigns the real SDK to your structural type. It is type-checked, never run.

## Common Mistakes

### HIGH: Configuring or importing the SDK in the factory

Wrong:

```ts
import { OtaClient } from "ota-sdk";
import { otaDriver as driverFor } from "src/otaDriver";

const client = new OtaClient({ deploymentKey: "production" });

export const otaDriver = () => driverFor(client);
```

Correct:

```ts
import { otaDriver } from "src/otaDriver";
import type { OtaSdk } from "src/otaDriver";

declare const otaClient: OtaSdk;

export const ota = otaDriver(otaClient);
```

Take the client the application made as a parameter typed structurally, touch it first in `open`, and leave configuration to the application. A factory that reads or configures at import breaks server renders, tests and hosts without the module. Source: docs/custom-adapters.md#rules.

### HIGH: Leaving `run`'s return type to inference

Wrong:

```ts
import type { Launcher } from "src/relaunch";

export const runRelaunch = async (launcher: Launcher) => {
  launcher.relaunch();

  return { status: "accepted", receipt: { kind: "relaunch-requested" } };
};
```

Correct:

```ts
import type { ProviderResult } from "@priemskiyyy/beacon/adapter";
import type { Launcher, RelaunchReceipt } from "src/relaunch";

export const runRelaunch = async (
  launcher: Launcher,
): Promise<ProviderResult<RelaunchReceipt>> => {
  launcher.relaunch();

  return { status: "accepted", receipt: { kind: "relaunch-requested" } };
};
```

Without `Promise<ProviderResult<RelaunchReceipt>>`, TypeScript widens `kind` to `string` and callers can no longer tell receipts apart. Annotate every `run`. Source: docs/custom-adapters.md#a-mechanism.

### HIGH: Emitting `ready` because a command returned

Wrong:

```ts
import type { RouteBody } from "@priemskiyyy/beacon";
import type { DriverEmitter } from "@priemskiyyy/beacon/adapter";

declare const sdk: { download(id: string): Promise<void> };
declare const emit: DriverEmitter<RouteBody, RouteBody>;
declare const release: (id: string) => RouteBody["release"];

export const download = async (id: string) => {
  await sdk.download(id);
  emit.prepared({ status: "ready", value: { release: release(id) } });
};
```

Correct:

```ts
import type { RouteBody } from "@priemskiyyy/beacon";
import type { DriverEmitter } from "@priemskiyyy/beacon/adapter";

declare const sdk: {
  onDownloaded(listener: (id: string) => void): () => void;
};
declare const emit: DriverEmitter<RouteBody, RouteBody>;
declare const release: (id: string) => RouteBody["release"];

export const stopReporting = sdk.onDownloaded((id) => {
  emit.prepared({ status: "ready", value: { release: release(id) } });
});
```

A download that resolved is not a prepared bundle. Emit a ready prepared target only from the provider's own confirmation: an event, or `reconcile` reading local state. Source: docs/custom-adapters.md#a-driver.

### HIGH: A known identity built from missing data

Wrong:

```ts
import type { ReleaseIdentity } from "@priemskiyyy/beacon";

declare const sdk: { updateId?: string };

export const readIdentity = (): ReleaseIdentity => ({
  status: "known",
  authority: "ota-sdk",
  domain: "bundle",
  value: `${sdk.updateId}`,
});
```

Correct:

```ts
import type { ReleaseIdentity } from "@priemskiyyy/beacon";

declare const sdk: { updateId?: string };

export const readIdentity = (): ReleaseIdentity =>
  sdk.updateId === undefined
    ? { status: "unknown", reason: "update-id-missing" }
    : {
        status: "known",
        authority: "ota-sdk",
        domain: "bundle",
        value: sdk.updateId,
      };
```

A missing id turned into text becomes `"undefined"` and compares as a real release. Return `{ status: "unknown", reason: "update-id-missing" }` instead. Source: docs/custom-adapters.md#rules.

### MEDIUM: Dispatching after the session ended

A `run` that awaits something and then calls the provider can start a restart for a wait nobody has anymore. Check `signal.aborted` immediately before the irreversible call. Source: docs/custom-adapters.md#rules.

### MEDIUM: Removing every listener on dispose

The SDK is borrowed, so `removeAllListeners()` breaks the application's own subscriptions. Keep and call the unsubscribe of what you added. Source: docs/custom-adapters.md#rules.

## Completion

- The package's `dependencies` and `peerDependencies` list no SDK, no `react-native` and no test runner, and importing the package runs no SDK call. If one is listed, type the SDK structurally and take it as a parameter; if importing calls the SDK, move the call into `open`.
- Every `run` has a `Promise<ProviderResult<Receipt>>` return type and checks `signal.aborted` right before its irreversible call. If one does not, a receipt widens to `string` or a restart can run after the session ended: add both.
- `vitest run src/conformance.test.ts` passes, with one suite per shape you wrote. If a suite fails, fix the adapter, not the suite.
- `tsc --noEmit` passes on a `*.contracts.ts` file that assigns the real SDK to your structural type. If it fails, the structural type drifted from the SDK: update the type and the fake.
