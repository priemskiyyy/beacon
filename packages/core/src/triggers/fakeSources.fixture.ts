import type { ConditionLike } from "src/triggers/types/ConditionLike";
import type { ForegroundSourceLike } from "src/triggers/types/ForegroundSourceLike";
import type { NetInfoLike } from "src/triggers/types/NetInfoLike";
import type { Subscribable } from "src/triggers/types/Subscribable";

// NetInfo, which tells a listener the state it knows as soon as it subscribes, as the real one does.
export const fakeNetInfo = (isConnected: boolean | null = true) => {
  const state = { isConnected };
  const listeners = new Set<(state: { isConnected: boolean | null }) => void>();

  const netInfo: NetInfoLike = {
    addEventListener: (listener) => {
      listeners.add(listener);
      listener({ isConnected: state.isConnected });

      return () => {
        listeners.delete(listener);
      };
    },
  };

  return {
    netInfo,
    emit: (next: boolean | null) => {
      state.isConnected = next;

      for (const listener of [...listeners]) {
        listener({ isConnected: next });
      }
    },
    listeners: () => listeners.size,
  };
};

type Phase = "foreground" | "background" | "unknown";

// A Pulse: its phase, and a return with how long the app was away. Like the real one it changes its state, tells that, and then tells the return.
export const fakePulse = (initial: Phase = "foreground") => {
  const current = { phase: initial };
  const phases = new Set<() => void>();
  const returns = new Set<(event: { observedAway: number | null }) => void>();

  const source: ForegroundSourceLike = {
    state: {
      get: () => ({ ...current }),
      subscribe: (listener) => {
        phases.add(listener);

        return () => {
          phases.delete(listener);
        };
      },
    },
    on: (_type, listener) => {
      returns.add(listener);

      return () => {
        returns.delete(listener);
      };
    },
  };

  const enter = (phase: Phase) => {
    current.phase = phase;

    for (const listener of [...phases]) {
      listener();
    }
  };

  return {
    source,
    enter,
    returnToApp: (observedAway: number | null) => {
      enter("foreground");

      for (const listener of [...returns]) {
        listener({ observedAway });
      }
    },
    listeners: () => phases.size + returns.size,
  };
};

// A Reach condition, which never calls back at once.
export const fakeCondition = (status: "met" | "unmet" | "unknown" = "met") => {
  const state = { status };
  const listeners = new Set<() => void>();

  const condition: ConditionLike = {
    get: () => ({ status: state.status }),
    subscribe: (listener) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };

  return {
    condition,
    set: (next: "met" | "unmet" | "unknown") => {
      state.status = next;

      for (const listener of [...listeners]) {
        listener();
      }
    },
    listeners: () => listeners.size,
  };
};

// A push channel whose messages carry a payload the trigger must never read.
export const fakeChannel = () => {
  const listeners = new Set<() => void>();

  const source: Subscribable = {
    subscribe: (listener) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };

  return {
    source,
    push: () => {
      for (const listener of [...listeners]) {
        listener();
      }
    },
    listeners: () => listeners.size,
  };
};
