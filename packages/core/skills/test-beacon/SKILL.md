---
name: test-beacon
description: "Use when writing tests for code that uses @priemskiyyy/beacon: answering and holding update reads, moving time without fake timers, counting reloads, faking expo-updates or a manifest fetch, rendering components under the real provider, and running Beacon under Jest in an Expo app. Not for testing an adapter you wrote with the conformance suites (write-adapter)."
metadata:
  purpose: "Teach tests that drive a real Beacon over scriptable fakes, so interleavings are a sequence of calls on the mock source and the test clock rather than sleeps, fake timers or mocked hooks."
  type: core
  library: "@priemskiyyy/beacon"
  library_version: "0.1.1"
sources:
  - src/mock.ts
  - priemskiyyy/beacon:docs/testing.md
requires:
  - declare-beacon
---

# Test code that uses Beacon

This skill builds on declare-beacon. Test against a real Beacon:

- the mock source answers reads when the test says so;
- the test clock is the only time Beacon reads;
- adapters take fakes for their host.

No browser, device or network is needed.

## Rules

- Build one real Beacon per test with a helper over `createMockSource` and `createTestClock`, and call `start()` (Setup, Drive the whole flow).
- Move time only with the test clock, never with fake timers (Move time with the clock).
- Hold a read and wait for `stats().held` instead of sleeping (Hold reads to test interleavings).
- Fake the host, such as `expo-updates` or `fetch`, never Beacon itself (Fake an update provider or a fetch).
- Render components under the real `BeaconProvider`, never a mocked binding (Test components under the real provider).
- Assert the exact status, reason or error code, not only that something happened (Drive the whole flow).

## Setup

```ts
// src/testBeacon.ts
import { Beacon, targetRoute } from "@priemskiyyy/beacon";
import type {
  JournalOptions,
  NoneDecision,
  ReleaseIdentity,
  TargetDecision,
} from "@priemskiyyy/beacon";
import { createMockSource, createTestClock } from "@priemskiyyy/beacon/mock";
import { browserReload } from "@priemskiyyy/beacon-browser";

export type Deployment = { web: TargetDecision | NoneDecision };

export const identity = (value: string): ReleaseIdentity => ({
  status: "known",
  authority: "com.example.notes",
  domain: "web-artifact",
  value,
});

export const deploy = (value: string): Deployment => ({
  web: { kind: "target", release: { identity: identity(value) } },
});

export const createTestBeacon = (
  options: { journal?: JournalOptions } = {},
) => {
  const mock = createMockSource<Deployment>({ name: "manifest" });
  const clock = createTestClock({ now: 1_000 });
  const reloads = { count: 0 };

  const beacon = new Beacon({
    scope: {
      application: "com.example.notes",
      environment: "production",
      platform: "web",
      distribution: "public-web",
    },
    running: {
      boot: { id: "boot-1" },
      web: () => ({ identity: identity("build-a"), label: null, raw: {} }),
    },
    routes: {
      web: targetRoute({
        source: mock.source.select((document) => document.web),
        mechanism: browserReload({
          target: { location: { reload: () => (reloads.count += 1) } },
        }),
      }),
    },
    clock,
    ...options,
  });

  return { beacon, mock, clock, reloads };
};
```

- `browserReload({ target })` takes anything with `location.reload()`, so the reload is a counter.
- A running reader of your own pins what "runs".

| `createMockSource` | Does                                                       |
| ------------------ | ---------------------------------------------------------- |
| `source`           | The source to pass to a route, with `select`.              |
| `answer(read)`     | Answers every read from now on with this `SourceRead`.     |
| `hold()`           | Holds every read from now on.                              |
| `resolve(read)`    | Settles the oldest held read. Throws when nothing is held. |
| `reject(error)`    | Fails the oldest held read. Throws when nothing is held.   |
| `stats()`          | Answers `{ reads, held, aborted }`.                        |
| `contexts()`       | The context of every read, oldest first.                   |

| `createTestClock` | Does                                                           |
| ----------------- | -------------------------------------------------------------- |
| `advance(ms)`     | Moves time, running each timer that falls due at its own time. |
| `suspend(ms)`     | Moves time without running timers, like a frozen page.         |
| `setNow(epoch)`   | Sets epoch time alone, backwards included.                     |
| `pendingTimers()` | The timers armed and not yet run or cancelled.                 |

## Core Patterns

### Drive the whole flow

Use this for the main path: an answer, a check, an offer and a command.

```ts
import { createTestBeacon, deploy } from "src/testBeacon";
import { expect, test } from "vitest";

test("a deployed build is offered and a reload is requested", async () => {
  const { beacon, mock, reloads } = createTestBeacon();

  mock.answer({ document: deploy("build-b") });
  beacon.start();

  await beacon.check({ reason: "manual" });

  const { observation } = beacon.route("web").state.get();

  if (observation.status !== "available") {
    throw new Error("Expected an offer.");
  }

  const outcome = await beacon
    .route("web")
    .reload({ offer: observation.offer });

  expect(outcome).toMatchObject({
    status: "accepted",
    receipt: { kind: "reload-requested" },
  });
  expect(reloads.count).toBe(1);
  expect(beacon.route("web").state.get().operation.state).toBe("indeterminate");
});

test("the running build is not offered to itself", async () => {
  const { beacon, mock } = createTestBeacon();

  mock.answer({ document: deploy("build-a") });
  beacon.start();
  await beacon.check();

  expect(beacon.route("web").state.get().observation).toMatchObject({
    status: "none",
    reason: "same-identity",
  });
});
```

