# Beacon — Skill Spec

Beacon compares what is running with what an authority wants, per route, and coordinates the commands that move an application to a new release: a page reload, an Expo update, a service worker takeover, a store handoff. The skills cover subscribing to snapshots instead of copying them, keeping one place that owns the session, using the typed route names, offers and outcomes instead of hand-written version checks, and keeping provider SDK calls inside the adapters.

## Domains

| Domain                       | Description                                                                                           | Skills                                                                            |
| ---------------------------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Modelling releases           | Scopes, running readers, feed and driver routes, sources and comparable identities.                   | declare-beacon                                                                    |
| Running a Beacon             | The session lifecycle, observables, checks, triggers, scopes, diagnostics and the transition journal. | beacon-runtime, check-triggers, transition-journal                                |
| Acting on offers             | Typed commands, their outcomes, disruption participants and acknowledging unresolved operations.      | route-commands                                                                    |
| Deciding support             | Support policies, minimum builds, remediation and version strategies.                                 | support-policy                                                                    |
| Reading Beacon in components | The React, Vue, Solid and Svelte bindings over one Beacon.                                            | react-beacon, vue-beacon, solid-beacon, svelte-beacon                             |
| Connecting providers         | Release sources, mechanisms, drivers and readers, shipped or written for a provider.                  | write-adapter, release-manifest, web-reload, expo-updates, service-worker-updates |
| Testing                      | Tests over the mock source, the test clock and provider fakes.                                        | test-beacon                                                                       |
| Inspecting a Beacon          | Seeing a Beacon's state and events during development.                                                | beacon-devtools                                                                   |

## Skill Inventory

| Skill                  | Type      | Domain             | Package                          | Failure modes |
| ---------------------- | --------- | ------------------ | -------------------------------- | ------------- |
| declare-beacon         | core      | release-model      | packages/core                    | 8             |
| beacon-runtime         | core      | runtime            | packages/core                    | 8             |
| route-commands         | core      | commands           | packages/core                    | 8             |
| check-triggers         | core      | runtime            | packages/core                    | 6             |
| support-policy         | core      | support            | packages/core                    | 6             |
| transition-journal     | core      | runtime            | packages/core                    | 6             |
| write-adapter          | core      | providers          | packages/core                    | 6             |
| test-beacon            | core      | testing            | packages/core                    | 6             |
| react-beacon           | framework | framework-bindings | packages/react                   | 6             |
| vue-beacon             | framework | framework-bindings | packages/vue                     | 6             |
| solid-beacon           | framework | framework-bindings | packages/solid                   | 5             |
| svelte-beacon          | framework | framework-bindings | packages/svelte                  | 6             |
| release-manifest       | core      | providers          | packages/adapters/http           | 5             |
| web-reload             | core      | providers          | packages/adapters/browser        | 6             |
| expo-updates           | core      | providers          | packages/adapters/expo           | 6             |
| service-worker-updates | core      | providers          | packages/adapters/service-worker | 5             |
| beacon-devtools        | core      | tooling            | packages/devtools                | 5             |

## Failure Mode Inventory

### declare-beacon (8 failure modes)

| #   | Mistake                                             | Priority | Source                                                                             |
| --- | --------------------------------------------------- | -------- | ---------------------------------------------------------------------------------- |
| 1   | Reading what runs from the manifest                 | HIGH     | docs/mental-model.md#running-facts, docs/browser.md#what-the-running-fact-must-say |
| 2   | Comparing version strings yourself                  | HIGH     | README.md#why-not-just-compare-two-version-strings                                 |
| 3   | `newerRoute` for a deployment that rolls back       | HIGH     | docs/routes.md#targetroute                                                         |
| 4   | A feed route with no reader for its subject         | HIGH     | docs/troubleshooting.md#the-beacon-throws-that-a-route-has-no-reader               |
| 5   | A source that answers `none` when the request fails | HIGH     | docs/routes.md#sources                                                             |
| 6   | A Beacon per render or per call site                | HIGH     | docs/troubleshooting.md#driver-failed-when-opening                                 |
| 7   | Mismatched identity words                           | MEDIUM   | docs/routes.md#the-observation                                                     |
| 8   | A token in `partition`                              | MEDIUM   | docs/scopes.md#partitions                                                          |

