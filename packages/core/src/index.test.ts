import * as api from "src/index";
import { expect, test } from "vitest";

test("the package root exports exactly its supported runtime names", () => {
  expect(Object.keys(api).sort()).toEqual([
    "Beacon",
    "BeaconError",
    "compareIdentities",
    "createBootId",
    "keyValueJournalStorage",
    "minimumBuild",
    "newerRoute",
    "supportPolicy",
    "targetRoute",
  ]);
});
