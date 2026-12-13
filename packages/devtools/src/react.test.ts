import { BeaconError } from "@priemskiyyy/beacon";
import { settle } from "@priemskiyyy/beacon/mock";
import { BeaconProvider } from "@priemskiyyy/beacon-react";
import { fireEvent, within } from "@testing-library/dom";
import { TanStackDevtools } from "@tanstack/react-devtools";
import type { TanStackDevtoolsReactPlugin } from "@tanstack/react-devtools";
import { act, cleanup, render } from "@testing-library/react";
import { StrictMode, createElement } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { createLabBeacon } from "src/beacon.fixture";
import type { LabBeacon } from "src/beacon.fixture";
import { getPanelHost, waitForPluginPane } from "src/panelHost.fixture";
import {
  BeaconDevtools,
  BeaconDevtoolsPanel,
  beaconDevtoolsPlugin,
} from "src/react";
import { spyOnBeacon } from "src/spyOnBeacon.fixture";
import type { BeaconDevtoolsPanelProps } from "src/types/BeaconDevtoolsPanelProps";
import type { BeaconDevtoolsProps } from "src/types/BeaconDevtoolsProps";

// The TanStack shell measures its panes, which jsdom cannot.
beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  localStorage.clear();
  vi.restoreAllMocks();
});

const tree = (
  beacon: LabBeacon,
  props: BeaconDevtoolsProps = { initialIsOpen: true },
  start = false,
) =>
  createElement(
    StrictMode,
    null,
    createElement(
      BeaconProvider,
      { beacon, start },
      createElement(BeaconDevtools, props),
    ),
  );

const inspector = (container: HTMLElement) => {
  const root = container.querySelector("[data-beacon-devtools]")?.shadowRoot
    ?.firstElementChild;

  if (!(root instanceof HTMLElement)) {
    throw new Error("Expected the devtools root inside the shadow root");
  }

  return within(root);
};

const eventTypes = (container: HTMLElement) =>
  Array.from(
    inspector(container)
      .getByLabelText("Event timeline")
      .querySelectorAll(".event-type"),
    (type) => type.textContent,
  );

test("Strict Mode mounts one inspector for the provider's Beacon, and unmounting leaves no listener behind", () => {
  const { beacon, mock, commands } = createLabBeacon();
  const spy = spyOnBeacon(beacon);
  const view = render(tree(spy.beacon));

  expect(
    view.container.querySelectorAll("[data-beacon-devtools]"),
  ).toHaveLength(1);
  expect(
    inspector(view.container).getByRole("complementary", {
      name: "Beacon devtools",
    }).tagName,
  ).toBe("ASIDE");
  expect(spy.live).toMatchObject({
    status: 1,
    events: 1,
    diagnostics: 1,
    routes: 3,
  });

  // The wrapper observes: nothing starts, reads or runs.
  expect(beacon.status.get()).toEqual({ state: "idle" });
  expect(mock.stats().reads).toBe(0);
  expect(commands).toEqual({ reloads: 0, prefetches: 0, downloads: 0 });

  view.unmount();

  expect(spy.subscriptions()).toBe(0);
  expect(view.container.querySelector("[data-beacon-devtools]")).toBeNull();
});

test("the wrapper follows what the provider holds: a session it starts, and then a replaced Beacon", async () => {
  const first = createLabBeacon();
  const second = createLabBeacon();
  const firstSpy = spyOnBeacon(first.beacon);
  const secondSpy = spyOnBeacon(second.beacon);
  const view = render(tree(firstSpy.beacon, { initialIsOpen: true }, true));

  await settle();

  // Strict Mode may start the session more than once; the header says whichever number stands.
  const sessionOf = (beacon: LabBeacon) => {
    const status = beacon.status.get();

    if (status.state !== "running") {
      throw new Error("Expected a running session.");
    }

    return status.session;
  };

  expect(inspector(view.container).getByRole("banner").textContent).toContain(
    `running, session ${sessionOf(first.beacon)}`,
  );

  view.rerender(tree(secondSpy.beacon, { initialIsOpen: true }, true));
  await settle();

  expect(
    view.container.querySelectorAll("[data-beacon-devtools]"),
  ).toHaveLength(1);
  expect(firstSpy.subscriptions()).toBe(0);
  expect(secondSpy.live).toMatchObject({ status: 1, events: 1, routes: 3 });
  expect(inspector(view.container).getByRole("banner").textContent).toContain(
    `running, session ${sessionOf(second.beacon)}`,
  );

  view.unmount();
  expect(secondSpy.subscriptions()).toBe(0);
});

