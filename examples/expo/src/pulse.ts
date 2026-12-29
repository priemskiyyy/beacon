import { Pulse } from "@priemskiyyy/pulse";
import { browser } from "@priemskiyyy/pulse/browser";
import { reactNative } from "@priemskiyyy/pulse/react-native";
import { AppState, Platform } from "react-native";

export const pulse = new Pulse({
  adapter:
    Platform.OS === "web"
      ? browser()
      : reactNative({ appState: AppState, platform: Platform.OS }),
});
