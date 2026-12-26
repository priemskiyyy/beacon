import { createMockSource } from "src/mock/createMockSource";
import { settle } from "src/mock/settle";
import type { TargetDecision } from "src/types/TargetDecision";
import {
  buildWebRelease,
  createBeacon,
  createRoutedBeacon,
  SCOPE,
} from "src/utils/Beacon.fixture";
import { createHeldMechanism } from "src/utils/commands.fixture";
import { createUpdateMechanism } from "src/utils/createUpdateMechanism";
import { BODY, createDriverBeacon } from "src/utils/drivers.fixture";
import { createPolicyBeacon } from "src/utils/policy.fixture";
import { target } from "src/utils/routes.fixture";
import { targetRoute } from "src/utils/targetRoute";
import { expect, test, vi } from "vitest";

// What a callback of the application starts, stops or replaces while a session opens or ends.

const createTwo = () => {
  const one = createMockSource<TargetDecision>({ name: "one" });
  const two = createMockSource<TargetDecision>({ name: "two" });

  const make = (source: typeof one) =>
    targetRoute({
      source: source.source.select((decision) => decision),
      mechanism: createHeldMechanism().mechanism,
    });

  const context = createRoutedBeacon(
    { first: make(one), second: make(two) },
    {
      running: {
        boot: { id: "boot-1" },
        web: () => buildWebRelease("web-build-b"),
      },
    },
  );

  return { ...context, one, two };
};

test("a listener that replaces the scope when the provider reports as it opens leaves the next session with an open provider", async () => {
  const { beacon, ota, counts } = createDriverBeacon({
    emitOnOpen: { status: "available", offer: BODY },
  });

  let once = true;

  ota.state.subscribe(() => {
    if (!once) {
      return;
    }

    once = false;
    beacon.replaceScope({ ...SCOPE, partition: "user-2" });
  });
  beacon.start();
  await settle();

  const outcome = await ota.check();

  expect({
    opens: counts.opens,
    disposals: counts.disposals,
    status: beacon.status.get().state,
    native: ota.native.get() !== null,
    check: outcome.status,
  }).toEqual({
    opens: 2,
    disposals: 1,
    status: "running",
    native: true,
    check: "succeeded",
  });
});

test("a listener that starts the Beacon again when its provider is let go of finds the provider open in the next session", async () => {
  const { beacon, ota } = createDriverBeacon({}, {});

  beacon.start();

  let once = true;

  ota.native.subscribe(() => {
    if (!once || ota.native.get() !== null) {
      return;
    }

    once = false;
    beacon.start();
  });
  beacon.stop();
  await settle();

  const outcome = await ota.check();

  expect({
    status: beacon.status.get().state,
    native: ota.native.get() !== null,
    check: outcome.status,
  }).toEqual({ status: "running", native: true, check: "succeeded" });
});

test("a listener that restarts the session when one document lapses at the start leaves the other document's expiry armed", async () => {
  const { beacon, clock, one, two } = createTwo();

  one.answer({ document: target("web-build-a"), expiresAt: 5_000 });
  two.answer({ document: target("web-build-a"), expiresAt: 60_000 });
  beacon.start();
  await beacon.check();
  beacon.stop();
  clock.advance(10_000);

  let once = true;

  beacon.route("first").state.subscribe(() => {
    if (!once) {
      return;
    }

    once = false;
    beacon.stop();
    beacon.start();
  });
  beacon.start();
  await settle();
  clock.advance(100_000);

  const { observation } = beacon.route("second").state.get();

  expect(observation).toMatchObject({ evidence: { freshness: "expired" } });
});

test("a listener that restarts the session as a mechanism is let go of leaves every route of the next session open", async () => {
  const { beacon } = createTwo();

  beacon.start();

  let once = true;

  // Cleanups run in reverse: the second route is let go of first.
  beacon.route("second").native.subscribe(() => {
    if (!once) {
      return;
    }

    once = false;
    beacon.start();
  });
  beacon.stop();
  await settle();
  expect([
    beacon.status.get().state,
    beacon.route("first").native.get() !== null,
    beacon.route("second").native.get() !== null,
  ]).toEqual(["running", true, true]);
});