- Answer the mock, start the Beacon, check, then act on the offer.
- The reload counts on `reloads`, and the route's operation state turns `indeterminate`.
- The running build answers `none` with reason `same-identity`.

### Hold reads to test interleavings

Use this when a test must act while a read is still in flight.

```ts
import { createTestBeacon, deploy } from "src/testBeacon";
import { expect, test, vi } from "vitest";

test("a failed read keeps what was accepted", async () => {
  const { beacon, mock } = createTestBeacon();

  mock.answer({ document: deploy("build-b") });
  beacon.start();
  await beacon.check();

  mock.hold();

  const pending = beacon.check();

  await vi.waitFor(() => expect(mock.stats().held).toBe(1));

  mock.reject(new Error("offline"));

  expect((await pending).routes.web.status).toBe("failed");
  expect(beacon.route("web").state.get().observation.status).toBe("available");
});
```

- A rejected read fails with `SOURCE_FAILED`.
- Wait for `stats().held` before settling: `resolve` and `reject` throw when nothing is held yet.

### Move time with the clock

Use this for expiry, timeouts and anything else that waits.

```ts
import { createTestBeacon, deploy } from "src/testBeacon";
import { expect, test, vi } from "vitest";

test("an offer that lapsed is stale", async () => {
  const { beacon, mock, clock, reloads } = createTestBeacon();

  mock.answer({ document: deploy("build-b"), expiresAt: 61_000 });
  beacon.start();
  await beacon.check();

  const { observation } = beacon.route("web").state.get();

  if (observation.status !== "available") {
    throw new Error("Expected an offer.");
  }

  clock.advance(60_000);

  expect(
    await beacon.route("web").reload({ offer: observation.offer }),
  ).toEqual({
    status: "stale",
    reason: "expired",
  });
  expect(reloads.count).toBe(0);
});

test("a source that never answers times out", async () => {
  const { beacon, mock, clock } = createTestBeacon();

  mock.hold();
  beacon.start();

  const pending = beacon.check();

  await vi.waitFor(() => expect(mock.stats().held).toBe(1));
  clock.advance(10_000);

  expect((await pending).routes.web).toMatchObject({
    status: "failed",
    error: { code: "SOURCE_TIMEOUT" },
  });
});
```

- A command on an offer whose `expiresAt` has passed answers `stale` with reason `expired`, and no reload runs.
- A held read fails with `SOURCE_TIMEOUT` once the clock passes the check timeout, 10 seconds by default.

### Fake an update provider or a fetch

Use this when the code under test talks to `expo-updates` or fetches a manifest.

```ts
import { expoUpdates } from "@priemskiyyy/beacon-expo";
import { createFakeUpdates } from "@priemskiyyy/beacon-expo/mock";
import { standardManifestSource } from "@priemskiyyy/beacon-http";

declare const manifestDocument: unknown;

export const updates = createFakeUpdates({ available: true });

updates.fetchUpdateAsync = async () => {
  throw new Error("offline");
};

export const ota = expoUpdates({ updates });

export const releases = standardManifestSource({
  url: "/releases.json",
  routes: { web: { kind: "target" } },
  fetch: async () =>
    new Response(JSON.stringify(manifestDocument), {
      headers: { "Content-Type": "application/json" },
    }),
});
```

- `createFakeUpdates({ available?, disabled? })` from `@priemskiyyy/beacon-expo/mock` stands in for `expo-updates` (expo-updates skill). It counts `calls`: `checks`, `fetches` and `reloads`.
- A test assigns over a method, as with `fetchUpdateAsync` above, to script a failure.
- `standardManifestSource({ fetch })` takes a fake fetch that answers a `Response` with a JSON `Content-Type` (release-manifest skill).
- From `@priemskiyyy/beacon/mock`, `createGate` and `settle` build a fake that answers later. `createMockJournalStorage` from the same entry stands in for journal storage.

### Test components under the real provider

Use this for a component that reads Beacon through a binding.

```tsx
import { BeaconProvider } from "@priemskiyyy/beacon-react";
import { act, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { createTestBeacon, deploy } from "src/testBeacon";

declare const UpdateBanner: () => ReactNode;

export const renderBannerWithOffer = async () => {
  const { beacon, mock } = createTestBeacon();

  mock.answer({ document: deploy("build-b") });

  const view = render(
    <BeaconProvider beacon={beacon} start={false}>
      <UpdateBanner />
    </BeaconProvider>,
  );

  beacon.start();
  await act(() => beacon.check());

  return view;
};
```

