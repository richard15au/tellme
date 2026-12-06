import { registerRootComponent } from "expo";
import type { ComponentType } from "react";
import { installGlobalHandler, makeLoadFailureRoot } from "./src/crash";

installGlobalHandler();

let Root: ComponentType;
try {
  // Load the background task definition before anything renders.
  require("./src/background");
  Root = require("./App").default;
} catch (error) {
  Root = makeLoadFailureRoot(error);
}

registerRootComponent(Root);
