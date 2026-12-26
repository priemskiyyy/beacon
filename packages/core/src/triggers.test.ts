import * as api from "src/triggers";
import { expect, test } from "vitest";

test("the triggers entry exports exactly its supported runtime names", () => {
  expect(Object.keys(api).sort()).toEqual([
    "checkOn",
    "foreground",
    "interval",
    "invalidation",
    "pulseForeground",
    "reachReconnect",
    "reconnect",
  ]);
});
