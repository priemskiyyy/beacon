import { keyValueJournalStorage } from "@priemskiyyy/beacon";
import { expoApplication } from "@priemskiyyy/beacon-expo";
import { foreground } from "@priemskiyyy/beacon/triggers";
import * as Application from "expo-application";
import keyValueStore from "expo-sqlite/kv-store";
import { pulse } from "src/lab/pulse";

// The real modules of Expo SDK 57 and React Native 0.86 fit what the recipes ask of them, as the application passes them in.
export const storage = keyValueJournalStorage(keyValueStore);

export const reader = expoApplication({ application: Application });

// A Pulse over the real `AppState` of React Native 0.86 fits the trigger.
export const returns = foreground({ source: pulse });

// A module that is not a Pulse does not fit the trigger.
// @ts-expect-error the trigger needs `state` and `on`.
foreground({ source: keyValueStore });