### beacon-runtime (8 failure modes)

| #   | Mistake                                           | Priority | Source                              |
| --- | ------------------------------------------------- | -------- | ----------------------------------- |
| 1   | Polling `get()` instead of subscribing            | HIGH     | src/types/ObservableValue.ts        |
| 2   | Expecting `subscribe` to replay the current value | HIGH     | src/types/ObservableValue.ts        |
| 3   | Copying a snapshot into module state              | HIGH     | src/types/ObservableValue.ts        |
| 4   | Treating a succeeded check as "up to date"        | HIGH     | docs/routes.md#checking             |
| 5   | Wrapping `check()` in try/catch for failures      | HIGH     | docs/sessions.md#what-throws        |
| 6   | Disposing on unmount or after one use             | HIGH     | docs/sessions.md#dispose            |
| 7   | Calling `route.native` methods directly           | MEDIUM   | src/types/RouteHandle.ts            |
| 8   | Forwarding `event.cause` to telemetry             | MEDIUM   | docs/troubleshooting.md#diagnostics |

### route-commands (8 failure modes)

| #   | Mistake                                                          | Priority | Source                                             |
| --- | ---------------------------------------------------------------- | -------- | -------------------------------------------------- |
| 1   | Treating `accepted` as installed                                 | CRITICAL | docs/commands.md                                   |
| 2   | Retrying or queueing a blocked command                           | HIGH     | docs/disruptions.md#blocked-and-deferred           |
| 3   | Retrying an `indeterminate` command                              | HIGH     | docs/commands.md#sharing-a-route                   |
| 4   | Storing an offer and acting on it later                          | HIGH     | docs/troubleshooting.md#a-command-settles-as-stale |
| 5   | Passing the offer where `prepared` is asked                      | HIGH     | docs/commands.md#offers-and-prepared-references    |
| 6   | Unregistering the participant when the view unmounts mid-command | MEDIUM   | docs/disruptions.md#register-a-participant         |
| 7   | `impacts: []` to mean "ask me about everything"                  | MEDIUM   | docs/disruptions.md#register-a-participant         |
| 8   | Calling the provider SDK directly                                | MEDIUM   | src/types/RouteHandle.ts                           |

### check-triggers (6 failure modes)

| #   | Mistake                                    | Priority | Source                               |
| --- | ------------------------------------------ | -------- | ------------------------------------ |
| 1   | Hand-written AppState listeners            | HIGH     | docs/triggers.md#foreground          |
| 2   | `setInterval` around `beacon.check()`      | HIGH     | docs/triggers.md#interval            |
| 3   | Calling `checkOn` without keeping its stop | HIGH     | docs/triggers.md#stopping            |
| 4   | Checking at startup by hand as well        | MEDIUM   | docs/triggers.md#the-triggers        |
| 5   | Relying on `interval` alone                | MEDIUM   | docs/triggers.md#what-it-does-not-do |
| 6   | Expecting `Retry-After` or reachability    | MEDIUM   | docs/triggers.md#what-it-does-not-do |

### support-policy (6 failure modes)

| #   | Mistake                                              | Priority | Source                                 |
| --- | ---------------------------------------------------- | -------- | -------------------------------------- |
| 1   | Locking users out on `unknown`                       | CRITICAL | docs/support.md#when-support-ends      |
| 2   | An endless redirect to the store                     | HIGH     | docs/support.md#when-support-ends      |
| 3   | Fetching or reading `Date.now()` inside `evaluate`   | HIGH     | docs/support.md#a-policy               |
| 4   | Treating a subject that is not `known` as old        | HIGH     | docs/support.md#a-policy               |
| 5   | Comparing the marketing version with a build minimum | HIGH     | docs/support.md#a-minimum-native-build |
| 6   | Using support as an update check                     | MEDIUM   | docs/support.md                        |

### transition-journal (6 failure modes)

