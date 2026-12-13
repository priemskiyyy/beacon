import { within } from "@testing-library/dom";

const findPanelHost = (container: ParentNode) => {
  const host = container.querySelector("[data-beacon-devtools]");
  const root = host?.shadowRoot?.firstElementChild;

  if (!(host instanceof HTMLElement) || !(root instanceof HTMLElement)) {
    return null;
  }

  return { host, root, view: within(root) };
};

/** The embedded panel's host inside `container`, with queries scoped to its shadow root. */
export const getPanelHost = (container: ParentNode) => {
  const found = findPanelHost(container);

  if (found === null) {
    throw new Error("Expected the panel's host and its shadow root");
  }

  return found;
};

/** The pane TanStack Devtools gives a plugin, once the panel is rendered in it. The shell renders after a dynamic import, so this waits. */
export const waitForPluginPane = async (pluginId: string) => {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const pane = document.querySelector(
      `[data-testid="plugin-pane-${pluginId}"]`,
    );

    const found = pane === null ? null : findPanelHost(pane);

    if (pane instanceof HTMLElement && found !== null) {
      return { pane, ...found };
    }

    await new Promise((resolve) => setTimeout(resolve, 10));
  }

  throw new Error(`Expected the ${pluginId} plugin's pane with the panel`);
};
