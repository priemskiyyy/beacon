import {
  BeaconDevtools as Devtools,
  BeaconDevtoolsPanel as DevtoolsPanel,
} from "@priemskiyyy/beacon-devtools";
import { useBeacon } from "@priemskiyyy/beacon-react";
import { createElement, useCallback, useEffect, useState } from "react";

import type { BeaconDevtoolsPanelOptions } from "src/types/BeaconDevtoolsPanelOptions";
import type { BeaconDevtoolsPanelProps } from "src/types/BeaconDevtoolsPanelProps";
import type { BeaconDevtoolsProps } from "src/types/BeaconDevtoolsProps";
import type { BeaconDevtoolsTheme } from "src/types/BeaconDevtoolsTheme";
import { DEFAULT_MAX_EVENTS } from "src/utils/constants/defaults";
import { getPluginPanel } from "src/utils/internal/getPluginPanel";

export type { BeaconDevtoolsPanelProps } from "src/types/BeaconDevtoolsPanelProps";
export type { BeaconDevtoolsProps } from "src/types/BeaconDevtoolsProps";

/**
 * Mounts the inspector for the nearest `BeaconProvider` and follows its
 * Beacon. It renders an empty host element on the server, starts nothing, and
 * removes the inspector when it unmounts. It is for the web: it needs a DOM.
 *
 * @example
 * ```tsx
 * <BeaconProvider beacon={beacon}>
 *   <Application />
 *   {import.meta.env.DEV ? <BeaconDevtools /> : null}
 * </BeaconProvider>
 * ```
 */
export const BeaconDevtools = ({
  initialIsOpen = false,
  maxEvents = DEFAULT_MAX_EVENTS,
}: BeaconDevtoolsProps) => {
  const beacon = useBeacon();

  const [devtools] = useState(
    () => new Devtools({ beacon, initialIsOpen, maxEvents }),
  );

  useEffect(() => {
    devtools.setBeacon(beacon);
  }, [devtools, beacon]);

  useEffect(() => {
    devtools.setMaxEvents(maxEvents);
  }, [devtools, maxEvents]);

  // Stable, so a rerender keeps the mounted inspector. React 19 calls the returned cleanup, never this with null.
  const mountInHost = useCallback(
    (element: HTMLDivElement) => {
      devtools.mount(element);

      return devtools.unmount;
    },
    [devtools],
  );

  return createElement("div", {
    ref: mountInHost,
    "data-beacon-devtools": "",
  });
};

type PanelHostProps = {
  panel: Pick<DevtoolsPanel, "mount" | "unmount">;
  theme: BeaconDevtoolsTheme | undefined;
};

// A new theme mounts into the same element again, which only restyles the panel.
const PanelHost = ({ panel, theme }: PanelHostProps) => {
  const [element, setElement] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    if (element === null) {
      return;
    }

    panel.mount(element, { theme });
  }, [panel, element, theme]);

  useEffect(() => panel.unmount, [panel]);

  return createElement("div", { ref: setElement, style: { height: "100%" } });
};

/**
 * Embeds the inspector for the nearest `BeaconProvider` in the element it
 * renders, which it fills, and follows its Beacon. It has no launcher, close
 * button, dock or resize handle. It renders an empty element on the server
 * and removes the inspector when it unmounts.
 *
 * @example
 * ```tsx
 * <BeaconProvider beacon={beacon}>
 *   <BeaconDevtoolsPanel theme="dark" />
 * </BeaconProvider>
 * ```
 */
export const BeaconDevtoolsPanel = ({
  maxEvents = DEFAULT_MAX_EVENTS,
  theme,
}: BeaconDevtoolsPanelProps) => {
  const beacon = useBeacon();
  const [panel] = useState(() => new DevtoolsPanel({ beacon, maxEvents }));

  useEffect(() => {
    panel.setBeacon(beacon);
  }, [panel, beacon]);

  useEffect(() => {
    panel.setMaxEvents(maxEvents);
  }, [panel, maxEvents]);

  return createElement(PanelHost, { panel, theme });
};

/**
 * The inspector as a plugin of `@tanstack/react-devtools`. It takes the
 * Beacon itself, since the shell is often rendered outside the
 * `BeaconProvider`. The shell renders it in a pane with its own light or dark
 * theme, and closing the pane unmounts it.
 *
 * @example
 * ```tsx
 * const plugins = [beaconDevtoolsPlugin({ beacon })];
 * ```
 */
export const beaconDevtoolsPlugin = (options: BeaconDevtoolsPanelOptions) => {
  // One panel for the plugin's life: the shell keeps a closed pane's component mounted and only calls destroy.
  const panel = getPluginPanel(options, DevtoolsPanel);

  return {
    id: "beacon",
    name: "Beacon",
    render: (
      _element: HTMLElement,
      { theme }: { theme: BeaconDevtoolsTheme },
    ) => createElement(PanelHost, { panel, theme }),
    destroy: () => {
      panel.unmount();
    },
  };
};
