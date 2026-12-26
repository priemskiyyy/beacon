import * as mock from "src/mock";
import { expect, test } from "vitest";

test("the mock entry exports exactly its helpers", () => {
  expect(Object.keys(mock).sort()).toEqual([
    "createGate",
    "createMockJournalStorage",
    "createMockSource",
    "createTestClock",
    "settle",
  ]);
});
