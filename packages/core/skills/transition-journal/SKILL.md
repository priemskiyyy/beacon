---
name: transition-journal
description: 'Use when a Beacon (@priemskiyyy/beacon) app needs to know on the next boot what a reload or restart led to: turning on the journal option with a storage (AsyncStorage, expo-sqlite/kv-store, MMKV, browserStorage, keyValueJournalStorage) and mode best-effort or required, reading beacon.transitions (journal, latest outcome, judgedHere, attempts, exhausted, dropped, checkpoints), showing "Updated" once, reportReady checkpoints, clearJournal on sign-out, budget and retention. Covers SecureStore, flags in localStorage instead of the journal, and treating target-running as proof of a working build.'
metadata:
  purpose: "Teach the journal as the only way a new boot learns what the previous boot's reload aimed at, so applications thank the user once from judgedHere instead of hand-rolled storage flags, and pick storage that persists what it accepts."
  type: core
  library: "@priemskiyyy/beacon"
  library_version: "0.1.0"
sources:
  - src/utils/keyValueJournalStorage.ts
  - src/types/JournalOptions.ts
  - src/types/TransitionState.ts
  - priemskiyyy/beacon:docs/journal.md
requires:
  - beacon-runtime
---

# Learn what a reload led to

This skill builds on beacon-runtime. A reload replaces the code that asked for it, so only the next boot can tell whether it reached its target. With the journal on, Beacon writes an intent before every command whose impacts include `document-replacement` or `javascript-restart`, and the next session judges it against what now runs. The journal is off by default.

## Setup

```ts
import AsyncStorage from "@react-native-async-storage/async-storage";

export const journal = { storage: AsyncStorage };
```

Pass it as `journal` to `new Beacon({ ... })`. Any store with `getItem`, `setItem` and `removeItem` works as it is: Beacon wraps it with `keyValueJournalStorage`, which reads the record back after every write so a store that keeps nothing fails the write instead of lying.

| Store                               | Use                                                                           |
| ----------------------------------- | ----------------------------------------------------------------------------- |
| `expo-sqlite/kv-store`              | Expo, no third-party native module                                            |
| AsyncStorage                        | React Native, versions 2 and 3                                                |
| MMKV                                | adapt `getString`/`set`/`remove` (v4) or `delete` (v3) to `KeyValueStoreLike` |
| `browserStorage()`                  | web, `sessionStorage` of the tab: survives the reload, gone with the tab      |
| `browserStorage({ area: "local" })` | web, shared by every tab; the last write wins                                 |
| SecureStore, keychain               | no: its key alphabet rejects the journal's keys                               |

| Option      | Default       | Meaning                                                                                      |
| ----------- | ------------- | -------------------------------------------------------------------------------------------- |
| `mode`      | `best-effort` | `best-effort` goes on when a write fails; `required` stops the command with `JOURNAL_FAILED` |
| `storage`   |               | a key-value store, or a storage with `read`, `write`, `remove`                               |
| `budget`    | 3             | boots in a row that miss the same target before `exhausted`                                  |
| `retention` | 86,400,000    | milliseconds an intent is kept                                                               |

## Core Patterns

### Say "Updated" once

```ts
import { beacon } from "src/beacon";

const thank = () => {
  const { journal, latest } = beacon.transitions.get();

  if (
    journal === "ready" &&
    latest?.judgedHere &&
    latest.outcome === "target-running"
  ) {
    console.info("Updated.");
  }
};

thank();

export const stopThanks = beacon.transitions.subscribe(thank);
```

The record is read once when the session opens and judged once every running reader answered, failed or timed out. `latest.judgedHere` is true only in the boot that judged the intent; later boots read the same outcome with `judgedHere: false`, so the banner shows once without a flag of your own.

| `outcome`            | Means                                               |
| -------------------- | --------------------------------------------------- |
| `same-boot`          | no new boot yet; the reload may still be unresolved |
| `target-running`     | the new boot runs the comparable target             |
| `target-not-running` | the new boot runs what ran before                   |
| `different-target`   | the new boot runs something else                    |
| `inconclusive`       | an identity is unknown or incomparable              |

