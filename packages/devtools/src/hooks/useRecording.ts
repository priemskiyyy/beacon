import { createEffect, createSignal, onCleanup } from "solid-js";
import type { Accessor } from "solid-js";

import type { ObservedBeacon } from "src/types/internal/ObservedBeacon";
import type { EventLog } from "src/utils/EventLog";

/** Records the Beacon's diagnostic events into the log while mounted, also while the floating panel is collapsed, and stops while paused. */
export const useRecording = (
  beacon: Accessor<ObservedBeacon>,
  log: EventLog,
) => {
  const [isPaused, setIsPaused] = createSignal(false);

  createEffect(() => {
    if (isPaused()) {
      return;
    }

    onCleanup(beacon().diagnostics.events.subscribe(log.add));
  });

  const togglePause = () => setIsPaused((paused) => !paused);

  return { isPaused, togglePause };
};