test("a rerender keeps the mounted inspector and its state, and a new maxEvents trims what it keeps", async () => {
  const lab = createLabBeacon();
  const view = render(tree(lab.beacon, { initialIsOpen: true }, true));

  lab.answer();
  await lab.beacon.check();
  await settle();

  const search = () =>
    inspector(view.container).getByRole("searchbox", { name: "Filter events" });

  fireEvent.input(search(), { target: { value: "read" } });
  expect(eventTypes(view.container).length).toBeGreaterThan(3);

  view.rerender(tree(lab.beacon, { initialIsOpen: true, maxEvents: 3 }, true));
  await settle();

  expect(
    view.container.querySelectorAll("[data-beacon-devtools]"),
  ).toHaveLength(1);
  expect(search()).toHaveProperty("value", "read");
  expect(eventTypes(view.container).length).toBeLessThanOrEqual(3);
  expect(inspector(view.container).getByText(/ \/ 3$/)).toBeTruthy();
  view.unmount();
});

test("without props the inspector starts closed and opens from its launcher", () => {
  const { beacon } = createLabBeacon();
  const view = render(tree(beacon, {}));

  expect(inspector(view.container).queryByRole("complementary")).toBeNull();
  fireEvent.click(
    inspector(view.container).getByRole("button", {
      name: "Open Beacon devtools",
    }),
  );
  expect(inspector(view.container).getByRole("complementary")).toBeTruthy();
  view.unmount();
});

test("outside a BeaconProvider the wrapper says so with a BeaconError", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});

  expect(() => render(createElement(BeaconDevtools))).toThrow(BeaconError);
  expect(() => render(createElement(BeaconDevtools))).toThrow(/BeaconProvider/);
});

const panelTree = (beacon: LabBeacon, props: BeaconDevtoolsPanelProps = {}) =>
  createElement(
    StrictMode,
    null,
    createElement(
      BeaconProvider,
      { beacon },
      createElement(BeaconDevtoolsPanel, props),
    ),
  );

test("Strict Mode embeds one panel for the provider's Beacon, a new theme restyles the same host, and unmounting removes it with every listener", () => {
  const { beacon } = createLabBeacon();
  const spy = spyOnBeacon(beacon);
  const view = render(panelTree(spy.beacon, { theme: "dark" }));
  const { host } = getPanelHost(view.container);

  expect(
    view.container.querySelectorAll("[data-beacon-devtools]"),
  ).toHaveLength(1);
  expect(host.getAttribute("data-theme")).toBe("dark");
  expect(spy.live).toMatchObject({ status: 1, events: 1, diagnostics: 1 });

  view.rerender(panelTree(spy.beacon, { theme: "light" }));
  expect(getPanelHost(view.container).host).toBe(host);
  expect(host.getAttribute("data-theme")).toBe("light");

  view.rerender(panelTree(spy.beacon));
  expect(getPanelHost(view.container).host).toBe(host);
  expect(host.hasAttribute("data-theme")).toBe(false);

  view.unmount();
  expect(host.isConnected).toBe(false);
  expect(spy.subscriptions()).toBe(0);
});

test("the panel follows a Beacon the provider replaces and a new maxEvents", async () => {
  const first = createLabBeacon();
  const second = createLabBeacon();
  const firstSpy = spyOnBeacon(first.beacon);
  const secondSpy = spyOnBeacon(second.beacon);
  const view = render(panelTree(firstSpy.beacon));

  first.beacon.start();
  await settle();

  const rows = () =>
    getPanelHost(view.container)
      .view.getByLabelText("Event timeline")
      .querySelectorAll(".event").length;

  expect(rows()).toBeGreaterThan(1);
  view.rerender(panelTree(firstSpy.beacon, { maxEvents: 1 }));
  await settle();
  expect(rows()).toBe(1);

  view.rerender(panelTree(secondSpy.beacon, { maxEvents: 1 }));
  expect(firstSpy.subscriptions()).toBe(0);
  expect(secondSpy.live).toMatchObject({ status: 1, events: 1 });
  view.unmount();
  expect(secondSpy.subscriptions()).toBe(0);
});

