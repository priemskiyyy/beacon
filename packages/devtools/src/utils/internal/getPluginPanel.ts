import type { BeaconDevtoolsPanel } from "src/BeaconDevtoolsPanel";
import type { BeaconDevtoolsPanelOptions } from "src/types/BeaconDevtoolsPanelOptions";

type PluginPanel = Pick<BeaconDevtoolsPanel, "mount" | "unmount">;

// TanStack Devtools hosts create an inline plugin again on every render or
// configuration change, so each Beacon keeps one panel with the events it
// recorded. The React wrapper passes the class it imports by package name.
const panels = new WeakMap<object, PluginPanel>();

export const getPluginPanel = (
  options: BeaconDevtoolsPanelOptions,
  Panel: new (options: BeaconDevtoolsPanelOptions) => PluginPanel,
) => {
  const panel = panels.get(options.beacon) ?? new Panel(options);

  panels.set(options.beacon, panel);

  return panel;
};
