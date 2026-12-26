import * as testing from "src/testing";
import { expect, test } from "vitest";

test("the testing entry exports exactly its conformance suites", () => {
  expect(Object.keys(testing).sort()).toEqual([
    "testJournalStorage",
    "testReleaseDriver",
    "testReleaseSource",
    "testRunningReader",
    "testUpdateMechanism",
    "testVersionStrategy",
  ]);
});
