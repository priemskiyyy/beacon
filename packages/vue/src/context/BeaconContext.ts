import type { RegisteredBeacon } from "src/types/Register";
import type { ComputedRef, InjectionKey } from "vue";

export const BEACON_CONTEXT: InjectionKey<ComputedRef<RegisteredBeacon>> =
  Symbol("beacon");
