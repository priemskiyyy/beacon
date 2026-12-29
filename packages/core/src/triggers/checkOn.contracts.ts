// Typechecked, never run: the real NetInfo and the real Pulse satisfy the
// structural types the triggers take, so the package imports none of them at
// runtime, and a source that does not fit, or an option that cannot work, does
// not compile.
import NetInfo from "@react-native-community/netinfo";
import * as NetInfoModule from "@react-native-community/netinfo";
import type { Pulse } from "@priemskiyyy/pulse";
import type { Beacon } from "src/utils/Beacon";
import { AppState } from "react-native";
import { expectTypeOf } from "vitest";

import { checkOn } from "src/triggers/checkOn";
import { foreground } from "src/triggers/foreground";
import { interval } from "src/triggers/interval";
import { invalidation } from "src/triggers/invalidation";
import { reachReconnect } from "src/triggers/reachReconnect";
import { reconnect } from "src/triggers/reconnect";
import type { BeaconTrigger } from "src/triggers/types/BeaconTrigger";
import type { ConditionLike } from "src/triggers/types/ConditionLike";
import type { ForegroundSourceLike } from "src/triggers/types/ForegroundSourceLike";
import type { NetInfoLike } from "src/triggers/types/NetInfoLike";
import type { Subscribable } from "src/triggers/types/Subscribable";

// A declaration that did not resolve would be `any` and satisfy everything.
type IsAny<TValue> = 0 extends 1 & TValue ? true : false;

declare const beacon: Beacon;

declare const pulse: Pulse;

expectTypeOf<IsAny<typeof NetInfo>>().toEqualTypeOf<false>();
expectTypeOf<IsAny<typeof NetInfoModule>>().toEqualTypeOf<false>();
expectTypeOf<IsAny<Pulse>>().toEqualTypeOf<false>();

// NetInfo, as the default export and as the module's own functions.
expectTypeOf(NetInfo).toExtend<NetInfoLike>();
expectTypeOf(NetInfoModule).toExtend<NetInfoLike>();

// Pulse says a return and where the app is, and its state is something to subscribe to.
expectTypeOf(pulse).toExtend<ForegroundSourceLike>();
expectTypeOf(pulse.state).toExtend<Subscribable>();

// A Beacon's own observables are something to subscribe to, too.
expectTypeOf(beacon.running).toExtend<Subscribable>();

export const stop = checkOn(beacon, {
  triggers: [
    foreground({ source: pulse, minAway: 30_000 }),
    reconnect({ netInfo: NetInfo }),
    interval({ every: 30 * 60_000, jitter: 0.2 }),
  ],
  startup: true,
  minInterval: 10_000,
  backoff: { first: 10_000, max: 15 * 60_000, jitter: 0.2, attempts: 3 },
  whileFresh: "skip",
  onExpiry: true,
  random: Math.random,
});

expectTypeOf(stop).toEqualTypeOf<() => void>();

export const web = checkOn(beacon, {
  triggers: [
    foreground({ source: pulse }),
    invalidation({ source: pulse.state }),
  ],
  backoff: false,
});

declare const condition: ConditionLike;

export const condtionTrigger = reachReconnect({ condition });

// @ts-expect-error -- NetInfo is not `AppState`: nothing here would tell it a listener.
reconnect({ netInfo: AppState });

// @ts-expect-error -- `AppState` is what a Pulse reads: the trigger takes the Pulse.
foreground({ source: AppState });

// @ts-expect-error -- the state of a Pulse says no return: the trigger takes the Pulse itself.
foreground({ source: pulse.state });

// @ts-expect-error -- the trigger has nothing to listen to without its source.
foreground({ minAway: 30_000 });

// @ts-expect-error -- minAway is milliseconds.
foreground({ source: pulse, minAway: "30s" });

export const wrongEvent: ForegroundSourceLike = {
  state: pulse.state,
  // @ts-expect-error -- a source whose event has no `observedAway` cannot say how long the app was away.
  on: (type: "foreground", listener: (event: { other: number }) => void) => {
    listener({ other: type.length });

    return () => {};
  },
};

// @ts-expect-error -- the wait after a failure needs its longest wait.
checkOn(beacon, { triggers: [], backoff: { first: 10_000 } });

// @ts-expect-error -- a fresh answer is checked or skipped, and nothing else.
checkOn(beacon, { triggers: [], whileFresh: "sometimes" });

// @ts-expect-error -- the Beacon's own clock is the only one: there is no `clock` option.
checkOn(beacon, { triggers: [], clock: beacon.clock });

// @ts-expect-error -- the interval needs a delay in milliseconds, not a text.
interval({ every: "60000" });

// @ts-expect-error -- the triggers are required: a gate with none checks nothing.
checkOn(beacon, {});

export const custom: BeaconTrigger = (target) => {
  target.signal("retry");
  target.signal("expiry");

  // @ts-expect-error -- the reasons are the core's: a label of a trigger's own is not one of them.
  target.signal("polling");

  return () => {};
};

// The first check of a session needs no trigger, and it is an option that is on or off.
export const quiet = checkOn(beacon, { triggers: [], startup: false });

// @ts-expect-error -- the startup check is a boolean, not a trigger to list.
checkOn(beacon, { triggers: [], startup: foreground({ source: pulse }) });
