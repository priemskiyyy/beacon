import * as browser from "src/triggers/browser";
import { expect, test } from "vitest";

test("the browser entry exports exactly its one trigger, which has the name of the React Native one", () => {
  expect(Object.keys(browser).sort()).toEqual(["reconnect"]);
});