| #   | Mistake                                             | Priority | Source                                   |
| --- | --------------------------------------------------- | -------- | ---------------------------------------- |
| 1   | A `localStorage` flag instead of the journal        | HIGH     | docs/journal.md#saying-updated-once      |
| 2   | SecureStore or keychain as the journal storage      | HIGH     | docs/journal.md#choosing-a-storage       |
| 3   | `required` mode with storage that can fail silently | HIGH     | docs/journal.md#when-a-write-fails       |
| 4   | Reading `target-running` as "the update works"      | MEDIUM   | docs/journal.md#advanced-checkpoints     |
| 5   | An email or token as the partition                  | MEDIUM   | docs/journal.md#what-to-know             |
| 6   | Expecting an intent for a download                  | MEDIUM   | docs/journal.md#what-is-written-and-when |

### write-adapter (6 failure modes)

| #   | Mistake                                         | Priority | Source                              |
| --- | ----------------------------------------------- | -------- | ----------------------------------- |
| 1   | Configuring or importing the SDK in the factory | HIGH     | docs/custom-adapters.md#rules       |
| 2   | Leaving `run`'s return type to inference        | HIGH     | docs/custom-adapters.md#a-mechanism |
| 3   | Emitting `ready` because a command returned     | HIGH     | docs/custom-adapters.md#a-driver    |
| 4   | A known identity built from missing data        | HIGH     | docs/custom-adapters.md#rules       |
| 5   | Dispatching after the session ended             | MEDIUM   | docs/custom-adapters.md#rules       |
| 6   | Removing every listener on dispose              | MEDIUM   | docs/custom-adapters.md#rules       |

### test-beacon (6 failure modes)

| #   | Mistake                            | Priority | Source                                 |
| --- | ---------------------------------- | -------- | -------------------------------------- |
| 1   | `vi.useFakeTimers()` for Beacon    | HIGH     | docs/testing.md#the-test-clock         |
| 2   | Sleeping until a read finishes     | HIGH     | docs/testing.md#held-reads             |
| 3   | Mocking the hooks or the Beacon    | HIGH     | docs/testing.md#the-framework-bindings |
| 4   | Forgetting `start()`               | MEDIUM   | docs/sessions.md#inert-until-started   |
| 5   | Sharing one Beacon across tests    | MEDIUM   | docs/testing.md#a-fixture              |
| 6   | Jest without the transform pattern | MEDIUM   | docs/testing.md#testing-in-an-expo-app |

### react-beacon (6 failure modes)

| #   | Mistake                                                             | Priority | Source                            |
| --- | ------------------------------------------------------------------- | -------- | --------------------------------- |
| 1   | Copying route state into `useState` with a `useEffect` subscription | HIGH     | docs/react.md#selectors           |
| 2   | An object selector without `isEqual`                                | HIGH     | docs/react.md#selectors           |
| 3   | Creating or disposing the Beacon in a component                     | HIGH     | docs/react.md#beaconprovider      |
| 4   | Starting a check or command during render                           | HIGH     | docs/react.md#commands-and-checks |
| 5   | Calling `beacon.start()` beside the provider                        | MEDIUM   | docs/react.md#beaconprovider      |
| 6   | A `type` alias for `Register`                                       | MEDIUM   | docs/troubleshooting.md#types     |

### vue-beacon (6 failure modes)

| #   | Mistake                                        | Priority | Source                          |
| --- | ---------------------------------------------- | -------- | ------------------------------- |
| 1   | Reading `.value` once in `setup`               | HIGH     | docs/vue.md#what-is-read-once   |
| 2   | A ref as the route name or inside the selector | HIGH     | docs/vue.md#what-is-read-once   |
| 3   | Calling `useBeacon` in a handler or timer      | HIGH     | docs/vue.md#commands-and-checks |
| 4   | A deep `ref` around the Beacon                 | MEDIUM   | docs/vue.md#beaconprovider      |
| 5   | Forwarding `start` without a default           | MEDIUM   | docs/vue.md#beaconprovider      |
| 6   | An object selector without `isEqual`           | MEDIUM   | docs/vue.md#selectors           |

### solid-beacon (5 failure modes)

| #   | Mistake                                            | Priority | Source                                           |
| --- | -------------------------------------------------- | -------- | ------------------------------------------------ |
| 1   | Destructuring or reading an accessor once          | HIGH     | docs/solid.md#what-is-read-once                  |
| 2   | A signal as the route name or inside the selector  | HIGH     | docs/solid.md#what-is-read-once                  |
| 3   | Calling a primitive in an event handler            | HIGH     | docs/solid.md#the-primitives                     |
| 4   | Acting from an effect created before the primitive | MEDIUM   | docs/solid.md#when-the-provider-s-beacon-changes |
| 5   | An object selector without `isEqual`               | MEDIUM   | docs/solid.md#selectors                          |

