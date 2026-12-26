import { getWindow } from "src/utils/getWindow";
import { expect, onTestFinished, test, vi } from "vitest";

test("getWindow prefers the window it was given", () => {
  const target = { location: { reload: () => {} } };

  expect(getWindow(target)).toBe(target);
});

test("getWindow falls back to the global window", () => {
  const target = { location: { reload: () => {} } };

  vi.stubGlobal("window", target);
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });

  expect(getWindow(undefined)).toBe(target);
});

test("getWindow has no window in a server render", () => {
  expect(getWindow(undefined)).toBeNull();
});
