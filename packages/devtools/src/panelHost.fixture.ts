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
