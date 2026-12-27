import { Beacon } from "@priemskiyyy/beacon";
import type { Ferry } from "src/ferry";
import { fromFerry } from "src/fromFerry";

export const createUpdates = ({ ferry }: { ferry: Ferry }) => {
  const beacon = new Beacon({
    scope: {
      application: "guide",
      environment: "production",
      platform: "android",
      distribution: "ferry",
    },
    routes: { ferry: fromFerry({ ferry }) },
  });

  beacon.start();

  return beacon;
};
