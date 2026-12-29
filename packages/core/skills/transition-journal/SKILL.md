---
name: transition-journal
description: 'Use when an app using @priemskiyyy/beacon must learn on the next boot what a reload or restart led to: turn on the journal and pick its storage, show "Updated" once, stop an automatic reload that keeps failing, report that the new build reached a screen, and clear the record on sign-out. Not for scheduling checks (check-triggers) or running the reload itself (route-commands).'
metadata:
  purpose: "Teach the journal as the only way a new boot learns what the previous boot's reload aimed at, so applications thank the user once from judgedHere instead of hand-rolled storage flags, and pick storage that persists what it accepts."
  type: core
  library: "@priemskiyyy/beacon"
  library_version: "0.2.0"
sources:
  - src/utils/keyValueJournalStorage.ts
  - src/types/JournalOptions.ts
  - src/types/TransitionState.ts
  - priemskiyyy/beacon:docs/journal.md
requires:
  - beacon-runtime
---

# Learn what a reload led to

This skill builds on beacon-runtime. A reload replaces the code that asked for it, so only the next boot can tell whether it reached its target. With the journal on, Beacon writes an intent before every command whose impacts include `document-replacement` or `javascript-restart`. The next session judges that intent against what now runs. The journal is off by default.

## Rules

- Turn the journal on with a store from the table below, never SecureStore or the keychain (Setup).
- Keep the default `mode: "best-effort"` unless an update without a record is worse than no update (Setup).
- Say "Updated" from `latest.judgedHere` and `target-running`, never from a storage flag of your own (Say "Updated" once).
- Stop reloading by yourself once `latest.exhausted` is true (Stop an automatic reload that keeps failing).
- Report a checkpoint where the new build proves it works, such as the primary screen (Report readiness checkpoints).
- On sign-out, call `clearJournal()` before `replaceScope` (Clear it on sign-out).

## Setup

```ts
import AsyncStorage from "@react-native-async-storage/async-storage";

export const journal = { storage: AsyncStorage };
```

Pass it as the `journal` option of `new Beacon`. Any store with `getItem`, `setItem` and `removeItem` works as it is. Beacon wraps it with `keyValueJournalStorage`, which reads the record back after every write, so a store that keeps nothing fails the write instead of lying.

| Store                               | Use                                                                                                     |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `expo-sqlite/kv-store`              | Expo, with no third-party native module.                                                                |
| AsyncStorage                        | React Native, versions 2 and 3.                                                                         |
| MMKV                                | Adapt it to `KeyValueStoreLike`. Version 4 has `getString`, `set` and `remove`. Version 3 has `delete`. |
| `browserStorage()`                  | The web, in the tab's `sessionStorage`: it survives the reload and is gone with the tab.                |
| `browserStorage({ area: "local" })` | The web, shared by every tab. The last write wins.                                                      |
| SecureStore, keychain               | No: its key alphabet rejects the journal's keys.                                                        |

| Option      | Default       | Meaning                                                                                       |
| ----------- | ------------- | --------------------------------------------------------------------------------------------- |
| `mode`      | `best-effort` | `best-effort` goes on when a write fails. `required` stops the command with `JOURNAL_FAILED`. |
| `storage`   | none          | A key-value store, or a storage with `read`, `write` and `remove`.                            |
| `budget`    | 3             | Boots in a row that miss the same target before `exhausted`.                                  |
| `retention` | 86,400,000    | Milliseconds an intent is kept.                                                               |

What the journal publishes:

- `beacon.transitions.get()` is `{ revision, journal, latest, dropped, checkpoints }`.
- `journal` is `off`, `reading` or `ready`. It is `degraded` when a read or a write failed.
- `dropped` counts intents let go past the capacity of 8 or past their retention.

## Core Patterns

### Say "Updated" once

Use this to thank the user in the first boot that runs the new build.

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

| `outcome`            | Means                                                |
| -------------------- | ---------------------------------------------------- |
| `same-boot`          | No new boot yet. The reload may still be unresolved. |
| `target-running`     | The new boot runs the comparable target.             |
| `target-not-running` | The new boot runs what ran before.                   |
| `different-target`   | The new boot runs something else.                    |
| `inconclusive`       | An identity is unknown or incomparable.              |

- The record is read once when the session opens.
- It is judged once every running reader answered, failed or timed out.
- `latest.judgedHere` is true only in the boot that judged the intent. Later boots read the same outcome with `judgedHere: false`, so the message shows once without a flag of your own.

### Stop an automatic reload that keeps failing

Use this when the app reloads by itself and must stop after repeated misses.

```ts
import { beacon } from "src/beacon";

export const shouldStopRetrying = () => {
  const { latest } = beacon.transitions.get();

  return latest?.exhausted === true;
};
```

- `attempts` counts boots in a row that left the same command on the same route at the same target unreached.
- `exhausted` turns true at `budget`. `attempts` goes on counting when the record lets its oldest transition go.
- Nothing in Beacon gates on it: use it to stop reloading by yourself, and ask the user.

