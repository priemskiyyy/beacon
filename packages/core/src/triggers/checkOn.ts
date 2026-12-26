import type { CheckOnOptions } from "src/triggers/types/CheckOnOptions";
import { openGate } from "src/triggers/utils/openGate";
import type { RouteDefinition } from "src/types/RouteDefinition";
import type { Beacon } from "src/utils/Beacon";

/**
 * Checks the Beacon when a session opens and on the moments its triggers name,
 * and answers how to stop. The check at startup is the gate's and is on
 * unless you pass `startup: false`. It subscribes to the Beacon's own status
 * and to nothing else: a session that opens installs the triggers, each of
 * which subscribes to its own source, and a session that ends takes them all
 * back, so `checkOn` may come before `beacon.start()` and again after
 * `beacon.stop()`. Every session gets a new gate: a `replaceScope` starts from
 * no failure counted and checks at startup again. A trigger that throws on
 * install costs only itself, and its error reaches the host outside the call.
 * Stopping leaves no listener and no timer.
 *
 * @example
 * ```ts
 * const stop = checkOn(beacon, {
 *   triggers: [interval({ every: 30 * 60_000, jitter: 0.2 })],
 *   backoff: { first: 10_000, max: 15 * 60_000 },
 * });
 *
 * beacon.start();
 * stop();
 * ```
 */
export const checkOn = <TRoutes extends Record<string, RouteDefinition>>(
  beacon: Beacon<TRoutes>,
  options: CheckOnOptions,
) => {
  let close: (() => void) | null = null;
  let stopped = false;

  // A notification says the session changed, so what served the last one is over.
  const follow = () => {
    const status = beacon.status.get();

    close?.();
    close = null;

    if (status.state !== "running") {
      return;
    }

    const opened = openGate(beacon, options);

    // The first check can end or replace the session, or this very trigger, while its gate still opens, and the gate of what came next stands.
    if (stopped || beacon.status.get() !== status) {
      opened();

      return;
    }

    close = opened;
  };

  const unsubscribe = beacon.status.subscribe(follow);

  follow();

  return () => {
    stopped = true;
    unsubscribe();
    close?.();
    close = null;
  };
};
