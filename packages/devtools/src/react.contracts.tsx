/** @jsxImportSource react */
// Typechecked, never run: the wrapper takes the options of the inspector but the
// Beacon, which it reads from the provider that the application registered.
import { BeaconProvider, useBeacon } from "@priemskiyyy/beacon-react";
import type { RegisteredBeacon } from "@priemskiyyy/beacon-react";
import { expectTypeOf } from "vitest";

import type { LabBeacon } from "src/beacon.fixture";
import {
  BeaconDevtools,
  BeaconDevtoolsPanel,
  beaconDevtoolsPlugin,
} from "src/react";
import type { BeaconDevtoolsPanelProps, BeaconDevtoolsProps } from "src/react";
import type { BeaconDevtoolsOptions } from "src/types/BeaconDevtoolsOptions";

declare const beacon: LabBeacon;

// The wrapper is typed by what the application registered, as every hook of the binding is.
expectTypeOf<RegisteredBeacon>().toEqualTypeOf<LabBeacon>();

expectTypeOf<BeaconDevtoolsProps>().toEqualTypeOf<{
  initialIsOpen?: boolean;
  maxEvents?: number;
}>();

export const withoutProps = <BeaconDevtools />;

export const withProps = <BeaconDevtools initialIsOpen maxEvents={500} />;

export const insideTheProvider = (
  <BeaconProvider beacon={beacon}>
    <BeaconDevtools initialIsOpen />
  </BeaconProvider>
);

// A wrapper reads the Beacon from its provider, so it takes none of its own.
// @ts-expect-error -- the Beacon comes from the nearest BeaconProvider, never from a prop.
export const withABeacon = <BeaconDevtools beacon={beacon} />;

// @ts-expect-error -- the number of events is a number.
export const withTextForACount = <BeaconDevtools maxEvents="many" />;

// @ts-expect-error -- the wrapper has no option the inspector does not have.
export const withAnotherOption = <BeaconDevtools position="right" />;

export const useProviderBeaconFits = () => {
  const options: BeaconDevtoolsOptions = { beacon: useBeacon() };

  return options;
};

// The panel reads the Beacon from the provider too, and adds a theme.
expectTypeOf<keyof BeaconDevtoolsPanelProps>().toEqualTypeOf<
  "maxEvents" | "theme"
>();
expectTypeOf<BeaconDevtoolsPanelProps["theme"]>().toEqualTypeOf<
  "light" | "dark" | undefined
>();

export const panel = <BeaconDevtoolsPanel theme="dark" maxEvents={500} />;

// @ts-expect-error -- the Beacon comes from the nearest BeaconProvider, never from a prop.
export const panelWithABeacon = <BeaconDevtoolsPanel beacon={beacon} />;

// @ts-expect-error -- the theme is light or dark.
export const panelWithAnotherTheme = <BeaconDevtoolsPanel theme="blue" />;

// @ts-expect-error -- the embedded panel is always open.
export const panelThatOpens = <BeaconDevtoolsPanel initialIsOpen />;

// The shell is often rendered outside the provider, so the plugin takes the Beacon itself.
export const plugin = beaconDevtoolsPlugin({ beacon, maxEvents: 500 });

// @ts-expect-error -- there is nothing to inspect without a Beacon.
export const pluginWithoutABeacon = beaconDevtoolsPlugin({});
