import { settle } from "@priemskiyyy/beacon/mock";
import { TanStackDevtoolsCore } from "@tanstack/devtools";
import type { TanStackDevtoolsPlugin } from "@tanstack/devtools";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { createLabBeacon } from "src/beacon.fixture";
import { beaconDevtoolsPlugin } from "src/beaconDevtoolsPlugin";
import { waitForPluginPane } from "src/panelHost.fixture";
import { spyOnBeacon } from "src/spyOnBeacon.fixture";

// The shell measures its panes, which jsdom cannot.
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
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  localStorage.clear();
});

test("the plugin renders the panel in a pane of the TanStack shell with the shell's theme, and the shell's unmount releases it", async () => {
  const { beacon } = createLabBeacon();
  const spy = spyOnBeacon(beacon);

  const plugin: TanStackDevtoolsPlugin = beaconDevtoolsPlugin({
    beacon: spy.beacon,
  });

  const shell = new TanStackDevtoolsCore({
    config: { defaultOpen: true, theme: "dark" },
    plugins: [{ ...plugin, defaultOpen: true }],
  });

  shell.mount(document.body.appendChild(document.createElement("div")));

  const { pane, host, view } = await waitForPluginPane("beacon");

  expect(plugin.name).toBe("Beacon");
  expect(host.getAttribute("data-theme")).toBe("dark");
  expect(pane.querySelectorAll("[data-beacon-devtools]")).toHaveLength(1);

  beacon.start();
  await settle();
  expect(view.getByRole("banner").textContent).toContain("running, session 1");

  shell.unmount();
  expect(host.isConnected).toBe(false);
  expect(spy.subscriptions()).toBe(0);
});

test("a plugin for another Beacon replaces the panel in the pane", async () => {
  const first = createLabBeacon();
  const second = createLabBeacon();

  const shell = new TanStackDevtoolsCore({
    config: { defaultOpen: true },
    plugins: [
      { ...beaconDevtoolsPlugin({ beacon: first.beacon }), defaultOpen: true },
    ],
  });

  shell.mount(document.body.appendChild(document.createElement("div")));

  const { host } = await waitForPluginPane("beacon");
  const next = beaconDevtoolsPlugin({ beacon: second.beacon });
  const render = vi.spyOn(next, "render");

  shell.setConfig({ plugins: [{ ...next, defaultOpen: true }] });
  await vi.waitFor(() => expect(render).toHaveBeenCalled());

  const { pane } = await waitForPluginPane("beacon");

  expect(pane.querySelectorAll("[data-beacon-devtools]")).toHaveLength(1);
  expect(host.isConnected).toBe(false);

  shell.unmount();
});

test("a plugin created again for the same Beacon keeps one panel in the pane", async () => {
  const { beacon } = createLabBeacon();

  const shell = new TanStackDevtoolsCore({
    config: { defaultOpen: true },
    plugins: [{ ...beaconDevtoolsPlugin({ beacon }), defaultOpen: true }],
  });

  shell.mount(document.body.appendChild(document.createElement("div")));

  const { host } = await waitForPluginPane("beacon");
  const next = beaconDevtoolsPlugin({ beacon });
  const render = vi.spyOn(next, "render");

  shell.setConfig({ plugins: [{ ...next, defaultOpen: true }] });
  await vi.waitFor(() => expect(render).toHaveBeenCalled());

  const { pane } = await waitForPluginPane("beacon");

  expect([...pane.querySelectorAll("[data-beacon-devtools]")]).toEqual([host]);

  shell.unmount();
});
