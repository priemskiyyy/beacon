import type { BeaconDevtoolsOptions } from "src/types/BeaconDevtoolsOptions";

/**
 * Options of `BeaconDevtoolsPanel`: the inspector's options without
 * `initialIsOpen`, since the embedded panel is always open.
 *
 * @example
 * ```ts
 * const options: BeaconDevtoolsPanelOptions = { beacon, maxEvents: 500 };
 * ```
 */
export type BeaconDevtoolsPanelOptions = Omit<
  BeaconDevtoolsOptions,
  "initialIsOpen"
>;