`beacon.transitions.get()` is `{ revision, journal, latest, dropped, checkpoints }`, where `journal` is `off`, `reading`, `ready` or `degraded`, and `dropped` counts intents let go past the capacity of 8 or their retention.

### Stop an automatic reload that keeps failing

```ts
import { beacon } from "src/beacon";

export const shouldStopRetrying = () => {
  const { latest } = beacon.transitions.get();

  return latest?.exhausted === true;
};
```

`attempts` counts boots in a row that left the same command on the same route at the same target unreached; `exhausted` turns true at `budget`. Nothing in Beacon gates on it: use it to stop reloading by yourself and ask the user.

### Report readiness checkpoints

```ts
import { beacon } from "src/beacon";

export const onPrimaryScreenLoaded = () =>
  beacon.reportReady({ checkpoint: "primary-screen" }).status;
```

`reportReady` answers `recorded`, or `already-recorded` for a repeated checkpoint (default name `ready`), and throws `DISPOSED` after `dispose()`. A target that runs without a reported checkpoint has unknown readiness.

### Clear it on sign-out

```ts
import type { ReleaseScope } from "@priemskiyyy/beacon";
import { beacon } from "src/beacon";

export const signOut = async (signedOutScope: ReleaseScope) => {
  await beacon.clearJournal();

  return beacon.replaceScope(signedOutScope);
};
```

The key is `beacon/v1/<application>/<environment>/<platform>/<distribution>[/<partition>]` in plain text, and a departed partition's record stays until `clearJournal()` removes it. `clearJournal()` also recovers a `degraded` journal that could not read its record, and still works after `dispose()`.

## Common Mistakes

### HIGH: A `localStorage` flag instead of the journal

Wrong:

```ts
import { beacon } from "src/beacon";

export const reloadAndRemember = async () => {
  const { observation } = beacon.route("web").state.get();

  if (observation.status === "available") {
    localStorage.setItem("justUpdated", "1");
    await beacon.route("web").reload({ offer: observation.offer });
  }
};

export const isJustUpdated = () => localStorage.getItem("justUpdated") === "1";
```

Correct: turn the journal on and read `latest.judgedHere && latest.outcome === "target-running"`. The flag says a reload was requested, not that the new build runs: a reload that landed on the same build (cache, a deploy rolled back) still shows "Updated", and the flag is never judged against an identity. Source: docs/journal.md#saying-updated-once.

### HIGH: SecureStore or keychain as the journal storage

SecureStore keys must match `[\w.-]+`, which the journal's keys do not, iOS rejects large values, and keychain entries outlive an uninstall. Use AsyncStorage, `expo-sqlite/kv-store` or MMKV. Source: docs/journal.md#choosing-a-storage.

### HIGH: `required` mode with storage that can fail silently

`required` stops every reload with `JOURNAL_FAILED` when a write fails or the record could not be read. Keep `best-effort` unless an update without a record is worse than no update, and do not pass `{ verify: false }` to a store you have not proven with `testJournalStorage`. Source: docs/journal.md#when-a-write-fails.

### MEDIUM: Reading `target-running` as "the update works"

It says the comparable target runs, not that it does not crash or that stored data migrated. Use `reportReady` checkpoints for "reached the primary screen". Source: docs/journal.md#advanced-checkpoints.

### MEDIUM: An email or token as the partition

The partition is written in plain text into the storage key. Use an opaque id, and clear the journal before `replaceScope` on sign-out. Source: docs/journal.md#what-to-know.

### MEDIUM: Expecting an intent for a download

Only commands that replace the realm write an intent. An Expo or Play `download` (`may-activate-on-next-start`) writes nothing. Source: docs/journal.md#what-is-written-and-when.

## Completion

- `journal: { storage }` is set on the Beacon with a store from the table, and `beacon.transitions.get().journal` reaches `ready` after `start()`.
- The "Updated" message reads `judgedHere` and `target-running`, and no storage flag of your own exists.
- Sign-out calls `clearJournal()` before `replaceScope`.