### Report readiness checkpoints

Use this to record that the new build reached a screen, not only that it started.

```ts
import { beacon } from "src/beacon";

export const onPrimaryScreenLoaded = () =>
  beacon.reportReady({ checkpoint: "primary-screen" }).status;
```

- `reportReady` answers `recorded`, or `already-recorded` for a repeated checkpoint.
- The default checkpoint name is `ready`.
- It throws `DISPOSED` after `dispose()`.
- A target that runs without a reported checkpoint has unknown readiness.

### Clear it on sign-out

Use this on sign-out, so the next account does not read the old record.

```ts
import type { ReleaseScope } from "@priemskiyyy/beacon";
import { beacon } from "src/beacon";

export const signOut = async (signedOutScope: ReleaseScope) => {
  await beacon.clearJournal();

  return beacon.replaceScope(signedOutScope);
};
```

- The key is `beacon/v1/<application>/<environment>/<platform>/<distribution>[/<partition>]`, in plain text.
- The record of a departed partition stays until `clearJournal()` removes it.
- `clearJournal()` also recovers a `degraded` journal that could not read its record.
- `clearJournal()` still works after `dispose()`.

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

Correct:

```ts
import { beacon } from "src/beacon";

export const isJustUpdated = () => {
  const { latest } = beacon.transitions.get();

  return latest?.judgedHere === true && latest.outcome === "target-running";
};
```

The flag says a reload was requested, not that the new build runs. A reload that landed on the same build (a cache, a deploy rolled back) still shows "Updated", and the flag is never judged against an identity. Source: docs/journal.md#saying-updated-once.

### HIGH: SecureStore or keychain as the journal storage

Wrong:

```ts
import type { JournalOptions } from "@priemskiyyy/beacon";

declare const SecureStore: {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
};

export const journal = {
  storage: {
    getItem: SecureStore.getItemAsync,
    setItem: SecureStore.setItemAsync,
    removeItem: SecureStore.deleteItemAsync,
  },
} satisfies JournalOptions;
```

Correct:

```ts
import type { JournalOptions } from "@priemskiyyy/beacon";
import AsyncStorage from "@react-native-async-storage/async-storage";

export const journal = { storage: AsyncStorage } satisfies JournalOptions;
```

SecureStore keys must match `[\w.-]+`, which the journal's keys do not, iOS rejects large values, and keychain entries outlive an uninstall. Use AsyncStorage, `expo-sqlite/kv-store` or MMKV. Source: docs/journal.md#choosing-a-storage.

### HIGH: `required` mode with storage that can fail silently

Wrong:

```ts
import { keyValueJournalStorage } from "@priemskiyyy/beacon";
import type { JournalOptions } from "@priemskiyyy/beacon";
import AsyncStorage from "@react-native-async-storage/async-storage";

export const journal = {
  mode: "required",
  storage: keyValueJournalStorage(AsyncStorage, { verify: false }),
} satisfies JournalOptions;
```

Correct:

```ts
import type { JournalOptions } from "@priemskiyyy/beacon";
import AsyncStorage from "@react-native-async-storage/async-storage";

export const journal = { storage: AsyncStorage } satisfies JournalOptions;
```

`required` stops every reload with `JOURNAL_FAILED` when a write fails or the record could not be read. Keep `best-effort` unless an update without a record is worse than no update, and never pass `{ verify: false }` for a store you have not proven with `testJournalStorage`. Source: docs/journal.md#when-a-write-fails.

### MEDIUM: Reading `target-running` as "the update works"

It says the comparable target runs, not that the build does not crash or that stored data migrated. Use `reportReady` checkpoints for "reached the primary screen". Source: docs/journal.md#advanced-checkpoints.

### MEDIUM: An email or token as the partition

The partition is written in plain text into the storage key. Use an opaque id, and clear the journal before `replaceScope` on sign-out. Source: docs/journal.md#what-to-know.

### MEDIUM: Expecting an intent for a download

Only commands that replace the realm write an intent. An Expo or Play `download` (`may-activate-on-next-start`) writes nothing. Source: docs/journal.md#what-is-written-and-when.

## Completion

- The `new Beacon` options include `journal: { storage }` with a store from the table. Log `beacon.transitions.get().journal` after `start()`: it reaches `ready`. If it stays `off`, the option is missing; if it turns `degraded`, the store does not keep what it writes, so pick one from the table and call `clearJournal()` once.
- Reload into a new build: the next boot shows "Updated" once, and the boot after it does not. If it shows on every boot, the message reads `outcome` without `judgedHere`.
- `grep -rn "localStorage\|AsyncStorage.setItem" src` finds no update flag of your own. If one exists, delete it and read the journal.
- The sign-out function awaits `clearJournal()` before it calls `replaceScope`. If the order is reversed, swap it.