test("the plugin renders the panel in a pane of the TanStack shell with the shell's theme, and unmounting the shell releases it", async () => {
  const { beacon } = createLabBeacon();
  const spy = spyOnBeacon(beacon);

  const plugin: TanStackDevtoolsReactPlugin = beaconDevtoolsPlugin({
    beacon: spy.beacon,
  });

  const view = render(
    createElement(TanStackDevtools, {
      config: { defaultOpen: true, theme: "dark" },
      plugins: [{ ...plugin, defaultOpen: true }],
    }),
  );

  const pane = await waitForPluginPane("beacon");

  expect(pane.host.getAttribute("data-theme")).toBe("dark");
  expect(document.querySelectorAll("[data-beacon-devtools]")).toHaveLength(1);

  beacon.start();
  await settle();
  expect(pane.view.getByRole("banner").textContent).toContain(
    "running, session 1",
  );

  view.unmount();
  expect(pane.host.isConnected).toBe(false);
  expect(spy.subscriptions()).toBe(0);
});

test("a plugin created again on every render keeps its panel", async () => {
  const { beacon } = createLabBeacon();

  const Shell = () =>
    createElement(TanStackDevtools, {
      config: { defaultOpen: true },
      plugins: [{ ...beaconDevtoolsPlugin({ beacon }), defaultOpen: true }],
    });

  const view = render(createElement(Shell));
  const { host } = await waitForPluginPane("beacon");

  view.rerender(createElement(Shell));
  await act(async () => {});

  expect(host.isConnected).toBe(true);
  expect((await waitForPluginPane("beacon")).host).toBe(host);
});

test("a plugin for another Beacon replaces the panel", async () => {
  const first = createLabBeacon();
  const second = createLabBeacon();

  const Shell = ({ beacon }: { beacon: LabBeacon }) =>
    createElement(TanStackDevtools, {
      config: { defaultOpen: true },
      plugins: [{ ...beaconDevtoolsPlugin({ beacon }), defaultOpen: true }],
    });

  const view = render(createElement(Shell, { beacon: first.beacon }));
  const { host } = await waitForPluginPane("beacon");

  view.rerender(createElement(Shell, { beacon: second.beacon }));

  await vi.waitFor(async () => {
    const { pane } = await waitForPluginPane("beacon");

    expect(host.isConnected).toBe(false);
    expect(pane.querySelectorAll("[data-beacon-devtools]")).toHaveLength(1);
  });
});

test("closing the plugin's tab unmounts the panel, although the shell keeps its component, and reopening it mounts the panel again", async () => {
  const { beacon } = createLabBeacon();
  const spy = spyOnBeacon(beacon);

  render(
    createElement(TanStackDevtools, {
      config: { defaultOpen: true },
      plugins: [
        { ...beaconDevtoolsPlugin({ beacon: spy.beacon }), defaultOpen: true },
      ],
    }),
  );

  const { host } = await waitForPluginPane("beacon");
  const close = document.querySelector('button[aria-label="Close Beacon"]');

  if (!(close instanceof HTMLButtonElement)) {
    throw new Error("Expected the button that closes the Beacon tab");
  }

  await act(async () => close.click());
  expect(host.isConnected).toBe(false);
  expect(spy.subscriptions()).toBe(0);

  const reopen = Array.from(document.querySelectorAll("button")).find(
    (button) => button.textContent === "Beacon",
  );

  if (reopen === undefined) {
    throw new Error("Expected the button that opens the Beacon tab");
  }

  await act(async () => reopen.click());

  const reopened = await waitForPluginPane("beacon");

  expect(reopened.host).not.toBe(host);
  expect(document.querySelectorAll("[data-beacon-devtools]")).toHaveLength(1);
  expect(spy.live).toMatchObject({ status: 1, events: 1, diagnostics: 1 });
});
