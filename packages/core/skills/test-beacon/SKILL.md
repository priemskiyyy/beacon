---
name: test-beacon
description: "Use when writing tests for code that uses Beacon (@priemskiyyy/beacon): createMockSource (answer, hold, resolve, reject, stats, contexts), createTestClock (advance, suspend, setNow, pendingTimers) instead of fake timers, createMockJournalStorage, createGate and settle from @priemskiyyy/beacon/mock, browserReload({ target }) as a reload counter, a fake fetch for standardManifestSource, createFakeUpdates from @priemskiyyy/beacon-expo/mock, framework bindings under BeaconProvider, and Jest with jest-expo transformIgnorePatterns. Covers vi.useFakeTimers, sleeps, mocking hooks and stubbing the Beacon."
metadata:
  purpose: "Teach tests that drive a real Beacon over scriptable fakes, so interleavings are a sequence of calls on the mock source and the test clock rather than sleeps, fake timers or mocked hooks."
  type: core
  library: "@priemskiyyy/beacon"
  library_version: "0.1.0"
sources:
  - src/mock.ts
  - priemskiyyy/beacon:docs/testing.md
requires:
  - declare-beacon
---

# Test code that uses Beacon

This skill builds on declare-beacon. Test against a real Beacon: the mock source answers reads when the test says so, the test clock is the only time Beacon reads, and adapters take fakes for their host. No browser, device or network is needed.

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

`browserReload({ target })` takes anything with `location.reload()`, so the reload is a counter. A running reader of your own pins what "runs".

| `createMockSource`                | Does                                                      |
| --------------------------------- | --------------------------------------------------------- |
| `source`                          | the source to pass to a route, with `select`              |
| `answer(read)`                    | answers every read from now on with this `SourceRead`     |
| `hold()`                          | holds every read from now on                              |
| `resolve(read)` / `reject(error)` | settles the oldest held read; throws when nothing is held |
| `stats()`                         | `{ reads, held, aborted }`                                |
| `contexts()`                      | the context of every read, oldest first                   |

| `createTestClock` | Does                                                          |
| ----------------- | ------------------------------------------------------------- |
| `advance(ms)`     | moves time, running each timer that falls due at its own time |
| `suspend(ms)`     | moves time without running timers, like a frozen page         |
| `setNow(epoch)`   | sets epoch time alone, backwards included                     |
| `pendingTimers()` | timers armed and not yet run or cancelled                     |

## Core Patterns

### Drive the whole flow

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

### Hold reads to test interleavings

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

A rejected read fails with `SOURCE_FAILED`. Wait for `stats().held` before settling: `resolve` and `reject` throw when nothing is held yet.

### Move time with the clock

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

### Fake a provider

`createFakeUpdates({ available?, disabled? })` from `@priemskiyyy/beacon-expo/mock` stands in for `expo-updates`, counts `calls` (`checks`, `fetches`, `reloads`), and lets a test assign over a method (`updates.fetchUpdateAsync = async () => { throw new Error("offline"); }`) (expo-updates skill). `standardManifestSource({ fetch })` takes a fake fetch answering a `Response` with a JSON `Content-Type` (release-manifest skill). `createGate` and `settle` from `/mock` build a fake that answers later; `createMockJournalStorage` stands in for journal storage.

### Test components under the real provider

Render `BeaconProvider` around the component with the test Beacon; it starts the session, so pass `start={false}` when the test starts it. Wrap state changes in `act` in React. The bindings' pages show Vue, Solid and Svelte flushing.

### Run under Jest in an Expo app

Beacon ships ES modules, so `jest-expo` needs `@priemskiyyy` let through its transform:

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

`/mock` has no test-runner import and runs under Jest; the conformance suites of `/testing` are Vitest only.

## Common Mistakes

### HIGH: `vi.useFakeTimers()` for Beacon

Pass `createTestClock()` as `clock` instead: Beacon then reads no other time source, and `advance` runs each timer that falls due at its own time. Code that schedules beside the Beacon reads `beacon.clock`, so the same clock moves it. Source: docs/testing.md#the-test-clock.

### HIGH: Sleeping until a read finishes

`await new Promise((r) => setTimeout(r, 100))` races the read. Hold it, wait for `mock.stats().held`, then `resolve` or `reject`. Source: docs/testing.md#held-reads.

### HIGH: Mocking the hooks or the Beacon

`vi.mock("@priemskiyyy/beacon-react")` or a hand-written `{ route: () => ... }` tests nothing Beacon does: selection, stale references, participants. Build a real Beacon over the mock source and render the real provider. Source: docs/testing.md#the-framework-bindings.

### MEDIUM: Forgetting `start()`

A check or command before `start()` settles as `failed` with `NOT_STARTED`. Start the Beacon in the test (or render it under `BeaconProvider`). Source: docs/sessions.md#inert-until-started.

### MEDIUM: Sharing one Beacon across tests

A Beacon keeps accepted documents, operations and the journal's state between checks. Create one per test with the helper. Source: docs/testing.md#a-fixture.

### MEDIUM: Jest without the transform pattern

Without `@priemskiyyy` in `transformIgnorePatterns`, imports fail with `SyntaxError: Cannot use import statement outside a module`. Source: docs/testing.md#testing-in-an-expo-app.

## Completion

- Tests build a Beacon per test over `createMockSource` and `createTestClock`, and call `start()`.
- No test uses fake timers, sleeps or mocks a Beacon package.
- Interleavings use `hold`, `stats().held` and `resolve`/`reject`; time moves only through the clock.
