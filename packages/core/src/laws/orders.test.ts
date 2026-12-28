import { ACTS } from "src/laws/listActs.fixture";
import { listOrders } from "src/laws/listOrders.fixture";
import { playStory } from "src/laws/playStory.fixture";
import type { Act } from "src/laws/types/Act";
import type { Story } from "src/laws/types/Story";
import { expect, test } from "vitest";

/*
 * Every short order, and not only the ones that a generator likes: Beacon.model.test.ts plays long random
 * traces from outside, and this one plays all short ones, also from inside of each callback.
 *
 * BEACON_DEPTH says how long the orders are. Each step more takes about twenty times longer.
 */
const DEPTH = Number.parseInt(process.env["BEACON_DEPTH"] ?? "2", 10);

/** The orders of the night take minutes. */
const PATIENCE = { timeout: 3_000_000 };

/** Where the short orders begin: three acts alone hardly get to a command that runs. */
const BEGINNINGS: { acts: Act[] }[] = [
  { acts: [] },
  { acts: ["start", "check"] },
  { acts: ["start", "check", "a newer build"] },
  { acts: ["start", "check", "a newer build", "reload"] },
  { acts: ["start", "prepare", "reload", "accept"] },
  {
    acts: [
      "start",
      "check",
      "a newer build",
      "storage hangs",
      "reload",
      "give up",
    ],
  },
];

const expectPromises = async (story: Story) => {
  const { broken, callbacks } = await playStory(story);

  if (broken !== null) {
    expect.fail(`${broken}: ${JSON.stringify(story)}`);
  }

  return callbacks;
};

// The same acts, once for each thing that each callback of theirs can do.
const playInside = async (acts: Act[]) => {
  const callbacks = await expectPromises({ acts, inside: null });

  for (let at = 0; at < callbacks; at += 1) {
    for (const act of ACTS) {
      await expectPromises({ acts, inside: { at, act } });
    }
  }
};

test.each(BEGINNINGS)(
  "every order after $acts keeps every promise",
  PATIENCE,
  async ({ acts }) => {
    for (const order of listOrders(ACTS, DEPTH)) {
      await expectPromises({ acts: [...acts, ...order], inside: null });
    }
  },
);

test.each(BEGINNINGS)(
  "whatever is done inside any callback after $acts keeps every promise",
  PATIENCE,
  async ({ acts }) => {
    for (const order of listOrders(ACTS, DEPTH - 1)) {
      await playInside([...acts, ...order]);
    }
  },
);