### svelte-beacon (6 failure modes)

| #   | Mistake                                             | Priority | Source                                            |
| --- | --------------------------------------------------- | -------- | ------------------------------------------------- |
| 1   | Destructuring `current` in the script               | HIGH     | docs/svelte.md#what-is-read-once                  |
| 2   | Calling a utility in a handler or `$effect`         | HIGH     | docs/svelte.md#the-utilities                      |
| 3   | A changing route name                               | HIGH     | docs/svelte.md#what-is-read-once                  |
| 4   | `$state` inside a selector                          | MEDIUM   | docs/svelte.md#what-is-read-once                  |
| 5   | Store syntax                                        | MEDIUM   | docs/svelte.md#the-utilities                      |
| 6   | Acting from an `$effect` written before the utility | MEDIUM   | docs/svelte.md#when-the-provider-s-beacon-changes |

### release-manifest (5 failure modes)

| #   | Mistake                                                     | Priority | Source                                    |
| --- | ----------------------------------------------------------- | -------- | ----------------------------------------- |
| 1   | Catching a failed request into "no release"                 | HIGH     | docs/http.md#your-own-client              |
| 2   | A manifest cached by a CDN or precached by a service worker | HIGH     | docs/http.md#serve-it-so-that-it-is-fresh |
| 3   | Two sources for one manifest                                | HIGH     | docs/routes.md#sources                    |
| 4   | A redirecting URL                                           | MEDIUM   | docs/http.md#redirects-on-react-native    |
| 5   | Expecting `Retry-After` to be honored                       | MEDIUM   | docs/http.md#not-included                 |

### web-reload (6 failure modes)

| #   | Mistake                                                    | Priority | Source                                         |
| --- | ---------------------------------------------------------- | -------- | ---------------------------------------------- |
| 1   | A precaching service worker                                | CRITICAL | docs/browser.md#create-a-route                 |
| 2   | Calling `location.reload()` yourself                       | HIGH     | docs/browser.md#commands                       |
| 3   | Reading the running build from the manifest                | HIGH     | docs/browser.md#what-the-running-fact-must-say |
| 4   | A build id that is never injected                          | HIGH     | docs/browser.md#what-the-running-fact-must-say |
| 5   | Showing the banner again after a reload that was cancelled | HIGH     | docs/browser.md#a-reload-the-page-cancels      |
| 6   | Telling the user they are updated after `accepted`         | MEDIUM   | docs/browser.md#what-an-accepted-reload-means  |

### expo-updates (6 failure modes)

| #   | Mistake                                                           | Priority | Source                                             |
| --- | ----------------------------------------------------------------- | -------- | -------------------------------------------------- |
| 1   | Calling `Updates.fetchUpdateAsync()` and `reloadAsync()` directly | HIGH     | docs/expo.md#apply-an-update                       |
| 2   | Two Beacons over one `expo-updates` module                        | HIGH     | docs/troubleshooting.md#driver-failed-when-opening |
| 3   | Treating `unknown` in Expo Go or a dev client as "up to date"     | HIGH     | docs/expo.md#where-updates-cannot-run              |
| 4   | Saying "Updated" after an accepted download or reload             | HIGH     | docs/expo.md#reload                                |
| 5   | Reading the binary from `expo-constants`                          | MEDIUM   | docs/expo.md#the-installed-binary                  |
| 6   | Passing a reader for `running.bundle` without need                | MEDIUM   | docs/expo.md#the-running-bundle                    |

### service-worker-updates (5 failure modes)

| #   | Mistake                                         | Priority | Source                                         |
| --- | ----------------------------------------------- | -------- | ---------------------------------------------- |
| 1   | `browserReload` under a precaching worker       | CRITICAL | docs/browser.md#create-a-route                 |
| 2   | Reloading right after `activate`                | HIGH     | docs/service-worker.md#commands                |
| 3   | A worker without the `SKIP_WAITING` handler     | HIGH     | docs/service-worker.md#what-the-worker-must-do |
| 4   | Showing a version number for the waiting worker | MEDIUM   | docs/service-worker.md#what-a-check-reports    |
| 5   | Assuming a participant guards every tab         | MEDIUM   | docs/service-worker.md#every-tab               |

