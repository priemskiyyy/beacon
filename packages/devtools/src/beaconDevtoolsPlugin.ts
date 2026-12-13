import { BeaconDevtoolsPanel } from "src/BeaconDevtoolsPanel";
import type { BeaconDevtoolsPanelOptions } from "src/types/BeaconDevtoolsPanelOptions";
import type { BeaconDevtoolsTheme } from "src/types/BeaconDevtoolsTheme";
import { getPluginPanel } from "src/utils/internal/getPluginPanel";
import { mountPluginPanel } from "src/utils/internal/mountPluginPanel";

/**
 * The inspector as a plugin of TanStack Devtools, for `TanStackDevtoolsCore`
 * in any framework. The shell renders it in a pane with its own light or dark
 * theme, and closing the pane unmounts it. React has its own plugin at
 * `@priemskiyyy/beacon-devtools/react`.
 *
 * @example
 * ```ts
 * const plugin = beaconDevtoolsPlugin({ beacon, maxEvents: 500 });
 * ```
 */
export const beaconDevtoolsPlugin = (options: BeaconDevtoolsPanelOptions) => {
  const panel = getPluginPanel(options, BeaconDevtoolsPanel);

  return {
    id: "beacon",
    name: "Beacon",
    // The shell renders again on the same element whenever its theme, open state or layout changes.
    render: (
      element: HTMLElement,
      { theme }: { theme: BeaconDevtoolsTheme },
    ) => {
      mountPluginPanel(element, panel, theme);
    },
    destroy: () => {
      panel.unmount();
    },
  };
};
