import { createComponent, createSignal } from "solid-js";
import type { Accessor, Setter } from "solid-js";
import { render } from "solid-js/web";

import { EmbeddedDevtools } from "src/components/EmbeddedDevtools";
import type { BeaconDevtoolsPanelOptions } from "src/types/BeaconDevtoolsPanelOptions";
import type { BeaconDevtoolsTheme } from "src/types/BeaconDevtoolsTheme";
import type { ObservedBeacon } from "src/types/internal/ObservedBeacon";
import { DEFAULT_MAX_EVENTS } from "src/utils/constants/defaults";
import { EventLog } from "src/utils/EventLog";

type MountedPanel = {
  container: HTMLElement;
  host: HTMLElement;
  dispose: () => void;
};

/**
 * The inspector of `BeaconDevtools` embedded in an element of the page, such
 * as a pane of TanStack Devtools. It fills the element and has no launcher,
 * close button, dock or resize handle. It reads, records and redacts as the
 * floating inspector does, in a shadow root of its own.
 *
 * @example
 * ```ts
 * const panel = new BeaconDevtoolsPanel({ beacon, maxEvents: 200 });
 *
 * panel.mount(document.body.appendChild(document.createElement("div")), { theme: "dark" });
 * ```
 */
export class BeaconDevtoolsPanel {
  #beacon: Accessor<ObservedBeacon>;
  #setBeacon: Setter<ObservedBeacon>;
  #log: EventLog;
  #mounted: MountedPanel | null = null;

  constructor({
    beacon,
    maxEvents = DEFAULT_MAX_EVENTS,
  }: BeaconDevtoolsPanelOptions) {
    const [currentBeacon, setBeacon] = createSignal(beacon);

    this.#beacon = currentBeacon;
    this.#setBeacon = setBeacon;
    this.#log = new EventLog(maxEvents);
  }

  /**
   * Renders the panel inside `container` and starts recording. Mounting into
   * the same element again only applies `theme`, keeping what the panel
   * shows; mounting into another element moves the panel there. Without a
   * `theme` it follows the system's light or dark preference.
   *
   * @example
   * ```ts
   * panel.mount(document.body.appendChild(document.createElement("div")), { theme: "light" });
   * ```
   */
  mount = (
    container: HTMLElement,
    { theme }: { theme?: BeaconDevtoolsTheme | undefined } = {},
  ) => {
    const host = this.#hostIn(container);

    if (theme === undefined) {
      host.removeAttribute("data-theme");

      return;
    }

    host.setAttribute("data-theme", theme);
  };

  /**
   * Removes the panel and stops recording. Recorded events survive until the
   * next mount, and unmounting twice does nothing.
   *
   * @example
   * ```ts
   * panel.unmount();
   * ```
   */
  unmount = () => {
    if (this.#mounted === null) {
      return;
    }

    this.#mounted.dispose();
    this.#mounted.host.remove();
    this.#mounted = null;
  };

  /**
   * Points the inspector at another Beacon, for example after the application
   * replaced its own.
   *
   * @example
   * ```ts
   * panel.setBeacon(nextBeacon);
   * ```
   */
  setBeacon = (beacon: ObservedBeacon) => {
    this.#setBeacon(() => beacon);
  };

  /**
   * Changes how many events are kept, clamped to 1 to 1000. The oldest beyond
   * the new limit are forgotten.
   *
   * @example
   * ```ts
   * panel.setMaxEvents(500);
   * ```
   */
  setMaxEvents = (maxEvents: number) => {
    this.#log.setLimit(maxEvents);
  };

  // A host of its own, so the container's other children and attributes stay the container owner's.
  #hostIn = (container: HTMLElement) => {
    if (this.#mounted?.container === container) {
      return this.#mounted.host;
    }

    this.unmount();

    const host = container.ownerDocument.createElement("div");

    host.setAttribute("data-beacon-devtools", "");

    const dispose = render(
      () =>
        createComponent(EmbeddedDevtools, {
          beacon: this.#beacon,
          log: this.#log,
        }),
      host.attachShadow({ mode: "open" }),
    );

    container.append(host);
    this.#mounted = { container, host, dispose };

    return host;
  };
}
