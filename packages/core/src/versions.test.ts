import * as versions from "src/versions";
import { expect, test } from "vitest";

test("the versions entry exports exactly its strategies", () => {
  expect(Object.keys(versions).sort()).toEqual(["custom", "integer", "semver"]);
});
