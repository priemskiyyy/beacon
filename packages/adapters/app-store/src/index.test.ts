import * as api from "src/index";
import { expect, test } from "vitest";

test("the package root exports exactly its supported runtime names", () => {
  expect(Object.keys(api).sort()).toEqual([
    "APP_STORE_DISTRIBUTION",
    "appStore",
    "appStoreHandoff",
    "appStoreLookup",
    "appleMarketingVersion",
    "appleVersion",
  ]);
});
