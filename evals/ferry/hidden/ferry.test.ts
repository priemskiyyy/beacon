import type { ReserveResult } from "@priemskiyyy/beacon";
import { settle } from "@priemskiyyy/beacon/mock";
import { createUpdates } from "src/createUpdates";
import type { Ferry, Parcel } from "src/ferry";
import { expect, test, vi } from "vitest";

type State = {
  has: Parcel | null;
  isDown: boolean;
  hasRoom: boolean;
  aboard: string | null;
  runs: string | null;
};

const arrive = (state: Partial<State> = {}) => {
  const now: State = {
    has: { id: "p_2", mandatory: false },
    isDown: false,
    hasRoom: true,
    aboard: null,
    runs: "p_1",
    ...state,
  };

  const listeners = new Set<(id: string) => void>();
  const dock = vi.fn(async () => {});
  const load = vi.fn(async () => now.hasRoom);
  let gate = Promise.resolve();

  const ferry: Ferry = {
    look: async () => {
      if (now.isDown) {
        throw new Error("The harbour does not answer.");
      }

      return now.has;
    },
    load,
    getAboard: async () => {
      await gate;

      return now.aboard;
    },
    onAboard: (listener) => listeners.add(listener),
    offAboard: (listener) => listeners.delete(listener),
    dock,
    running: () => now.runs,
  };

  return {
    ferry,
    dock,
    load,
    listeners,
    now,
    comeAboard: (id: string) => {
      now.aboard = id;
      listeners.forEach((listener) => listener(id));
    },
    /** Holds what the ferry says is aboard until the function it answers is called. */
    hold: () => {
      let release = () => {};

      gate = new Promise((resolve) => {
        release = resolve;
      });

      return () => release();
    },
  };
};

const open = async (state?: Partial<State>) => {
  const harbour = arrive(state);
  const beacon = createUpdates({ ferry: harbour.ferry });

  await settle();
  await beacon.check();

  const route = beacon.route("ferry");

  return { ...harbour, beacon, route };
};

const getReady = async (state?: Partial<State>) => {
  const opened = await open(state);

  opened.comeAboard("p_2");
  await settle();

  const { prepared } = opened.route.state.get();

  if (prepared.status !== "ready") {
    throw new Error("Nothing is ready.");
  }

  return { ...opened, prepared: prepared.value };
};

test("a newer version is offered by its id, and the one that runs is known by its own", async () => {
  const { beacon, route } = await open();
  const { bundle, native } = beacon.running.get();

  expect(route.state.get().observation).toMatchObject({
    status: "available",
    offer: { release: { identity: { status: "known", value: "p_2" } } },
  });
  expect(
    [bundle, native].some(
      (fact) =>
        fact.state === "known" &&
        fact.release.identity.status === "known" &&
        fact.release.identity.value === "p_1",
    ),
  ).toBe(true);
});

test("a version without an id is not given one", async () => {
  const { beacon, route } = await open({
    has: { mandatory: false },
    runs: null,
  });

  const { observation } = route.state.get();
  const { bundle, native } = beacon.running.get();

  if (observation.status === "available") {
    expect(observation.offer.release.identity.status).toBe("unknown");
  }

  for (const fact of [bundle, native]) {
    expect(fact).not.toMatchObject({
      release: { identity: { status: "known" } },
    });
  }
});

test("a harbour that does not answer is a check that failed, and nothing newer is none", async () => {
  const down = await open({ isDown: true });
  const empty = await open({ has: null });

  expect(down.route.state.get().check.state).toBe("failed");
  expect(down.route.state.get().observation.status).toBe("unknown");
  expect(empty.route.state.get().observation.status).toBe("none");
});

test("a load without room is not accepted, and nothing is ready", async () => {
  const { route } = await open({ hasRoom: false });
  const { observation } = route.state.get();

  if (observation.status !== "available") {
    throw new Error("Nothing is offered.");
  }

  const outcome = await route.load({ offer: observation.offer });

  expect(outcome.status).not.toBe("accepted");
  expect(outcome.status).not.toBe("indeterminate");
  expect(route.state.get().prepared.status).not.toBe("ready");
});

test("a ferry that has set off is not there yet, and a version is ready once it is", async () => {
  const { route, load, comeAboard } = await open();
  const { observation } = route.state.get();

  if (observation.status !== "available") {
    throw new Error("Nothing is offered.");
  }

  route.load({ offer: observation.offer });
  await settle();

  expect(load).toHaveBeenCalledWith("p_2");
  expect(route.state.get().prepared.status).not.toBe("ready");

  comeAboard("p_2");
  await settle();

  expect(route.state.get().prepared).toMatchObject({
    status: "ready",
    value: { release: { identity: { value: "p_2" } } },
  });
});

test("a version that came aboard before the start is ready without a check or a load", async () => {
  const harbour = arrive({ aboard: "p_2" });
  const beacon = createUpdates({ ferry: harbour.ferry });

  await settle();

  expect(beacon.route("ferry").state.get().prepared.status).toBe("ready");
  expect(harbour.load).not.toHaveBeenCalled();
});

test("a form with something in it keeps the app from starting again, and is asked for nothing else", async () => {
  const { beacon, route, prepared, dock } = await getReady();

  const reserve = vi.fn(
    () => ({ status: "blocked", code: "unsaved-form" }) satisfies ReserveResult,
  );

  beacon.disruptions.register({ name: "form", reserve });

  await expect(route.dock({ prepared })).resolves.toMatchObject({
    status: "blocked",
  });
  expect(dock).not.toHaveBeenCalled();
  expect(route.capabilities.load.impacts).toContain(
    "may-activate-on-next-start",
  );
});

test("another version aboard than the one somebody agreed to does not start the app", async () => {
  const { route, prepared, dock, now } = await getReady();

  now.aboard = "p_3";

  const outcome = await route.dock({ prepared });

  expect(outcome.status).not.toBe("accepted");
  expect(dock).not.toHaveBeenCalled();
});

test("the app does not start again for somebody who left while the ferry was asked", async () => {
  const { beacon, route, prepared, dock, hold } = await getReady();
  const release = hold();

  route.dock({ prepared });
  await settle();
  beacon.stop();
  release();
  await settle();

  expect(dock).not.toHaveBeenCalled();
});

test("the version that somebody agreed to starts the app once", async () => {
  const { route, prepared, dock } = await getReady();

  await expect(route.dock({ prepared })).resolves.toMatchObject({
    status: "accepted",
  });
  await route.dock({ prepared });

  expect(dock).toHaveBeenCalledTimes(1);
});

test("a Beacon that stops takes back its own listener, and no other", async () => {
  const harbour = arrive();
  const own = vi.fn();

  harbour.ferry.onAboard(own);

  const beacon = createUpdates({ ferry: harbour.ferry });

  await settle();
  beacon.stop();
  harbour.comeAboard("p_2");

  expect(own).toHaveBeenCalledTimes(1);
  expect(harbour.listeners.size).toBe(1);
});
