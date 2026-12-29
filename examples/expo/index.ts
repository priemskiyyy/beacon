import { registerRootComponent } from "expo";
import { App } from "./src/App";
import { pulse } from "./src/pulse";

pulse.start();
registerRootComponent(App);
