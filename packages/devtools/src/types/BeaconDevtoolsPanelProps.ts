import type { BeaconDevtoolsPanelOptions } from "src/types/BeaconDevtoolsPanelOptions";
import type { BeaconDevtoolsTheme } from "src/types/BeaconDevtoolsTheme";

/**
 * Props of the React panel: the embedded panel's options without `beacon`,
 * which the component reads from the nearest `BeaconProvider`, and its theme.
 *
 * @example
 * ```ts
 * const props: BeaconDevtoolsPanelProps = { maxEvents: 500, theme: "dark" };
 * ```
 */
export type BeaconDevtoolsPanelProps = Omit<
  BeaconDevtoolsPanelOptions,
  "beacon"
> & {
  /** Light or dark. Without one the panel follows the system's preference. */
  theme?: BeaconDevtoolsTheme;
};
