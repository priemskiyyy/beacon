import { expect, test } from "vitest";

import { embeddedStyles, styles } from "src/styles";

test("the host's inherited styles stop at the shadow boundary, before anything of the panel's own is set", () => {
  const host = /:host\s*\{([^}]*)\}/.exec(styles)?.[1];

  // A shadow root shields the panel from the host's selectors, but not from what the host element passes down by inheritance.
  expect(host?.trim().startsWith("all: initial;")).toBe(true);
  expect(host).toContain("direction: ltr");
  expect(host).toContain("font: var(--font)");
});

test("the light palette is for a host themed light, and for an unthemed one when the system prefers light, never for one themed dark", () => {
  const light = /:host\(\[data-theme="light"\]\)\s*\{([^}]*)\}/.exec(
    styles,
  )?.[1];

  const preferred =
    /@media \(prefers-color-scheme: light\)\s*\{\s*:host\(:not\(\[data-theme="dark"\]\)\)\s*\{([^}]*)\}/.exec(
      styles,
    )?.[1];

  expect(light).toContain("--bg: #ffffff");
  expect(light).toContain("color-scheme: light");
  expect(preferred).toBe(light);
});

test("the embedded panel fills the element it is mounted into", () => {
  expect(embeddedStyles).toMatch(/:host\s*\{\s*height: 100%;\s*\}/);
  expect(/\.embedded\s*\{([^}]*)\}/.exec(embeddedStyles)?.[1]).toContain(
    "height: 100%",
  );
});