test("a mechanism that replaces the scope as it opens leaves the next session open", async () => {
  let again = () => {};

  let opens = 0;
  const source = createMockSource<TargetDecision>({ name: "one" });

  const { beacon } = createRoutedBeacon(
    {
      web: targetRoute({
        source: source.source.select((decision) => decision),
        mechanism: createUpdateMechanism({
          name: "m",
          subject: "web",
          open: () => {
            opens += 1;
            again();

            return { native: {} };
          },
          commands: {},
        }),
      }),
    },
    { running: { boot: { id: "boot-1" }, web: () => buildWebRelease("x") } },
  );

  again = () => {
    again = () => {};

    beacon.replaceScope({ ...SCOPE, partition: "2" });
  };

  beacon.start();
  await settle();
  expect([opens, beacon.route("web").native.get() !== null]).toEqual([2, true]);
});

test("a listener of read-accepted that replaces the scope leaves nothing of the last scope in the next", async () => {
  const { beacon, one } = createTwo();
  const first = beacon.route("first");

  beacon.diagnostics.events.subscribe((event) => {
    if (event.type !== "read-accepted") {
      return;
    }

    beacon.replaceScope({ ...SCOPE, partition: "user-2" });
  });
  one.answer({ document: target("web-build-a"), expiresAt: 60_000 });
  beacon.start();
  await first.check();
  expect(first.state.get().observation).toEqual({
    status: "unknown",
    reason: "not-checked",
  });
});

test("dispose ends a Beacon whose status listener starts it again whenever it stops", () => {
  const { beacon } = createBeacon();
  const refused = vi.fn();
  let starts = 0;

  beacon.status.subscribe(() => {
    // Without the count a Beacon that never ends would never end this test.
    if (beacon.status.get().state !== "stopped" || starts > 100) {
      return;
    }

    starts += 1;

    try {
      beacon.start();
    } catch (error) {
      refused(error);
    }
  });
  beacon.start();
  beacon.dispose();

  expect(beacon.status.get().state).toBe("disposed");
  expect(starts).toBe(2);
  expect(refused).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ code: "DISPOSED" }),
  );
});

test("a stop called by a listener of the stopped status during replaceScope leaves the Beacon stopped", () => {
  const { beacon } = createBeacon();
  const stop = beacon.start();

  beacon.status.subscribe(() => {
    if (beacon.status.get().state !== "stopped") {
      return;
    }

    stop();
  });
  beacon.replaceScope({ ...SCOPE, partition: "user-2" });
  expect(beacon.status.get().state).toBe("stopped");
});

test("a stop called on the Beacon by a listener of the stopped status takes back the session that a replaced scope waits for", async () => {
  const { beacon, ota, counts } = createDriverBeacon({
    emitOnOpen: { status: "available", offer: BODY },
  });

  let once = true;

  ota.state.subscribe(() => {
    if (!once) {
      return;
    }

    once = false;
    beacon.replaceScope({ ...SCOPE, partition: "user-2" });
  });
  beacon.status.subscribe(() => {
    if (beacon.status.get().state !== "stopped") {
      return;
    }

    beacon.stop();
  });
  beacon.start();
  await settle();

  expect(beacon.status.get().state).toBe("stopped");
  expect(counts).toEqual({ opens: 1, disposals: 1 });
});

test("LIFE-11 a listener that starts the Beacon again as its provider is let go of opens the manager that provider held", async () => {
  const { beacon, ota } = createDriverBeacon({}, { manager: "updates" });

  beacon.start();

  let once = true;

  ota.native.subscribe(() => {
    if (!once) {
      return;
    }

    once = false;
    beacon.start();
  });
  beacon.stop();
  await settle();

  expect((await ota.check()).status).toBe("succeeded");
});

test("a start that is taken back while the last session still ends opens nothing", () => {
  const { beacon, ota, counts } = createDriverBeacon();

  beacon.start();
  ota.native.subscribe(() => {
    beacon.start()();
  });
  beacon.stop();

  expect(beacon.status.get().state).toBe("stopped");
  expect(counts.opens).toBe(1);
});

test("LIFE-08 a listener of read-failed that replaces the scope leaves the failure with the last scope", async () => {
  const { beacon, mock } = createPolicyBeacon();
  let once = true;

  beacon.diagnostics.events.subscribe((event) => {
    if (event.type !== "read-failed" || !once) {
      return;
    }

    once = false;
    beacon.replaceScope({ ...SCOPE, partition: "user-2" });
  });
  mock.hold();
  beacon.start();

  const check = beacon.check();

  await settle();
  mock.reject(new Error("The authority is down."));
  await check;

  expect(beacon.support.get()).toMatchObject({
    status: "unknown",
    reason: "not-checked",
    error: null,
  });
});