- Render `BeaconProvider` around the component with the test Beacon.
- The provider starts the session, so pass `start={false}` when the test starts it.
- In React, wrap what changes state in `act`.
- The bindings' pages show how Vue, Solid and Svelte flush their updates.

### Run under Jest in an Expo app

Use this when the app's tests run on `jest-expo`. Beacon ships ES modules, so `jest-expo` must let `@priemskiyyy` through its transform.

```js
// jest.config.cjs
const preset = require("jest-expo/jest-preset");

module.exports = {
  preset: "jest-expo",
  transformIgnorePatterns: [
    preset.transformIgnorePatterns[0].replace("(?!(", "(?!(@priemskiyyy|"),
    ...preset.transformIgnorePatterns.slice(1),
  ],
};
```

- `@priemskiyyy/beacon/mock` has no test-runner import and runs under Jest.
- The conformance suites of `@priemskiyyy/beacon/testing` are Vitest only.

## Common Mistakes

### HIGH: `vi.useFakeTimers()` for Beacon

Wrong:

```ts
import { createTestBeacon } from "src/testBeacon";
import { vi } from "vitest";

export const startAndWaitAMinute = () => {
  vi.useFakeTimers();

  const { beacon } = createTestBeacon();

  beacon.start();
  vi.advanceTimersByTime(60_000);
};
```

Correct:

```ts
import { createTestBeacon } from "src/testBeacon";

export const startAndWaitAMinute = () => {
  const { beacon, clock } = createTestBeacon();

  beacon.start();
  clock.advance(60_000);
};
```

With `createTestClock()` passed as `clock`, Beacon reads no other time source, and `advance` runs each timer that falls due at its own time. Code that schedules beside the Beacon reads `beacon.clock`, so the same clock moves it. Source: docs/testing.md#the-test-clock.

### HIGH: Sleeping until a read finishes

Wrong:

```ts
import { createTestBeacon } from "src/testBeacon";

export const failInFlightCheck = async () => {
  const { beacon, mock } = createTestBeacon();

  mock.hold();
  beacon.start();

  const pending = beacon.check();

  await new Promise((resolve) => setTimeout(resolve, 100));
  mock.reject(new Error("offline"));

  return pending;
};
```

Correct:

```ts
import { createTestBeacon } from "src/testBeacon";
import { expect, vi } from "vitest";

export const failInFlightCheck = async () => {
  const { beacon, mock } = createTestBeacon();

  mock.hold();
  beacon.start();

  const pending = beacon.check();

  await vi.waitFor(() => expect(mock.stats().held).toBe(1));
  mock.reject(new Error("offline"));

  return pending;
};
```

A sleep races the read. Hold it, wait for `mock.stats().held`, then `resolve` or `reject`. Source: docs/testing.md#held-reads.

### HIGH: Mocking the hooks or the Beacon

Wrong:

```ts
import { vi } from "vitest";

vi.mock("@priemskiyyy/beacon-react", () => ({
  useRoute: () => ({ observation: { status: "available" } }),
}));
```

Correct:

```tsx
import { BeaconProvider } from "@priemskiyyy/beacon-react";
import type { ReactNode } from "react";
import { createTestBeacon } from "src/testBeacon";

declare const UpdateBanner: () => ReactNode;

const { beacon } = createTestBeacon();

export const BannerUnderTest = () => (
  <BeaconProvider beacon={beacon} start={false}>
    <UpdateBanner />
  </BeaconProvider>
);
```

A mocked binding, or a hand-written object with a `route` method, tests nothing Beacon does: selection, stale references, participants. Build a real Beacon over the mock source and render the real provider. Source: docs/testing.md#the-framework-bindings.

### MEDIUM: Forgetting `start()`

A check or command before `start()` settles as `failed` with `NOT_STARTED`. Start the Beacon in the test, or render it under `BeaconProvider`. Source: docs/sessions.md#inert-until-started.

### MEDIUM: Sharing one Beacon across tests

A Beacon keeps accepted documents, operations and the journal's state between checks. Create one per test with the helper. Source: docs/testing.md#a-fixture.

### MEDIUM: Jest without the transform pattern

Without `@priemskiyyy` in `transformIgnorePatterns`, imports fail with `SyntaxError: Cannot use import statement outside a module`. Source: docs/testing.md#testing-in-an-expo-app.

## Completion

- Each test builds its Beacon with the helper over `createMockSource` and `createTestClock`. A test that passes alone and fails in the full run shares a Beacon: build one per test.
- `grep -rnE "useFakeTimers|setTimeout|vi.mock" src` finds nothing in the tests of Beacon code. If it finds a line, replace it with the test clock, a held read, or a real Beacon under `BeaconProvider`.
- Each test calls `start()` or renders under `BeaconProvider`. A test that fails with `NOT_STARTED` is missing it.
- Interleavings hold the read, wait for `stats().held`, then call `resolve` or `reject`. A test that throws because nothing is held settles too early: wait for `stats().held` first.
