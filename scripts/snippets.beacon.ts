// The `src/beacon` a skill imports without writing it: the application's
// Beacon of a web deployment, read from the standard manifest and reloaded by
// the browser, as `examples/react-minimal` has it.
import { Beacon, targetRoute } from "@priemskiyyy/beacon";
import {
  browserReload,
  browserStorage,
  webBuild,
} from "@priemskiyyy/beacon-browser";
import { standardManifestSource } from "@priemskiyyy/beacon-http";

export const scope = {
  application: "com.example.notes",
  environment: "production",
  platform: "web",
  distribution: "public-web",
};

export const releases = standardManifestSource({
  url: "/releases.json",
  routes: { web: { kind: "target" } },
});

export const createBeacon = () =>
  new Beacon({
    scope,
    running: { web: webBuild({ id: import.meta.env.VITE_BUILD_ID }) },
    routes: {
      web: targetRoute({
        source: releases.select((manifest) => manifest.routes.web),
        mechanism: browserReload(),
      }),
    },
    journal: { storage: browserStorage() },
  });

export const beacon = createBeacon();

declare module "@priemskiyyy/beacon-react" {
  interface Register {
    beacon: typeof beacon;
  }
}
