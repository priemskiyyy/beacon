import type { BeaconDevtoolsPanel } from "src/BeaconDevtoolsPanel";
import type { BeaconDevtoolsTheme } from "src/types/BeaconDevtoolsTheme";

type PluginPanel = Pick<BeaconDevtoolsPanel, "mount" | "unmount">;

// TanStack Devtools renders a plugin for another Beacon into the same pane
// without destroying the previous plugin.
const mountedPanels = new WeakMap<HTMLElement, PluginPanel>();

export const mountPluginPanel = (
  container: HTMLElement,
  panel: PluginPanel,
  theme: BeaconDevtoolsTheme,
) => {
  const mounted = mountedPanels.get(container);

  if (mounted !== panel) {
    mounted?.unmount();
  }

  mountedPanels.set(container, panel);
  panel.mount(container, { theme });
};
