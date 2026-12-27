import type { Parcel } from "src/ferry";
import { expect, test } from "vitest";

test("a parcel is plain data", () => {
  const parcel: Parcel = { id: "p_1", mandatory: false };

  expect(JSON.parse(JSON.stringify(parcel))).toEqual(parcel);
});