### beacon-devtools (5 failure modes)

| #   | Mistake                                              | Priority | Source                               |
| --- | ---------------------------------------------------- | -------- | ------------------------------------ |
| 1   | Shipping it to production                            | HIGH     | docs/devtools.md#with-react          |
| 2   | Mounting it in React Native                          | HIGH     | docs/devtools.md                     |
| 3   | Rendering the React wrapper outside `BeaconProvider` | MEDIUM   | docs/devtools.md#with-react          |
| 4   | Calling `mount` again on a mounted inspector         | MEDIUM   | docs/devtools.md#without-a-framework |
| 5   | Expecting it to start the session                    | MEDIUM   | docs/devtools.md#what-it-never-does  |

## Tensions

| Tension                             | Skills                                                          | Implication                                                                                                             |
| ----------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Accepted is not updated             | route-commands ↔ transition-journal ↔ web-reload ↔ expo-updates | Code that thanks the user on an accepted command tells them about an update that may never run.                         |
| Unknown is not a verdict            | support-policy ↔ expo-updates ↔ beacon-runtime                  | A gate on anything but `unsupported` or `available` locks users out or hides real updates in development builds.        |
| Reload against a precaching worker  | web-reload ↔ service-worker-updates                             | An app with a precaching worker that uses a manifest route loops on the same banner; it needs the service-worker route. |
| Read once, followed by the provider | vue-beacon ↔ solid-beacon ↔ svelte-beacon                       | Passing a ref, signal or state as the route name, or reading it in a selector, silently stops following it.             |

## Cross-References

| From           | To                     | Reason                                                                                                 |
| -------------- | ---------------------- | ------------------------------------------------------------------------------------------------------ |
| declare-beacon | support-policy         | A policy selects from the same source as the routes, so one read feeds both.                           |
| beacon-runtime | check-triggers         | The runtime never checks by itself; checkOn is where checks are scheduled.                             |
| route-commands | transition-journal     | A realm-replacing command writes the intent the next boot judges.                                      |
| write-adapter  | test-beacon            | A new adapter is proved with the conformance suites and exercised with the mock source and test clock. |
| web-reload     | service-worker-updates | A precaching worker turns a browser reload into a reload of the cached build.                          |
| expo-updates   | support-policy         | The installed binary expoApplication reads is what minimumBuild compares.                              |
| beacon-runtime | beacon-devtools        | The inspector shows the observables and diagnostic events the runtime publishes.                       |

## Subsystems & Reference Candidates

| Skill            | Subsystems                                                   | Reference candidates |
| ---------------- | ------------------------------------------------------------ | -------------------- |
| declare-beacon   | feed routes, driver routes, release sources, running readers | —                    |
| route-commands   | outcomes, disruption participants, slots                     | —                    |
| write-adapter    | sources, mechanisms, drivers, conformance suites             | —                    |
| test-beacon      | mock source, test clock, journal storage, gates              | —                    |
| release-manifest | standard manifest, http client source                        | —                    |

## Remaining Gaps

| Skill                       | Question                                | Status |
| --------------------------- | --------------------------------------- | ------ |
| app-store-handoff           | Write the App Store skill.              | open   |
| google-play-updates         | Write the Google Play skill.            | open   |
| code-push-updates           | Write the CodePush skill.               | open   |
| device-info-reader          | Write the device-info skill.            | open   |
| remote-config-minimum-build | Write the Firebase Remote Config skill. | open   |

## Recommended Skill File Structure

- **Core skills:** declare-beacon, beacon-runtime, route-commands, check-triggers, support-policy, transition-journal, write-adapter, test-beacon, release-manifest, web-reload, expo-updates, service-worker-updates, beacon-devtools
- **Framework skills:** react-beacon, vue-beacon, solid-beacon, svelte-beacon
- **Planned:** app-store-handoff, google-play-updates, code-push-updates, device-info-reader, remote-config-minimum-build
- **Reference files:** none yet; every skill is under 300 lines

