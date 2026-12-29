import { Pulse } from "@priemskiyyy/pulse";
import type { LifecycleState } from "@priemskiyyy/pulse";
import { reactNative } from "@priemskiyyy/pulse/react-native";
import type { AppStateStatus } from "@priemskiyyy/pulse/react-native";
import { createMockAdapter } from "@priemskiyyy/pulse/testing";
import { settle } from "src/mock/settle";
import { checkOn } from "src/triggers/checkOn";
import { createTestBeacon, deploy } from "src/triggers/checkOn.fixture";
import { fakePulse } from "src/triggers/fakeSources.fixture";
import { foreground } from "src/triggers/foreground";
import { interval } from "src/triggers/interval";
import { expect, onTestFinished, test } from "vitest";

const FOREGROUND = {
  phase: "foreground",
  interaction: "available",
} satisfies LifecycleState;

const BACKGROUND = {
  phase: "background",
  interaction: "unavailable",
} satisfies LifecycleState;

// A started Beacon that checks on the returns of a real Pulse, whose app a test drives. Both run on one clock.
const create = (initial: LifecycleState = FOREGROUND) => {
  const context = createTestBeacon();
  const lifecycle = createMockAdapter({ initial });

  const pulse = new Pulse({
    adapter: lifecycle.adapter,
    now: context.clock.now,
    onError: () => {},
  });

  context.mock.answer({ document: deploy("update-2") });

  const stop = checkOn(context.beacon, {
    startup: false,
    triggers: [
      foreground({ source: pulse, minAway: 30_000 }),
      interval({ every: 60_000 }),
    ],
    minInterval: 1,
  });

  onTestFinished(() => {
    stop();
    pulse.dispose();
  });

  return { ...context, lifecycle, pulse, stop };
};

test("TRIG-20 the app coming back from the background checks once, for the foreground", async () => {
  const { beacon, mock, clock, lifecycle, pulse, reasons } = create();

  pulse.start();
  beacon.start();
  lifecycle.emit(BACKGROUND);
  clock.advance(30_000);
  lifecycle.emit(FOREGROUND);
  await settle();

  expect(mock.stats().reads).toBe(1);
  expect(reasons()).toEqual(["foreground"]);
});

test("TRIG-20 over React Native's AppState, a system dialog on iOS checks nothing, and a trip through the background checks once", async () => {
  const { beacon, mock } = createTestBeacon();
  const listeners = new Set<(status: AppStateStatus) => void>();

  const pulse = new Pulse({
    adapter: reactNative({
      platform: "ios",
      appState: {
        isAvailable: true,
        currentState: "active",
        addEventListener: (_type, listener) => {
          listeners.add(listener);

          return { remove: () => listeners.delete(listener) };
        },
      },
    }),
  });

  const pass = (statuses: AppStateStatus[]) => {
    for (const status of statuses) {
      for (const listener of listeners) {
        listener(status);
      }
    }
  };

  mock.answer({ document: deploy("update-2") });
  pulse.start();
  checkOn(beacon, {
    startup: false,
    triggers: [foreground({ source: pulse })],
    minInterval: 1,
  });
  beacon.start();
  pass(["inactive", "active", "inactive", "active"]);
  await settle();

  expect(mock.stats().reads).toBe(0);

  pass(["inactive", "background", "inactive", "active"]);
  await settle();

  expect(mock.stats().reads).toBe(1);

  beacon.stop();
  pulse.dispose();
});

test("TRIG-21 an app that starts in the background runs no interval there, and checks when it first comes to the foreground", async () => {
  const { beacon, mock, clock, lifecycle, pulse, reasons } = create(BACKGROUND);

  pulse.start();
  beacon.start();
  await settle();

  expect(clock.pendingTimers()).toBe(0);

  clock.advance(10 * 60_000);
  await settle();

  expect(mock.stats().reads).toBe(0);

  lifecycle.emit(FOREGROUND);
  await settle();

  expect(reasons()).toEqual(["foreground"]);

  clock.advance(60_000);
  await settle();

  expect(reasons()).toEqual(["foreground", "interval"]);
});

test("TRIG-21 a Pulse that is started after the Beacon, in the background, pauses the interval too", async () => {
  const { beacon, clock, pulse } = create(BACKGROUND);

  beacon.start();
  await settle();

  expect(clock.pendingTimers()).toBe(1);

  pulse.start();

  expect(clock.pendingTimers()).toBe(0);
});

test("TRIG-21 a phase nobody knows is not the background: the interval runs, also after a background that ended in it", async () => {
  const { beacon, clock, lifecycle, pulse } = create();

  pulse.start();
  beacon.start();
  await settle();
  lifecycle.emit(BACKGROUND);

  expect(clock.pendingTimers()).toBe(0);

  lifecycle.emit({ phase: "unknown", interaction: "unknown" });

  expect(clock.pendingTimers()).toBe(1);

  lifecycle.emit(FOREGROUND);

  expect(clock.pendingTimers()).toBe(1);
});

test("TRIG-22 a return after less than minAway is skipped and still ends the absence, so an interval waits its full delay again", async () => {
  const { beacon, mock, clock, lifecycle, pulse, reasons } = create();

  pulse.start();
  beacon.start();
  clock.advance(50_000);
  lifecycle.emit(BACKGROUND);
  clock.advance(29_999);
  lifecycle.emit(FOREGROUND);
  await settle();

  expect(mock.stats().reads).toBe(0);

  clock.advance(59_999);
  await settle();

  expect(mock.stats().reads).toBe(0);

  clock.advance(1);
  await settle();

  expect(reasons()).toEqual(["interval"]);
});

test("TRIG-22 a return is not skipped when the clock was set back while the app was away, because nobody knows how long that was", async () => {
  const { beacon, clock, lifecycle, pulse, reasons } = create();

  pulse.start();
  beacon.start();
  lifecycle.emit(BACKGROUND);
  clock.suspend(60_000);
  clock.setNow(clock.now() - 3_600_000);
  lifecycle.emit(FOREGROUND);
  await settle();

  expect(reasons()).toEqual(["foreground"]);
});

test("TRIG-27 it subscribes to the state and the returns of the source, and stopping takes both back", async () => {
  const { beacon, mock } = createTestBeacon();
  const pulse = fakePulse();

  mock.answer({ document: deploy("update-2") });

  const stop = checkOn(beacon, {
    startup: false,
    triggers: [foreground({ source: pulse.source })],
  });

  expect(pulse.listeners()).toBe(0);

  beacon.start();

  expect(pulse.listeners()).toBe(2);

  stop();

  expect(pulse.listeners()).toBe(0);

  pulse.enter("background");
  pulse.returnToApp(null);
  await settle();

  expect(mock.stats().reads).toBe(0);
});
