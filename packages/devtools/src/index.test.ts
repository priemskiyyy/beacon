import * as api from "src/index";
import * as react from "src/react";
import { expect, test } from "vitest";

test("every entry exports exactly its public runtime names", () => {
  expect(Object.keys(api)).toEqual([
    "BeaconDevtools",
    "BeaconDevtoolsPanel",
    "beaconDevtoolsPlugin",
  ]);
  expect(Object.keys(react)).toEqual([
    "BeaconDevtools",
    "BeaconDevtoolsPanel",
    "beaconDevtoolsPlugin",
  ]);
});
