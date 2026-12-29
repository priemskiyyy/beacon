import type { ReconnectWindowLike } from "src/triggers/browser/types/ReconnectWindowLike";

// A page driven by hand, whose window tells `online`.
export const fakePage = () => {
  const online = new Set<() => void>();

  const target: ReconnectWindowLike = {
    addEventListener: (_type, listener) => {
      online.add(listener);
    },
    removeEventListener: (_type, listener) => {
      online.delete(listener);
    },
  };

  return {
    target,
    comeOnline: () => {
      for (const listener of [...online]) {
        listener();
      }
    },
    listeners: () => online.size,
  };
};
