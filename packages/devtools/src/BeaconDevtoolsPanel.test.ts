import { settle } from "@priemskiyyy/beacon/mock";
import { fireEvent } from "@testing-library/dom";
import { afterEach, expect, test } from "vitest";

import { createLabBeacon } from "src/beacon.fixture";
import { BeaconDevtoolsPanel } from "src/BeaconDevtoolsPanel";
import { getPanelHost } from "src/panelHost.fixture";
import { spyOnBeacon } from "src/spyOnBeacon.fixture";

afterEach(() => {
  document.body.replaceChildren();
  localStorage.clear();
});

const createContainer = () =>
  document.body.appendChild(document.createElement("div"));

const rowCount = (container: HTMLElement) =>
  getPanelHost(container)
    .view.getByLabelText("Event timeline")
    .querySelectorAll(".event").length;

test("the panel shows the inspector in its container with none of the floating panel's controls, and records while mounted", async () => {
  const { beacon, mock, commands } = createLabBeacon();
  const container = createContainer();
  const panel = new BeaconDevtoolsPanel({ beacon });

  panel.mount(container);

  const { root, view } = getPanelHost(container);

  expect(root.getAttribute("aria-label")).toBe("Beacon devtools");
  expect(root.className).toBe("embedded");
  expect(view.getByRole("button", { name: "Check now" })).toBeTruthy();
  expect(view.getByRole("button", { name: /^Overview/ })).toBeTruthy();
  expect(
    view.queryByRole("button", { name: "Open Beacon devtools" }),
  ).toBeNull();
  expect(view.queryByRole("button", { name: "Close devtools" })).toBeNull();
  expect(view.queryByRole("button", { name: /^Dock to/ })).toBeNull();
  expect(view.queryByRole("separator")).toBeNull();
  // It reads as the floating panel does: nothing starts, reads or runs, and nothing is stored.
  expect(beacon.status.get()).toEqual({ state: "idle" });
  expect(mock.stats().reads).toBe(0);
  expect(commands).toEqual({ reloads: 0, prefetches: 0, downloads: 0 });

  beacon.start();
  await settle();
  expect(rowCount(container)).toBeGreaterThan(0);
  expect(view.getByRole("banner").textContent).toContain("running, session 1");
  expect(localStorage.length).toBe(0);
  panel.unmount();
});

test("mounting into the same container again applies the theme to the same host and keeps what it shows, and no theme follows the system", () => {
  const { beacon } = createLabBeacon();
  const container = createContainer();
  const panel = new BeaconDevtoolsPanel({ beacon });

  panel.mount(container, { theme: "dark" });

  const { host, view } = getPanelHost(container);

  const search = () => view.getByRole("searchbox", { name: "Filter events" });

  expect(host.getAttribute("data-theme")).toBe("dark");
  fireEvent.input(search(), { target: { value: "read" } });

  panel.mount(container, { theme: "light" });
  expect(container.childElementCount).toBe(1);
  expect(getPanelHost(container).host).toBe(host);
  expect(host.getAttribute("data-theme")).toBe("light");
  expect(search()).toHaveProperty("value", "read");

  panel.mount(container);
  expect(host.hasAttribute("data-theme")).toBe(false);
  expect(search()).toHaveProperty("value", "read");
  panel.unmount();
});

test("mounting into another container moves the panel there with what it recorded, and lets go of the first", async () => {
  const { beacon } = createLabBeacon();
  const spy = spyOnBeacon(beacon);
  const first = createContainer();
  const second = createContainer();
  const panel = new BeaconDevtoolsPanel({ beacon: spy.beacon });

  panel.mount(first, { theme: "dark" });

  const stale = getPanelHost(first);

  beacon.start();
  await settle();

  const recorded = rowCount(first);

  panel.mount(second);
  expect(first.childElementCount).toBe(0);
  expect(stale.host.shadowRoot?.childElementCount).toBe(0);
  expect(getPanelHost(second).host.hasAttribute("data-theme")).toBe(false);
  expect(rowCount(second)).toBe(recorded);
  expect(spy.live).toMatchObject({ status: 1, events: 1, diagnostics: 1 });

  beacon.stop();
  await settle();
  expect(rowCount(second)).toBeGreaterThan(recorded);
  panel.unmount();
});

test("unmounting removes the host and every subscription, twice is harmless, and a later mount shows the events again", async () => {
  const { beacon } = createLabBeacon();
  const spy = spyOnBeacon(beacon);
  const container = createContainer();
  const panel = new BeaconDevtoolsPanel({ beacon: spy.beacon });

  panel.mount(container);
  beacon.start();
  await settle();

  const recorded = rowCount(container);

  panel.unmount();
  panel.unmount();
  expect(container.childElementCount).toBe(0);
  expect(spy.subscriptions()).toBe(0);

  panel.mount(container);
  expect(rowCount(container)).toBe(recorded);
  panel.unmount();
  expect(spy.subscriptions()).toBe(0);
});

test("setBeacon follows another Beacon and lets go of the first, and setMaxEvents trims what is kept", async () => {
  const first = createLabBeacon();
  const second = createLabBeacon();
  const firstSpy = spyOnBeacon(first.beacon);
  const container = createContainer();

  const panel = new BeaconDevtoolsPanel({
    beacon: firstSpy.beacon,
    maxEvents: 10,
  });

  panel.mount(container);
  first.beacon.start();
  await settle();
  expect(rowCount(container)).toBeGreaterThan(1);

  panel.setMaxEvents(1);
  await settle();
  expect(rowCount(container)).toBe(1);

  panel.setBeacon(second.beacon);
  expect(firstSpy.subscriptions()).toBe(0);
  expect(
    getPanelHost(container).view.getByRole("banner").textContent,
  ).toContain("idle");
  panel.unmount();
});
