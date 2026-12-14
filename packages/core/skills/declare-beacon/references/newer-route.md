# Declare a newer route

Use `newerRoute` when only a newer version is an update, such as an app store or a release feed. This example offers App Store versions newer than the installed binary.

```ts
import { Beacon, newerRoute } from "@priemskiyyy/beacon";
import type { CandidateDecision, NoneDecision } from "@priemskiyyy/beacon";
import { createReleaseSource } from "@priemskiyyy/beacon/adapter";
import { semver } from "@priemskiyyy/beacon/versions";
import { appStoreHandoff } from "@priemskiyyy/beacon-app-store";
import { expoApplication } from "@priemskiyyy/beacon-expo";
import * as Application from "expo-application";
import { Linking } from "react-native";

type Catalog = { latest: CandidateDecision<string> | NoneDecision };

declare const fetchCatalog: (signal: AbortSignal) => Promise<Catalog>;

const catalog = createReleaseSource<Catalog>({
  name: "release-catalog",
  read: async ({ signal }) => ({ document: await fetchCatalog(signal) }),
});

export const native = new Beacon({
  scope: {
    application: "com.example.notes",
    environment: "production",
    platform: "ios",
    distribution: "app-store",
  },
  running: { native: expoApplication({ application: Application }) },
  routes: {
    binary: newerRoute({
      source: catalog.select((document) => document.latest),
      version: semver(),
      current: (release) => {
        const version = release?.raw.shortVersion;

        return typeof version === "string" ? version : null;
      },
      mechanism: appStoreHandoff({ appId: "284882215", linking: Linking }),
    }),
  },
});
```

- The candidate's `order`, the strategy's input and what `current` returns share one type, so a mismatch does not compile.
- `current` answers `null` when it cannot say, which makes the route `inconclusive`, never "older".
- A deployment that can roll back is a `targetRoute`, never a `newerRoute`.
