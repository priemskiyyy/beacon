import type { BeaconTrigger } from "src/triggers/types/BeaconTrigger";
import type { ForegroundSourceLike } from "src/triggers/types/ForegroundSourceLike";

/**
 * Checks when a Pulse says the app returned, on the web or in React Native.
 * With `minAway`, a return after less than that many milliseconds is skipped,
 * and one whose `observedAway` is `null`, because the departure was not
 * observed, never is. It subscribes to the source's state and to its
 * `foreground` event, and tells the gate where the app is, also when it starts
 * in the background, so that `interval` pauses there. The source has to be
 * started by the application.
 *
 * @example
 * ```ts
 * declare const pulse: ForegroundSourceLike;
 *
 * checkOn(beacon, {
 *   triggers: [foreground({ source: pulse, minAway: 30_000 })],
 * });
 * ```
 */
export const foreground =
  ({
    source,
    minAway = 0,
  }: {
    source: ForegroundSourceLike;
    minAway?: number;
  }): BeaconTrigger =>
  (target) => {
    const followPhase = () => {
      target.setAway(source.state.get().phase === "background");
    };

    const stopPhases = source.state.subscribe(followPhase);

    const stopReturns = source.on("foreground", ({ observedAway }) => {
      if (observedAway !== null && observedAway < minAway) {
        return;
      }

      target.signal("foreground");
    });

    followPhase();

    return () => {
      stopReturns();
      stopPhases();
    };
  };