## Composition Opportunities

| Library                        | Integration points                                | Composition skill needed?              |
| ------------------------------ | ------------------------------------------------- | -------------------------------------- |
| TanStack Devtools              | beaconDevtoolsPlugin in a TanStack pane           | no — covered by beacon-devtools        |
| Expo Updates                   | expoUpdates route, applyUpdate, createFakeUpdates | no — covered by expo-updates           |
| Workbox, vite-plugin-pwa       | the SKIP_WAITING message and clients.claim        | no — covered by service-worker-updates |
| React Native AppState, NetInfo | foreground and reconnect triggers                 | no — covered by check-triggers         |

## Coverage and batch history

### Batch 1 — 2026-12-13, all packages 0.1.0, source revision f04656a

- **Scope:** 17 skills across core (8), the four bindings, the HTTP, browser, Expo and service-worker adapters, and devtools. The App Store, Google Play, CodePush, device-info and Firebase Remote Config adapters are planned entries; their pages in docs/ cover them until then.
- **Sources:** every claim was read against the package sources and docs listed in each skill's `sources`; behaviour that the docs state loosely (shared reads, reference renewal, cancellation stages, minimum-build authority, journal hydration order, binding return types, manifest lifetime, worker readiness) was confirmed in src/.
- **Decisions:**
  - Skills follow the places code goes wrong with Beacon: copying snapshots instead of subscribing, owning the session in more than one place, hand-written version checks instead of typed routes and offers, treating an accepted command as installed, and calling provider SDKs beside their adapter.
  - Prerequisites in another package use the consumer form `@priemskiyyy/beacon#<skill>`.
  - Solid examples carry `/** @jsxImportSource solid-js */`; the skill says a Solid project sets this in tsconfig instead.
  - Examples that read `import.meta.env` reference `vite/client`, and the service worker example is TypeScript with the `webworker` lib, as vite-plugin-pwa writes it.
  - Intent's example check resolves the packages' `src/` imports to nothing, so it sees Beacon's types as errors: the exhaustive outcome switch takes `{ status: never }` rather than `never`, and the Expo and Svelte skills import their binding in a checked example so the `Register` augmentation resolves. The strict compile below is the check of the types.
  - The one `no-check` example is the wrong pattern in write-adapter, written against a fictional `ota-sdk`; every correct pattern is checked.
  - `scripts/verify-packages.mjs` accepts `skills/<name>/SKILL.md` and `skills/<name>/references/*.md` in a tarball, so the skills ship with their packages.
- **Checks:**
  - `intent maintainer validate`: 17 skill files pass.
  - Every ts and tsx fence (83, one `no-check`) compiled per fence under `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` and `verbatimModuleSyntax` against the workspace sources with all four bindings registered: 0 diagnostics. A misspelled import, a misspelled field, an unknown route name and a removed `case` of the outcome switch were each reported.
  - The repository's snippet checker, run over the skill files, compiled 100 snippets from 17 pages, Vue and Svelte components included, with 0 errors; a broken Vue and a broken Svelte component were reported.
  - The test-beacon and write-adapter examples ran under vitest from a scratch project: 17 passed, 2 skipped (the reader suite's cold-read tests, which need a `reads` counter the example does not give).
  - Every `docs/*.md#anchor` a skill cites names a heading of that page.
  - An independent review of every claim against the sources reported 24 findings, all confirmed and corrected: `none` read as "latest version", `checkOn`'s route-state subscription with `onExpiry`, overlapping checks that share a read, references kept across a renewal of the same release, `cancelled` at `joined`, participants asked before an abort in `settling`, the minimum-build authority check, an invalid minimum with a valid evaluation still in force, journal read before the running facts, journal storage removal, providers needed only by hooks that read the provider's Beacon, `useDisruption` returning nothing, the unregistered-route type error, devtools without storage, the manifest lifetime cap, `not-modified` renewing a `holdsFor` window, Expo's prepared state, worker readiness without `clients.claim()`, and offers kept across a restart. docs/triggers.md, docs/commands.md, docs/react.md, docs/vue.md, docs/solid.md, docs/svelte.md, docs/expo.md and docs/service-worker.md were corrected with them.
- **Remaining work:** the five planned adapter skills.
