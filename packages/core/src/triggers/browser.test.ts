import * as browser from "src/triggers/browser";
import { expect, test } from "vitest";

test("the browser entry exports exactly its two triggers, which have the names of the React Native ones", () => {
  expect(Object.keys(browser).sort()).toEqual(["foreground", "reconnect"]);
});
