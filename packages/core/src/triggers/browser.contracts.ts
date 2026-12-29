// Typechecked, never run: the real DOM window satisfies the structural type
// the browser trigger takes, so the package reads nothing from a window until a
// session opens, and a target that does not fit does not compile.
import type { Beacon } from "src/utils/Beacon";
import { expectTypeOf } from "vitest";

import { reconnect } from "src/triggers/browser/reconnect";
import type { ReconnectWindowLike } from "src/triggers/browser/types/ReconnectWindowLike";
import { checkOn } from "src/triggers/checkOn";
import type { BeaconTrigger } from "src/triggers/types/BeaconTrigger";

declare const beacon: Beacon;

// The window of a browser, and the window of another frame, are what the trigger listens to.
expectTypeOf(window).toExtend<ReconnectWindowLike>();

export const back = reconnect({ target: window });

// It is a trigger of the same kind as the React Native one, and needs no option at all.
expectTypeOf(reconnect()).toEqualTypeOf<BeaconTrigger>();

export const stop = checkOn(beacon, { triggers: [reconnect()] });

expectTypeOf(stop).toEqualTypeOf<() => void>();

// @ts-expect-error -- a target that listens to nothing cannot be told the network came back.
reconnect({ target: {} });
