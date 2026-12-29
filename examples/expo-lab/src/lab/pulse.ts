import { Pulse } from "@priemskiyyy/pulse";
import { reactNative } from "@priemskiyyy/pulse/react-native";
import { AppState, Platform } from "react-native";

/** Whether the app is in the foreground, on a device. */
export const pulse = new Pulse({
  adapter: reactNative({ appState: AppState, platform: Platform.OS }),
});
